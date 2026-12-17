// Planar geometry for the drawing-paper world. All coordinates are kilometres.
// Shared by the server (authoritative capture) and the client (live preview).

// @ts-ignore -- the package's type declarations omit the default export it ships
import pcDefault from 'polygon-clipping';

export type Pt = [number, number];
export type Polyline = Pt[];
export type Ring = Pt[];
export type Polygon = Ring[];
export type MultiPolygon = Polygon[];
export interface BBox {
  minx: number;
  miny: number;
  maxx: number;
  maxy: number;
}

type Geom = Polygon | MultiPolygon;
const pc = pcDefault as {
  union(g: Geom, ...gs: Geom[]): MultiPolygon;
  difference(g: Geom, ...gs: Geom[]): MultiPolygon;
};

/** Vertices closer than this (1 mm) are treated as the same point. */
const SNAP = 1e-6;

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

export function polylineLength(pl: Polyline): number {
  let s = 0;
  for (let i = 1; i < pl.length; i++) s += dist(pl[i - 1], pl[i]);
  return s;
}

export function roundTo(x: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(x * f) / f;
}

export function roundPolyline(pl: Polyline, decimals: number): Polyline {
  const out: Polyline = [];
  for (const p of pl) {
    const q: Pt = [roundTo(p[0], decimals), roundTo(p[1], decimals)];
    const last = out[out.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
  }
  return out;
}

export function roundMultiPolygon(mp: MultiPolygon, decimals: number): MultiPolygon {
  const out: MultiPolygon = [];
  for (const poly of mp) {
    const rings: Ring[] = [];
    for (let i = 0; i < poly.length; i++) {
      const r = roundPolyline(poly[i], decimals);
      if (r.length > 1 && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1])) {
        r.push([r[0][0], r[0][1]]);
      }
      if (r.length < 4 || Math.abs(ringSignedArea(r)) < 1e-12) {
        if (i === 0) break; // a collapsed outer ring drops the whole polygon
        continue;
      }
      rings.push(r);
    }
    if (rings.length) out.push(rings);
  }
  return out;
}

