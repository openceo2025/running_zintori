// A private, in-memory print of this stroke, not a replay of GPS coordinates.
import { bboxOf, type MultiPolygon, type Polyline } from '../shared/geometry.ts';
import { h } from './ui.ts';
import { t, lang } from './i18n.ts';
import { formatKm } from '../shared/format.ts';
export interface FieldPrint {
  line: Polyline;
  fill: MultiPolygon;
  distance: number;
}
export function fieldTicket(print: FieldPrint, color: string): HTMLElement {
  const canvas = h('canvas', { width: 560, height: 180, 'aria-hidden': 'true' });
  const ctx = canvas.getContext('2d')!;
  const { line, fill, distance } = print;
  const b = bboxOf(fill, [line]);
  if (b && line.length) {
    const w = 560,
      hh = 180,
      pad = 19;
    const s = Math.min((w - pad * 2) / Math.max(0.00001, b.maxx - b.minx), (hh - pad * 2) / Math.max(0.00001, b.maxy - b.miny));
    const x = (v: number) => w / 2 + (v - (b.maxx + b.minx) / 2) * s;
    const y = (v: number) => hh / 2 + (v - (b.maxy + b.miny) / 2) * s;
    const plot = (pts: Polyline) => pts.forEach(([px, py], i) => (i ? ctx.lineTo(x(px), y(py)) : ctx.moveTo(x(px), y(py))));
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(0, 0, w, hh);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    for (const poly of fill)
      for (const ring of poly) {
        plot(ring);
        ctx.closePath();
      }
    ctx.fill('evenodd');
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    plot(line);
    ctx.stroke();
    const end = line.at(-1)!;
    ctx.beginPath();
    ctx.arc(x(end[0]), y(end[1]), 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3e4640';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  return h(
    'figure',
    { class: 'field-ticket' },
    canvas,
    h('figcaption', {}, h('span', {}, t('thisStroke')), h('b', {}, formatKm(distance, lang()))),
  );
}
