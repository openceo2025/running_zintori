import {
  bboxOf,
  computeCapture,
  dist,
  distPointSegment,
  multiPolygonArea,
  pointInMultiPolygon,
  polylineLength,
  roundTo,
  tipOf,
  type BBox,
  type MultiPolygon,
  type Polyline,
  type Pt,
} from '../shared/geometry.ts';
import type { PencilDraft, PencilMode } from './pencil-draft.ts';
import type { PublicPlayer } from '../shared/types.ts';

interface ViewPlayer extends PublicPlayer {
  terrPath: Path2D;
  linePath: Path2D;
  bbox: BBox | null;
}

export interface DrawSession {
  distance: number;
  /** pts[0] is the start. Empty until the runner picks a start (first run or respawn). */
  pts: Pt[];
  /** pts.length after each finger stroke, for undo. */
  chunkEnds: number[];
  length: number;
  /** True when there was no tip and the start was chosen by tapping. */
  freeStart: boolean;
  preview: MultiPolygon;
  previewArea: number;
}

type Gesture = 'none' | 'pan' | 'pinch' | 'draw';

const PAPER = '#fffdf8';
const DESK = '#e6dfcf';
const TIP_GRAB_PX = 44;

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function pathOf(territory: MultiPolygon): Path2D {
  const p = new Path2D();
  for (const poly of territory) {
    for (const ring of poly) {
      ring.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
      p.closePath();
    }
  }
  return p;
}

function linesPath(lines: Polyline[]): Path2D {
  const p = new Path2D();
  for (const pl of lines) pl.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  return p;
}

/** A tile of pale specks that makes flat color read as crayon on paper. */
function grainTile(color: string, count: number, alpha: [number, number]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    g.fillStyle = rgba(color, alpha[0] + rand() * (alpha[1] - alpha[0]));
    g.fillRect(rand() * 96, rand() * 96, 1 + rand() * 1.6, 0.8 + rand() * 1.2);
  }
  return c;
}

export class WorldView {
  cx = 0;
  cy = 0;
  scale = 40; // px per km
  halfKm = 10;
  meId: string | null = null;
  draw: DrawSession | null = null;
  onTap: (p: PublicPlayer | null) => void = () => {};
  onDrawChange: () => void = () => {};
  onPencilRest: () => void = () => {};
  pencilMode: PencilMode = 'trace';
  inputLocked = false;
  /** A numbered route on the practice page only. Never part of the shared paper. */
  guide: Pt[] | null = null;
  private observer: ResizeObserver;
  private motion = matchMedia('(prefers-reduced-motion: reduce)');

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scaleBar: HTMLElement;
  private dpr = 1;
  private w = 0;
  private h = 0;
  private players = new Map<string, ViewPlayer>();
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: Gesture = 'none';
  private last: { x: number; y: number } | null = null;
  private tapStart: { x: number; y: number; t: number } | null = null;
  private moved = false;
  private pinch: { d: number; scale: number; world: Pt } | null = null;
  private chunkStart = 0;
  private frame = 0;
  private previewTimer = 0;
  private previewPath: Path2D | null = null;
  private crayonGrain: CanvasPattern;
  private paperGrain: CanvasPattern;