export function ringSignedArea(r: Ring): number {
  let s = 0;
  const n = r.length;
  for (let i = 0; i < n; i++) {
    const a = r[i];
    const b = r[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function multiPolygonArea(mp: MultiPolygon): number {
  let s = 0;
  for (const poly of mp) {
    poly.forEach((ring, i) => {
      const a = Math.abs(ringSignedArea(ring));
      s += i === 0 ? a : -a;
    });
  }
  return Math.max(0, s);
}

export function emptyBBox(): BBox {
  return { minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity };
}

export function extendBBox(b: BBox, p: Pt): void {
  if (p[0] < b.minx) b.minx = p[0];
  if (p[1] < b.miny) b.miny = p[1];
  if (p[0] > b.maxx) b.maxx = p[0];
  if (p[1] > b.maxy) b.maxy = p[1];
}

export function bboxOf(mp: MultiPolygon, lines: Polyline[] = []): BBox | null {
  const b = emptyBBox();
  for (const poly of mp) for (const p of poly[0] ?? []) extendBBox(b, p);
  for (const pl of lines) for (const p of pl) extendBBox(b, p);
  return b.minx === Infinity ? null : b;
}

export function bboxIntersects(a: BBox, b: BBox): boolean {
  return a.minx <= b.maxx && b.minx <= a.maxx && a.miny <= b.maxy && b.miny <= a.maxy;
}

/** Even-odd point-in-polygon test over every ring (outer rings and holes). */
export function pointInMultiPolygon(p: Pt, mp: MultiPolygon): boolean {
  let inside = false;
  const [x, y] = p;
  for (const poly of mp) {
    for (const ring of poly) {
      const n = ring.length;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
  }
  return inside;
}

export function distPointSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// ---------------------------------------------------------------------------
// Polygon boolean operations. polygon-clipping occasionally rejects nearly
// degenerate input, so a failed operation is retried on coarser coordinates.

function withRetry(op: (round: (mp: MultiPolygon) => MultiPolygon) => MultiPolygon): MultiPolygon {
  const attempts = [(mp: MultiPolygon) => mp, (mp: MultiPolygon) => roundMultiPolygon(mp, 5), (mp: MultiPolygon) => roundMultiPolygon(mp, 4)];
  let lastErr: unknown;
  for (const round of attempts) {
    try {
      return op(round);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

export function unionAll(parts: MultiPolygon[]): MultiPolygon {
  const nonEmpty = parts.filter((p) => p.length);
  if (!nonEmpty.length) return [];
  if (nonEmpty.length === 1) return nonEmpty[0];
  return withRetry((round) => {
    const rounded = nonEmpty.map(round);
    return pc.union(rounded[0], ...rounded.slice(1));
  });
}

export function differenceOf(subject: MultiPolygon, clip: MultiPolygon): MultiPolygon {
  if (!subject.length || !clip.length) return subject;
  return withRetry((round) => pc.difference(round(subject), round(clip)));
}

// ---------------------------------------------------------------------------
// Loop detection.
//
// The player's line is one continuous stroke, possibly broken into fragments
// where other players erased it. A new stroke is noded against itself and the
// old fragments, turning everything into a planar graph. Dangling ends and
// bridges never enclose area, so they are pruned; each remaining bounded face
// is a closed loop. A face whose outer boundary uses part of the new stroke was
// closed by this run, and the whole region inside that boundary is captured.

interface Seg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  isNew: boolean;
  cuts: { t: number; p: Pt }[];
}

function collectSegs(pl: Polyline, isNew: boolean, out: Seg[]): void {
  for (let i = 1; i < pl.length; i++) {
    const a = pl[i - 1];
    const b = pl[i];
    if (dist(a, b) <= SNAP) continue;
    out.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], isNew, cuts: [] });
  }
}

function cutByProjection(s: Seg, p: Pt): void {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const l2 = dx * dx + dy * dy;
  const t = ((p[0] - s.ax) * dx + (p[1] - s.ay) * dy) / l2;
  const tol = SNAP / Math.sqrt(l2);
  if (t > tol && t < 1 - tol) s.cuts.push({ t, p });
}

function intersectSegs(s: Seg, r: Seg): void {
  const dx1 = s.bx - s.ax;
  const dy1 = s.by - s.ay;
  const dx2 = r.bx - r.ax;
  const dy2 = r.by - r.ay;
  const l1 = Math.hypot(dx1, dy1);
  const l2 = Math.hypot(dx2, dy2);
  const den = dx1 * dy2 - dy1 * dx2;
  const ex = r.ax - s.ax;
  const ey = r.ay - s.ay;

  if (Math.abs(den) <= 1e-10 * l1 * l2) {
    // Parallel. Only collinear overlaps matter: cut each at the other's ends.
    if (Math.abs(ex * dy1 - ey * dx1) / l1 > SNAP) return;
    cutByProjection(s, [r.ax, r.ay]);
    cutByProjection(s, [r.bx, r.by]);
    cutByProjection(r, [s.ax, s.ay]);
    cutByProjection(r, [s.bx, s.by]);
    return;
  }

  const t = (ex * dy2 - ey * dx2) / den;
  const u = (ex * dy1 - ey * dx1) / den;
  const tolT = SNAP / l1;
  const tolU = SNAP / l2;
  if (t < -tolT || t > 1 + tolT || u < -tolU || u > 1 + tolU) return;

  // Prefer an exact endpoint so touching segments share a vertex exactly.
  let p: Pt;
  if (t <= tolT) p = [s.ax, s.ay];
  else if (t >= 1 - tolT) p = [s.bx, s.by];
  else if (u <= tolU) p = [r.ax, r.ay];
  else if (u >= 1 - tolU) p = [r.bx, r.by];
  else p = [s.ax + t * dx1, s.ay + t * dy1];

  s.cuts.push({ t: Math.min(1, Math.max(0, t)), p });
  r.cuts.push({ t: Math.min(1, Math.max(0, u)), p });
}

function nodeSegments(segs: Seg[]): void {
  let total = 0;
  for (const s of segs) total += Math.hypot(s.bx - s.ax, s.by - s.ay);
  const cell = Math.max((total / segs.length) * 2, 1e-4);
  const grid = new Map<string, number[]>();
  const cellsOf = (s: Seg): string[] => {
    const x0 = Math.floor(Math.min(s.ax, s.bx) / cell);
    const x1 = Math.floor(Math.max(s.ax, s.bx) / cell);
    const y0 = Math.floor(Math.min(s.ay, s.by) / cell);
    const y1 = Math.floor(Math.max(s.ay, s.by) / cell);
    const keys: string[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) keys.push(x + ',' + y);
    return keys;
  };
  const segCells = segs.map(cellsOf);
  segCells.forEach((keys, i) => {
    for (const k of keys) {
      const list = grid.get(k);
      if (list) list.push(i);
      else grid.set(k, [i]);
    }
  });
  const stamp = new Int32Array(segs.length).fill(-1);
  for (let i = 0; i < segs.length; i++) {
    stamp[i] = i;
    for (const k of segCells[i]) {
      for (const j of grid.get(k)!) {
        if (j <= i || stamp[j] === i) continue;
        stamp[j] = i;
        intersectSegs(segs[i], segs[j]);
      }
    }
  }
}

/**
 * Returns the boundary rings of every loop closed by `stroke`, given the
 * player's existing line fragments. Each ring encloses captured area.
 */
export function captureRings(oldLines: Polyline[], stroke: Polyline): Ring[] {
  const segs: Seg[] = [];
  for (const pl of oldLines) collectSegs(pl, false, segs);
  const firstNew = segs.length;
  collectSegs(stroke, true, segs);
  if (segs.length === firstNew) return [];
  nodeSegments(segs);

  // Build the planar graph, merging vertices that snap to the same point.
  const vIndex = new Map<string, number>();
  const vx: number[] = [];
  const vy: number[] = [];
  const vid = (p: Pt): number => {
    const k = Math.round(p[0] / SNAP) + ',' + Math.round(p[1] / SNAP);
    let id = vIndex.get(k);
    if (id === undefined) {
      id = vx.length;
      vIndex.set(k, id);
      vx.push(p[0]);
      vy.push(p[1]);
    }
    return id;
  };
  const eIndex = new Map<string, number>();
  const eu: number[] = [];
  const ev: number[] = [];
  const eNew: boolean[] = [];
  for (const s of segs) {
    s.cuts.sort((a, b) => a.t - b.t);
    const pts: Pt[] = [[s.ax, s.ay], ...s.cuts.map((c) => c.p), [s.bx, s.by]];
    let prev = vid(pts[0]);
    for (let k = 1; k < pts.length; k++) {
      const cur = vid(pts[k]);
      if (cur === prev) continue;
      const key = prev < cur ? prev + ',' + cur : cur + ',' + prev;
      const e = eIndex.get(key);
      if (e === undefined) {
        eIndex.set(key, eu.length);
        eu.push(prev);
        ev.push(cur);
        eNew.push(s.isNew);
      } else if (!s.isNew) {
        eNew[e] = false; // retracing an old line does not make it new
      }
      prev = cur;
    }
  }

  const V = vx.length;
  const E = eu.length;
  const adj: number[][] = Array.from({ length: V }, () => []);
  for (let e = 0; e < E; e++) {
    adj[eu[e]].push(e);
    adj[ev[e]].push(e);
  }
  const alive = new Uint8Array(E).fill(1);
  const deg = new Int32Array(V);
  for (let v = 0; v < V; v++) deg[v] = adj[v].length;
  const other = (e: number, v: number) => (eu[e] === v ? ev[e] : eu[e]);

  const pruneDangles = () => {
    const queue: number[] = [];
    for (let v = 0; v < V; v++) if (deg[v] === 1) queue.push(v);
    while (queue.length) {
      const v = queue.pop()!;
      if (deg[v] !== 1) continue;
      const e = adj[v].find((x) => alive[x]);
      if (e === undefined) continue;
      alive[e] = 0;
      deg[v]--;
      const w = other(e, v);
      deg[w]--;
      if (deg[w] === 1) queue.push(w);
    }
  };

  const pruneBridges = () => {
    const disc = new Int32Array(V).fill(-1);
    const low = new Int32Array(V);
    let time = 0;
    const bridges: number[] = [];
    for (let root = 0; root < V; root++) {
      if (disc[root] !== -1 || deg[root] === 0) continue;
      const stack: { v: number; pe: number; i: number }[] = [{ v: root, pe: -1, i: 0 }];
      disc[root] = low[root] = time++;
      while (stack.length) {
        const top = stack[stack.length - 1];
        if (top.i < adj[top.v].length) {
          const e = adj[top.v][top.i++];
          if (!alive[e] || e === top.pe) continue;
          const w = other(e, top.v);
          if (disc[w] === -1) {
            disc[w] = low[w] = time++;
            stack.push({ v: w, pe: e, i: 0 });
          } else if (disc[w] < low[top.v]) {
            low[top.v] = disc[w];
          }
        } else {
          stack.pop();
          const parent = stack[stack.length - 1];
          if (parent) {
            if (low[top.v] < low[parent.v]) low[parent.v] = low[top.v];
            if (low[top.v] > disc[parent.v]) bridges.push(top.pe);
          }
        }
      }
    }
    for (const e of bridges) {
      alive[e] = 0;
      deg[eu[e]]--;
      deg[ev[e]]--;
    }
    return bridges.length;
  };

  pruneDangles();
  while (pruneBridges() > 0) pruneDangles();

  // Half-edge h = 2e runs eu[e] -> ev[e]; h = 2e + 1 runs the other way.
  const origin = (h: number) => (h & 1 ? ev[h >> 1] : eu[h >> 1]);
  const dest = (h: number) => (h & 1 ? eu[h >> 1] : ev[h >> 1]);
  const order: number[][] = Array.from({ length: V }, () => []);
  for (let e = 0; e < E; e++) {
    if (!alive[e]) continue;
    order[eu[e]].push(2 * e);
    order[ev[e]].push(2 * e + 1);
  }
  const pos = new Int32Array(2 * E);
  for (let v = 0; v < V; v++) {
    const o = order[v];
    if (!o.length) continue;
    const ang = new Map<number, number>();
    for (const h of o) ang.set(h, Math.atan2(vy[dest(h)] - vy[v], vx[dest(h)] - vx[v]));
    o.sort((a, b) => ang.get(a)! - ang.get(b)!);
    o.forEach((h, i) => (pos[h] = i));
  }

  const rings: Ring[] = [];
  const visited = new Uint8Array(2 * E);
  for (let start = 0; start < 2 * E; start++) {
    if (visited[start] || !alive[start >> 1]) continue;
    const ids: number[] = [];
    let hasNew = false;
    let h = start;
    let guard = 0;
    do {
      visited[h] = 1;
      ids.push(origin(h));
      if (eNew[h >> 1]) hasNew = true;
      const v = dest(h);
      const o = order[v];
      h = o[(pos[h ^ 1] - 1 + o.length) % o.length];
    } while (h !== start && ++guard <= 2 * E);
    if (!hasNew || ids.length < 3) continue;
    const ring: Ring = ids.map((id) => [vx[id], vy[id]]);
    // Bounded faces come out counter-clockwise; clockwise walks trace the
    // outside of a component and enclose nothing new.
    if (ringSignedArea(ring) <= 1e-12) continue;
    ring.push([ring[0][0], ring[0][1]]);
    rings.push(ring);
  }
  return rings;
}

/** The area captured by `stroke`: the union of every loop it closed. */
export function computeCapture(oldLines: Polyline[], stroke: Polyline): MultiPolygon {
  const rings = captureRings(oldLines, stroke);
  if (!rings.length) return [];
  return unionAll(rings.map((r) => [[r]]));
}

// ---------------------------------------------------------------------------
// Erasing lines inside captured area.

/**
 * Removes every part of `lines` that lies inside `mp`, keeping the pieces
 * outside in their original (chronological) order. The last point of the last
 * returned fragment is the player's new tip.
 */
export function clipPolylinesOutside(lines: Polyline[], mp: MultiPolygon): Polyline[] {
  if (!mp.length) return lines;
  const bb = bboxOf(mp)!;
  const edges: [number, number, number, number][] = [];
  for (const poly of mp) {
    for (const ring of poly) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        if (a[0] !== b[0] || a[1] !== b[1]) edges.push([a[0], a[1], b[0], b[1]]);
      }
    }
  }

  const out: Polyline[] = [];
  let cur: Polyline | null = null;
  const flush = () => {
    if (cur && cur.length > 1 && polylineLength(cur) > SNAP) out.push(cur);
    cur = null;
  };
  const keep = (a: Pt, b: Pt) => {
    if (dist(a, b) <= SNAP / 10) return;
    const last: Pt | undefined = cur?.[cur.length - 1];
    if (cur && last && dist(last, a) <= SNAP) cur.push(b);
    else {
      flush();
      cur = [a, b];
    }
  };

  for (const pl of lines) {
    flush();
    for (let i = 1; i < pl.length; i++) {
      const a = pl[i - 1];
      const b = pl[i];
      const segBox = {
        minx: Math.min(a[0], b[0]),
        miny: Math.min(a[1], b[1]),
        maxx: Math.max(a[0], b[0]),
        maxy: Math.max(a[1], b[1]),
      };
      if (!bboxIntersects(segBox, bb)) {
        keep(a, b);
        continue;
      }
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const ts = [0, 1];
      for (const [cx, cy, qx, qy] of edges) {
        if (Math.max(cx, qx) < segBox.minx || Math.min(cx, qx) > segBox.maxx) continue;
        if (Math.max(cy, qy) < segBox.miny || Math.min(cy, qy) > segBox.maxy) continue;
        const ex = qx - cx;
        const ey = qy - cy;
        const den = dx * ey - dy * ex;
        if (den === 0) continue;
        const t = ((cx - a[0]) * ey - (cy - a[1]) * ex) / den;
        const u = ((cx - a[0]) * dy - (cy - a[1]) * dx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
      ts.sort((x, y) => x - y);
      for (let k = 1; k < ts.length; k++) {
        const t0 = ts[k - 1];
        const t1 = ts[k];
        if (t1 - t0 < 1e-12) continue;
        const mid: Pt = [a[0] + ((t0 + t1) / 2) * dx, a[1] + ((t0 + t1) / 2) * dy];
        const p0: Pt = t0 === 0 ? a : [a[0] + t0 * dx, a[1] + t0 * dy];
        const p1: Pt = t1 === 1 ? b : [a[0] + t1 * dx, a[1] + t1 * dy];
        if (pointInMultiPolygon(mid, mp)) flush();
        else keep(p0, p1);
      }
    }
  }
  flush();
  return out;
}

/** Appends a stroke that starts at the current tip to the player's line. */
export function appendStroke(lines: Polyline[], stroke: Polyline): Polyline[] {
  const last = lines[lines.length - 1];
  const tip = last?.[last.length - 1];
  if (last && tip && dist(tip, stroke[0]) <= 1e-3) {
    return [...lines.slice(0, -1), [...last, ...stroke.slice(1)]];
  }
  return [...lines, stroke];
}

export function tipOf(lines: Polyline[]): Pt | null {
  const last = lines[lines.length - 1];
  return last?.[last.length - 1] ?? null;
}
