import { describe, expect, it } from 'vitest';
import { pencilKey, readPencil, type PencilDraft } from '../src/client/pencil-draft.ts';
import { computeCapture, multiPolygonArea, polylineLength, type Pt } from '../src/shared/geometry.ts';
const good: PencilDraft = {
  v: 1,
  run: 'run-a',
  km: 1,
  anchor: null,
  pts: [
    [0, 0],
    [0.2, 0],
    [0.2, 0.1],
  ],
  ends: [2, 3],
  mode: 'points',
};
const read = (d: unknown, tip: Pt | null = null) => readPencil(JSON.stringify(d), 'run-a', 1, tip, 10);
describe('private paper drafts', () => {
  it('round-trips strokes and per-point undo chunks', () => expect(read(good)).toEqual(good));
  it('binds a draft to the player, run and earned budget', () => {
    expect(pencilKey('a', 'x')).not.toBe(pencilKey('b', 'x'));
    expect(pencilKey('a', 'x')).not.toBe(pencilKey('a', 'y'));
    for (const d of [
      { ...good, run: 'other' },
      { ...good, km: 0.9 },
    ])
      expect(read(d)).toBeNull();
  });
  it('rejects stale/moved or newly erased tips', () => {
    const d = { ...good, anchor: [0, 0] };
    expect(read(d, [0, 0])).toEqual(d);
    expect(read(d, [0.01, 0])).toBeNull();
    expect(read(d, null)).toBeNull();
    expect(read(good, [0, 0])).toBeNull();
    expect(
      read(
        {
          ...d,
          pts: [
            [0.01, 0],
            [0.02, 0],
          ],
          ends: [2],
        },
        [0, 0],
      ),
    ).toBeNull();
  });
  it('does not trust out-of-bounds, over-budget, nonfinite or malformed data', () => {
    for (const pts of [
      [
        [0, 0],
        [0.6, 0.8],
        [0.7, 0.9],
      ],
      [
        [50, 1],
        [51, 0],
      ],
      [
        [1, 2],
        [null, 3],
      ],
      [[1, 2], [3]],
      [],
    ])
      expect(read({ ...good, pts })).toBeNull();
    expect(readPencil('bad', 'run-a', 1, null, 10)).toBeNull();
  });
  it('requires real, complete undo boundaries', () => {
    for (const ends of [[3, 2], [2, 2], [1, 2], [1.5, 3], [4], []]) expect(read({ ...good, ends })).toBeNull();
    expect(read({ ...good, pts: [[0, 0]], ends: [] })).not.toBeNull();
  });
  it('workbook route crosses an old line within the real 1 km budget', () => {
    const old: Pt[][] = [
      [
        [-0.24, 0],
        [0.1, 0],
      ],
    ];
    const p: Pt[] = [
      [0.1, 0],
      [0.19, -0.18],
      [-0.13, -0.22],
      [-0.11, 0.24],
    ];
    expect(polylineLength(p)).toBeLessThan(1);
    expect(multiPolygonArea(computeCapture(old, p))).toBeGreaterThan(0.03);
  });
});