  constructor(canvas: HTMLCanvasElement, scaleBar: HTMLElement) {
    this.canvas = canvas;
    this.scaleBar = scaleBar;
    this.ctx = canvas.getContext('2d')!;
    this.crayonGrain = this.ctx.createPattern(grainTile('#fffdf8', 900, [0.18, 0.62]), 'repeat')!;
    this.paperGrain = this.ctx.createPattern(grainTile('#8a7a5a', 260, [0.03, 0.09]), 'repeat')!;

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  dispose(): void {
    this.observer.disconnect();
    clearTimeout(this.previewTimer);
    cancelAnimationFrame(this.frame);
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.pointers.clear();
  }

  // ---------------------------------------------------------------- data

  setPlayers(list: PublicPlayer[]): void {
    for (const p of list) {
      this.players.set(p.id, {
        ...p,
        terrPath: pathOf(p.territory),
        linePath: linesPath(p.lines),
        bbox: bboxOf(p.territory, p.lines),
      });
    }
    this.invalidate();
  }

  getPlayer(id: string): PublicPlayer | undefined {
    return this.players.get(id);
  }

  myLines(): Polyline[] {
    return (this.meId && this.players.get(this.meId)?.lines) || [];
  }

  myTip(): Pt | null {
    return tipOf(this.myLines());
  }

  setHalfKm(half: number): void {
    this.halfKm = half;
    this.clampView();
    this.invalidate();
  }

  // ---------------------------------------------------------------- camera

  focus(pt: Pt, spanKm?: number): void {
    this.cx = pt[0];
    this.cy = pt[1];
    if (spanKm) this.scale = this.clampScale(Math.min(this.w, this.h) / spanKm);
    this.clampView();
    this.invalidate();
  }

  fitWorld(): void {
    this.cx = 0;
    this.cy = 0;
    this.scale = this.clampScale(Math.min(this.w, this.h) / (this.halfKm * 2 * 1.08));
    this.invalidate();
  }

  /** Frames everything anyone has drawn, or the whole paper when it is still blank. */
  fitContent(): void {
    let b: BBox | null = null;
    for (const p of this.players.values()) {
      if (!p.bbox) continue;
      b = b
        ? {
            minx: Math.min(b.minx, p.bbox.minx),
            miny: Math.min(b.miny, p.bbox.miny),
            maxx: Math.max(b.maxx, p.bbox.maxx),
            maxy: Math.max(b.maxy, p.bbox.maxy),
          }
        : { ...p.bbox };
    }
    if (!b) return this.fitWorld();
    this.focus([(b.minx + b.maxx) / 2, (b.miny + b.maxy) / 2], Math.max(2, (b.maxx - b.minx) * 1.25, (b.maxy - b.miny) * 1.25));
  }

  /** Centers on the player's line or territory, if any. */
  focusMe(spanKm = 3): boolean {
    const me = this.meId ? this.players.get(this.meId) : undefined;
    const tip = this.myTip();
    if (tip) {
      this.focus(tip, spanKm);
      return true;
    }
    if (me?.bbox) {
      const b = me.bbox;
      this.focus(
        [(b.minx + b.maxx) / 2, (b.miny + b.maxy) / 2],
        Math.max(spanKm, (b.maxx - b.minx) * 1.4, (b.maxy - b.miny) * 1.4),
      );
      return true;
    }
    return false;
  }

  focusPlayer(id: string): boolean {
    const b = this.players.get(id)?.bbox;
    if (!b) return false;
    this.focus([(b.minx + b.maxx) / 2, (b.miny + b.maxy) / 2], Math.max(1, (b.maxx - b.minx) * 1.4, (b.maxy - b.miny) * 1.4));
    return true;
  }

  private clampScale(s: number): number {
    const min = Math.min(this.w, this.h) / (this.halfKm * 2 * 1.6);
    return Math.min(20_000, Math.max(min, s));
  }

  private clampView(): void {
    const m = this.halfKm * 1.05;
    this.cx = Math.min(m, Math.max(-m, this.cx));
    this.cy = Math.min(m, Math.max(-m, this.cy));
  }

  private toWorld(p: { x: number; y: number }): Pt {
    return [this.cx + (p.x - this.w / 2) / this.scale, this.cy + (p.y - this.h / 2) / this.scale];
  }

  private toScreen(p: Pt): { x: number; y: number } {
    return { x: (p[0] - this.cx) * this.scale + this.w / 2, y: (p[1] - this.cy) * this.scale + this.h / 2 };
  }

  private clampToPaper(p: Pt): Pt {
    const h = this.halfKm;
    return [Math.min(h, Math.max(-h, p[0])), Math.min(h, Math.max(-h, p[1]))];
  }

  // ---------------------------------------------------------------- drawing

  startDraw(distance: number): void {
    const tip = this.myTip();
    this.pencilMode = 'trace';
    this.inputLocked = false;
    this.draw = {
      distance,
      pts: tip ? [tip] : [],
      chunkEnds: [],
      length: 0,
      freeStart: !tip,
      preview: [],
      previewArea: 0,
    };
    this.previewPath = null;
    if (tip) this.framePencil(tip);
    this.onDrawChange();
    this.invalidate();
  }

  endDraw(): void {
    this.draw = null;
    this.previewPath = null;
    clearTimeout(this.previewTimer);
    this.previewTimer = 0;
    this.gesture = 'none';
    this.pointers.clear();
    this.tapStart = null;
    this.invalidate();
  }

  private framePencil(at: Pt): void {
    // Scale to the length earned, not the 20 km world; a first 1 km run must
    // be more than the width of a fingertip. Paper location is unchanged.
    this.focus(at, Math.min(this.halfKm * 2, Math.max(0.01, (this.draw?.distance ?? 1) * 0.7)));
  }

  toDraft(run: string): PencilDraft | null {
    const d = this.draw;
    if (!d || !d.pts.length) return null;
    const ends = [...d.chunkEnds];
    if (d.pts.length > 1 && ends.at(-1) !== d.pts.length) ends.push(d.pts.length);
    return { v: 1, run, km: d.distance, anchor: d.freeStart ? null : d.pts[0], pts: d.pts, ends, mode: this.pencilMode };
  }

  restoreDraft(saved: PencilDraft): void {
    const d = this.draw!;
    d.pts = saved.pts;
    d.chunkEnds = saved.ends;
    d.length = Math.min(d.distance, polylineLength(d.pts));
    this.pencilMode = saved.mode;
    this.framePencil(d.pts[d.pts.length - 1]);
    this.refreshPreview();
  }

  get remaining(): number {
    return this.draw ? Math.max(0, this.draw.distance - this.draw.length) : 0;
  }

  get drawReady(): boolean {
    return !!this.draw && this.draw.pts.length > 1 && this.remaining < 0.001;
  }

  undo(): void {
    const d = this.draw;
    if (!d) return;
    d.chunkEnds.pop();
    d.pts.length = d.chunkEnds[d.chunkEnds.length - 1] ?? Math.min(1, d.pts.length);
    d.length = polylineLength(d.pts);
    this.refreshPreview();
    this.onPencilRest();
  }

  clearStroke(): void {
    const d = this.draw;
    if (!d) return;
    d.pts.length = d.freeStart ? 0 : Math.min(1, d.pts.length);
    d.chunkEnds = [];
    d.length = 0;
    if (d.freeStart) this.fitContent();
    this.refreshPreview();
    this.onPencilRest();
  }

  focusDrawTip(): void {
    const d = this.draw;
    const at = d?.pts[d.pts.length - 1] ?? this.myTip();
    if (at) this.focus(at);
  }

  private drawTip(): Pt | null {
    const d = this.draw;
    return d && d.pts.length ? d.pts[d.pts.length - 1] : null;
  }

  private extendTo(target: Pt): void {
    const d = this.draw!;
    if (d.pts.length >= 50_000) return;
    const last = d.pts[d.pts.length - 1];
    const rem = d.distance - d.length;
    if (rem <= 1e-9) return;
    let q = this.clampToPaper(target);
    let seg = dist(last, q);
    // Normally ignore sub-pixel jitter, but let the last few metres finish even when zoomed out.
    if (seg === 0 || seg * this.scale < Math.min(2.5, rem * this.scale)) return;
    if (seg > rem) q = [last[0] + ((q[0] - last[0]) * rem) / seg, last[1] + ((q[1] - last[1]) * rem) / seg];
    q = [roundTo(q[0], 4), roundTo(q[1], 4)];
    seg = dist(last, q);
    if (seg === 0) return;
    d.pts.push(q);
    d.length = Math.min(d.distance, d.length + seg);
    this.schedulePreview();
    this.onDrawChange();
    this.invalidate();
  }

  /** One tap, one undo step. The same distance budget as a traced stroke. */
  placePoint(p: Pt): void {
    const d = this.draw;
    if (!d?.pts.length || this.inputLocked || this.pencilMode !== 'points' || this.drawReady) return;
    this.chunkStart = d.pts.length;
    this.extendTo(p);
    this.endChunk();
  }

  private schedulePreview(): void {
    if (this.previewTimer) return;
    this.previewTimer = window.setTimeout(() => {
      this.previewTimer = 0;
      this.refreshPreview();
    }, 180);
  }

  private refreshPreview(): void {
    const d = this.draw;
    if (!d) return;
    try {
      d.preview = d.pts.length > 1 ? computeCapture(this.myLines(), d.pts) : [];
    } catch {
      d.preview = [];
    }
    d.previewArea = multiPolygonArea(d.preview);
    this.previewPath = d.preview.length ? pathOf(d.preview) : null;
    this.onDrawChange();
    this.invalidate();
  }

  // ---------------------------------------------------------------- input

  private local(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown = (e: PointerEvent) => {
    if (this.inputLocked || (e.pointerType === 'mouse' && e.button !== 0)) return;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // The pointer may already be gone; the gesture still works without capture.
    }
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 1) {
      this.tapStart = { ...p, t: performance.now() };
      this.moved = false;
      this.last = p;
      this.gesture = 'pan';
      const tip = this.drawTip();
      if (this.pencilMode === 'trace' && tip && this.remaining > 1e-9) {
        const s = this.toScreen(tip);
        if (Math.hypot(s.x - p.x, s.y - p.y) <= TIP_GRAB_PX) {
          this.gesture = 'draw';
          this.chunkStart = this.draw!.pts.length;
        }
      }
    } else if (this.pointers.size === 2) {
      if (this.gesture === 'draw') this.endChunk();
      const [a, b] = [...this.pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.pinch = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), scale: this.scale, world: this.toWorld(mid) };
      this.gesture = 'pinch';
      this.moved = true;
    }
  };

  private onMove = (e: PointerEvent) => {
    if (this.inputLocked || !this.pointers.has(e.pointerId)) return;
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    if (this.tapStart && Math.hypot(p.x - this.tapStart.x, p.y - this.tapStart.y) > 8) this.moved = true;

    if (this.gesture === 'pinch' && this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s = this.clampScale((this.pinch.scale * Math.hypot(a.x - b.x, a.y - b.y)) / this.pinch.d);
      this.scale = s;
      this.cx = this.pinch.world[0] - (mid.x - this.w / 2) / s;
      this.cy = this.pinch.world[1] - (mid.y - this.h / 2) / s;
      this.clampView();
      this.invalidate();
    } else if (this.gesture === 'draw') {
      const events = e.getCoalescedEvents?.() ?? [];
      for (const ev of events.length ? events : [e]) this.extendTo(this.toWorld(this.local(ev)));
    } else if (this.gesture === 'pan' && this.last) {
      this.cx -= (p.x - this.last.x) / this.scale;
      this.cy -= (p.y - this.last.y) / this.scale;
      this.last = p;
      this.clampView();
      this.invalidate();
    }
  };

  private onUp = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return;
    const cancelled = e.type === 'pointercancel' || this.inputLocked;
    const p = this.local(e);
    if (this.tapStart && Math.hypot(p.x - this.tapStart.x, p.y - this.tapStart.y) > 8) this.moved = true;
    this.pointers.delete(e.pointerId);
    if (!cancelled && this.gesture === 'draw' && this.draw && this.moved) this.extendTo(this.toWorld(p));
    if (cancelled) this.moved = true;
    if (this.gesture === 'draw') this.endChunk();
    if (this.pointers.size === 0) {
      const isTap = !this.moved && this.tapStart && performance.now() - this.tapStart.t < 500 && this.gesture !== 'pinch';
      if (isTap && p) this.handleTap(p);
      this.gesture = 'none';
      this.tapStart = null;
      this.pinch = null;
    } else if (this.pointers.size === 1) {
      this.gesture = 'pan';
      this.last = [...this.pointers.values()][0];
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    const at = { x: e.clientX - r.left, y: e.clientY - r.top };
    const world = this.toWorld(at);
    this.scale = this.clampScale(this.scale * Math.exp(-e.deltaY * 0.0015));
    this.cx = world[0] - (at.x - this.w / 2) / this.scale;
    this.cy = world[1] - (at.y - this.h / 2) / this.scale;
    this.clampView();
    this.invalidate();
  };

  private endChunk(): void {
    const d = this.draw;
    if (d && d.pts.length > this.chunkStart) {
      d.chunkEnds.push(d.pts.length);
      this.onPencilRest();
    }
    this.gesture = 'none';
    this.refreshPreview();
  }

  private handleTap(p: { x: number; y: number }): void {
    const w = this.toWorld(p);
    const d = this.draw;
    if (d) {
      if (d.freeStart && !d.pts.length) {
        if (Math.abs(w[0]) > this.halfKm || Math.abs(w[1]) > this.halfKm) return;
        d.pts = [[roundTo(w[0], 4), roundTo(w[1], 4)]];
        this.framePencil(d.pts[0]);
        this.onDrawChange();
        this.onPencilRest();
      } else if (this.pencilMode === 'points' && d.pts.length && !this.drawReady) {
        this.placePoint(w);
      }
      return;
    }
    this.onTap(this.hitTest(w));
  }

  private hitTest(w: Pt): PublicPlayer | null {
    const tol = 12 / this.scale;
    const near = (b: BBox | null) =>
      b && w[0] >= b.minx - tol && w[0] <= b.maxx + tol && w[1] >= b.miny - tol && w[1] <= b.maxy + tol;
    const list = [...this.players.values()].filter((p) => near(p.bbox));
    for (const p of list) {
      for (const pl of p.lines) for (let i = 1; i < pl.length; i++) if (distPointSegment(w, pl[i - 1], pl[i]) <= tol) return p;
    }
    for (const p of list) if (pointInMultiPolygon(w, p.territory)) return p;
    return null;
  }

  // ---------------------------------------------------------------- rendering

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.scale = this.clampScale(this.scale);
    this.invalidate();
  }

  invalidate(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.render());
  }

  private render(): void {
    this.frame = 0;
    const { ctx, dpr, scale } = this;
    const px = (n: number) => n / scale; // screen pixels in world units

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = DESK;
    ctx.fillRect(0, 0, this.w, this.h);

    const world = new DOMMatrix([
      dpr * scale,
      0,
      0,
      dpr * scale,
      dpr * (this.w / 2 - this.cx * scale),
      dpr * (this.h / 2 - this.cy * scale),
    ]);
    // Grain stays anchored to the paper while panning but keeps its pixel size when zooming.
    const origin = this.toScreen([0, 0]);
    const grainMatrix = world.inverse().translate(origin.x * dpr, origin.y * dpr);
    this.crayonGrain.setTransform(grainMatrix);
    this.paperGrain.setTransform(grainMatrix);

    ctx.setTransform(world);
    const h = this.halfKm;
    ctx.save();
    ctx.shadowColor = 'rgba(70, 55, 30, 0.22)';
    ctx.shadowBlur = 18 * dpr;
    ctx.shadowOffsetY = 4 * dpr;
    ctx.fillStyle = PAPER;
    ctx.fillRect(-h, -h, h * 2, h * 2);
    ctx.restore();
    ctx.fillStyle = this.paperGrain;
    ctx.fillRect(-h, -h, h * 2, h * 2);

    const view: BBox = {
      minx: this.cx - this.w / 2 / scale,
      maxx: this.cx + this.w / 2 / scale,
      miny: this.cy - this.h / 2 / scale,
      maxy: this.cy + this.h / 2 / scale,
    };
    const visible = [...this.players.values()]
      .filter(
        (p) =>
          p.bbox && p.bbox.minx <= view.maxx && p.bbox.maxx >= view.minx && p.bbox.miny <= view.maxy && p.bbox.maxy >= view.miny,
      )
      .sort((a, b) => b.area_km2 - a.area_km2);

    for (const p of visible) {
      if (!p.territory.length) continue;
      ctx.fillStyle = rgba(p.color, 0.42);
      ctx.fill(p.terrPath, 'evenodd');
      ctx.fillStyle = this.crayonGrain;
      ctx.fill(p.terrPath, 'evenodd');
      ctx.strokeStyle = rgba(p.color, 0.75);
      ctx.lineWidth = px(1.4);
      ctx.stroke(p.terrPath);
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const p of visible) {
      if (!p.lines.length) continue;
      const w = p.id === this.meId ? 3.6 : 2.6;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = px(w);
      ctx.stroke(p.linePath);
      ctx.strokeStyle = this.crayonGrain;
      ctx.stroke(p.linePath);
    }

    const d = this.draw;
    const me = this.meId ? this.players.get(this.meId) : undefined;
    const myColor = me?.color ?? '#2a2733';
    if (d && this.previewPath) {
      ctx.fillStyle = rgba(myColor, 0.24);
      ctx.fill(this.previewPath, 'evenodd');
      ctx.setLineDash([px(7), px(5)]);
      ctx.strokeStyle = rgba(myColor, 0.9);
      ctx.lineWidth = px(1.6);
      ctx.stroke(this.previewPath);
      ctx.setLineDash([]);
    }
    if (d && this.guide) {
      const g = this.guide;
      ctx.save();
      ctx.lineWidth = px(2);
      ctx.strokeStyle = '#686e7a';
      ctx.setLineDash([px(3), px(6)]);
      ctx.stroke(linesPath([g]));
      ctx.setLineDash([]);
      for (let i = 1; i < g.length; i++) {
        const [x, y] = g[i];
        ctx.beginPath();
        ctx.arc(x, y, px(10), 0, 2 * Math.PI);
        ctx.fillStyle = '#fffdf8';
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#353c4c';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold ' + px(12) + 'px system-ui';
        ctx.fillText(String(i), x, y);
      }
      ctx.restore();
    }
    if (d && d.pts.length > 1) {
      const stroke = linesPath([d.pts]);
      ctx.strokeStyle = myColor;
      ctx.lineWidth = px(4);
      ctx.stroke(stroke);
      ctx.strokeStyle = this.crayonGrain;
      ctx.stroke(stroke);
    }

    // Tips: everyone's current position, and a glowing handle while drawing.
    for (const p of visible) {
      if (p.id === this.meId && d) continue;
      const tip = tipOf(p.lines);
      if (!tip) continue;
      const mine = p.id === this.meId;
      ctx.beginPath();
      ctx.arc(tip[0], tip[1], px(mine ? 6 : 4), 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.lineWidth = px(2);
      ctx.strokeStyle = PAPER;
      ctx.stroke();
    }
    const handle = this.drawTip();
    if (d && handle) {
      const pulse = this.motion.matches ? 0.45 : 0.5 + 0.5 * Math.sin(performance.now() / 260);
      ctx.beginPath();
      ctx.arc(handle[0], handle[1], px(TIP_GRAB_PX * 0.55 + pulse * 6), 0, Math.PI * 2);
      ctx.fillStyle = rgba(myColor, 0.12 + pulse * 0.14);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(handle[0], handle[1], px(8), 0, Math.PI * 2);
      ctx.fillStyle = myColor;
      ctx.fill();
      ctx.lineWidth = px(2.5);
      ctx.strokeStyle = PAPER;
      ctx.stroke();
      if (!this.motion.matches && this.remaining > 1e-9) this.invalidate(); // keep the handle breathing
    }

    this.updateScaleBar();
  }

  private updateScaleBar(): void {
    const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
    const km = steps.find((s) => s * this.scale >= 56) ?? steps[steps.length - 1];
    this.scaleBar.style.width = `${Math.round(km * this.scale)}px`;
    this.scaleBar.dataset.label = km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`;
  }
}
