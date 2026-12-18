// Only game-paper coordinates; never a GPS fix, login token, or public-map write.
import { dist, polylineLength, type Pt } from '../shared/geometry.ts';

export type PencilMode = 'trace' | 'points';
export interface PencilDraft {
  v: 1;
  run: string;
  km: number;
  anchor: Pt | null;
  pts: Pt[];
  ends: number[];
  mode: PencilMode;
}
export const pencilKey = (player: string, run: string) =>
  'hashirigaki.pencil.v1.' + encodeURIComponent(player) + '/' + encodeURIComponent(run);

export function readPencil(raw: string | null, run: string, km: number, tip: Pt | null, half: number): PencilDraft | null {
  if (!raw || raw.length > 2_000_000) return null;
  try {
    const d = JSON.parse(raw) as PencilDraft;
    const point = (p: unknown): p is Pt =>
      Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && Math.abs(n) <= half);
    if (d?.v !== 1 || d.run !== run || d.km !== km || !['trace', 'points'].includes(d.mode)) return null;
    if (!Array.isArray(d.pts) || !d.pts.length || d.pts.length > 50_000 || !d.pts.every(point)) return null;
    if (tip ? !point(d.anchor) || dist(tip, d.anchor) > 1e-6 || dist(tip, d.pts[0]) > 1e-6 : d.anchor !== null) return null;
    if (
      !Array.isArray(d.ends) ||
      d.ends.length > d.pts.length ||
      d.ends.some((n, i) => !Number.isInteger(n) || n <= (i ? d.ends[i - 1] : 1) || n > d.pts.length)
    )
      return null;
    if (d.pts.length > 1 && d.ends.at(-1) !== d.pts.length) return null;
    if (polylineLength(d.pts) > km + 0.00015) return null;
    return d;
  } catch {
    return null;
  }
}
