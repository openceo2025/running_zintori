import { describe, expect, it } from 'vitest';
import {
  appendStroke,
  clipPolylinesOutside,
  computeCapture,
  differenceOf,
  multiPolygonArea,
  pointInMultiPolygon,
  polylineLength,
  tipOf,
  unionAll,
  type Polyline,
  type Pt,
} from '../src/shared/geometry.ts';

const area = (old: Polyline[], stroke: Polyline) => multiPolygonArea(computeCapture(old, stroke));

// A square loop with tails: starts left of the square, ends below it.
const squarePath: Polyline = [
  [-0.5, 0],
  [1, 0],
  [1, 1],
  [0, 1],
  [0, -0.5],
];

describe('computeCapture', () => {
  it('captures a loop that the stroke closes on itself', () => {
    expect(area([], squarePath)).toBeCloseTo(1, 9);
  });

  it('captures nothing when the stroke does not close', () => {
    expect(area([], [[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(0);
  });

  it('captures both lobes of a figure eight', () => {
    const eight: Polyline = [
      [0, 0],
      [1, 1],
      [1, 0],
      [0, 1],
      [0, 0],
    ];
    // Two triangles meeting at (0.5, 0.5), each with area 0.25.
    expect(area([], eight)).toBeCloseTo(0.5, 9);
  });

  it('closes a loop against an old line', () => {
    const old: Polyline[] = [[[0, 0], [2, 0]]];
    const stroke: Polyline = [
      [0.5, -0.5],
      [0.5, 0.5],
      [1.5, 0.5],
      [1.5, -0.5],
    ];
    expect(area(old, stroke)).toBeCloseTo(0.5, 9);
  });

  it('does not re-capture an old loop that the stroke only pokes into', () => {
    const stroke: Polyline = [
      [0, -0.5],
      [0.3, -0.5],
      [0.3, 0.5],
    ];
    // Only the rectangle below the square is new: 0.3 x 0.5.
    expect(area([squarePath], stroke)).toBeCloseTo(0.15, 9);
  });

  it('captures both halves when a chord crosses an old loop', () => {
    const stroke: Polyline = [
      [0, -0.5],
      [0.5, -0.5],
      [0.5, 1.5],
    ];
    expect(area([squarePath], stroke)).toBeCloseTo(1.25, 9);
  });

  it('fills everything inside a new loop drawn around an old one', () => {
    const small: Polyline = [
      [0.4, 0.45],
      [0.6, 0.45],
      [0.6, 0.55],
      [0.4, 0.55],
      [0.4, 0.4],
    ];
    const stroke: Polyline = [
      [0.4, 0.4],
      [0.4, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0.2],
      [0.6, 0.2],
    ];
    expect(area([small], stroke)).toBeCloseTo(0.92, 9);
  });

  it('survives a stroke that retraces an old line exactly', () => {
    const old: Polyline[] = [[[0, 0], [1, 0], [1, 1]]];
    const stroke: Polyline = [
      [1, 1],
      [1, 0],
      [0, 0],
      [0, 1],
      [1, 1],
    ];
    expect(area(old, stroke)).toBeCloseTo(1, 9);
  });

  it('matches the shoelace area of a closed circle-like loop', () => {
    const n = 200;
    const r = 0.8;
    const stroke: Polyline = [];
    for (let i = 0; i <= n + 2; i++) {
      const a = (i / n) * Math.PI * 2;
      stroke.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const expected = 0.5 * n * r * r * Math.sin((2 * Math.PI) / n);
    expect(area([], stroke)).toBeCloseTo(expected, 6);
  });

  it('handles random scribbles without throwing', () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let trial = 0; trial < 30; trial++) {
      const old: Polyline[] = [];
      let p: Pt = [0, 0];
      const mk = (steps: number) => {
        const pl: Polyline = [p];
        for (let i = 0; i < steps; i++) {
          p = [p[0] + (rand() - 0.5) * 0.4, p[1] + (rand() - 0.5) * 0.4];
          pl.push(p);
        }
        return pl;
      };
      old.push(mk(60));
      const stroke = mk(60);
      const captured = computeCapture(old, stroke);
      const a = multiPolygonArea(captured);
      expect(Number.isFinite(a)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('clipPolylinesOutside', () => {
  const box = [[[[1, -1], [2, -1], [2, 1], [1, 1], [1, -1]]]] as [number, number][][][];

  it('splits a line that passes through captured area', () => {
    const out = clipPolylinesOutside([[[0, 0], [3, 0]]], box);
    expect(out).toHaveLength(2);
    expect(out[0][out[0].length - 1][0]).toBeCloseTo(1, 12);
    expect(out[1][0][0]).toBeCloseTo(2, 12);
    expect(tipOf(out)).toEqual([3, 0]);
  });

  it('moves the tip back to where the line entered the captured area', () => {
    const out = clipPolylinesOutside([[[0, 0], [1.5, 0]]], box);
    expect(out).toHaveLength(1);
    const tip = tipOf(out)!;
    expect(tip[0]).toBeCloseTo(1, 12);
  });

  it('removes a line entirely inside', () => {
    expect(clipPolylinesOutside([[[1.2, 0], [1.8, 0]]], box)).toEqual([]);
  });

  it('keeps lines that never touch', () => {
    const lines: Polyline[] = [[[0, 5], [3, 5]]];
    expect(clipPolylinesOutside(lines, box)).toEqual(lines);
  });
});

describe('territory operations', () => {
  it('subtracts captured area from a victim', () => {
    const victim = [[[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]]] as Pt[][][];
    const captured = [[[[1, 0], [3, 0], [3, 2], [1, 2], [1, 0]]]] as Pt[][][];
    const left = differenceOf(victim, captured);
    expect(multiPolygonArea(left)).toBeCloseTo(2, 9);
    const merged = unionAll([victim, captured]);
    expect(multiPolygonArea(merged)).toBeCloseTo(6, 9);
    expect(pointInMultiPolygon([0.5, 1], left)).toBe(true);
    expect(pointInMultiPolygon([1.5, 1], left)).toBe(false);
  });

  it('appends a stroke to the fragment ending at the tip', () => {
    const lines: Polyline[] = [[[0, 0], [1, 0]]];
    const next = appendStroke(lines, [[1, 0], [1, 1]]);
    expect(next).toHaveLength(1);
    expect(polylineLength(next[0])).toBeCloseTo(2, 12);
    const respawned = appendStroke([], [[5, 5], [6, 5]]);
    expect(respawned).toHaveLength(1);
  });
});
