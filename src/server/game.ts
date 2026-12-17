import {
  appendStroke,
  bboxIntersects,
  bboxOf,
  clipPolylinesOutside,
  computeCapture,
  differenceOf,
  dist,
  multiPolygonArea,
  polylineLength,
  roundMultiPolygon,
  roundPolyline,
  roundTo,
  tipOf,
  unionAll,
  type MultiPolygon,
  type Polyline,
  type Pt,
} from '../shared/geometry.ts';
import {
  ACTIVE_WINDOW_MS,
  AREA_PER_ACTIVE_KM2,
  CLASS_COUNT,
  DAILY_LIMIT_KM,
  MIN_HALF_KM,
  classOf,
  classRange,
  type DrawResponse,
  type EventItem,
  type Lang,
  type Me,
  type PublicPlayer,
  type RankingEntry,
  type RankingResponse,
  type RecordRunResponse,
  type TookEntry,
} from '../shared/types.ts';
import { sql, type Db, type Statement } from './db.ts';
import type { PushNote } from './messages.ts';
import { HttpError, clamp, localDateOf, randomToken } from './util.ts';

export interface PlayerRow {
  id: string;
  nickname: string;
  color: string;
  lang: Lang;
  territory: string;
  lines: string;
  area_km2: number;
  minx: number | null;
  miny: number | null;
  maxx: number | null;
  maxy: number | null;
  last_run_at: number | null;
  last_run_km: number | null;
  version: number;
  auth_sub_hash: string | null;
  created_at: number;
}

interface RunRow {
  id: string;
  player_id: string;
  distance_km: number;
  measured_km: number;
  started_at: number;
  ended_at: number;
  local_date: string;
  status: 'pending' | 'drawn' | 'expired';
  created_at: number;
}

/** Stroke coordinates are kept to 0.1 m; derived geometry to 1 mm. */
const STROKE_DECIMALS = 4;
const GEOM_DECIMALS = 6;
const MAX_STROKE_POINTS = 50_000;
/** How far the submitted start may sit from the stored tip, in km. */
const TIP_TOLERANCE_KM = 0.002;
const MIN_LOSS_KM2 = 1e-7;

export function toPublic(p: PlayerRow): PublicPlayer {
  return {
    id: p.id,
    nickname: p.nickname,
    color: p.color,
    territory: JSON.parse(p.territory),
    lines: JSON.parse(p.lines),
    area_km2: p.area_km2,
    last_run_at: p.last_run_at,
    last_run_km: p.last_run_km,
  };
}

function geometryColumns(territory: MultiPolygon, lines: Polyline[]) {
  const b = bboxOf(territory, lines);
  return {
    territory: JSON.stringify(territory),
    lines: JSON.stringify(lines),
    area: roundTo(multiPolygonArea(territory), 9),
    minx: b?.minx ?? null,
    miny: b?.miny ?? null,
    maxx: b?.maxx ?? null,
    maxy: b?.maxy ?? null,
  };
}

function updateGeometry(id: string, territory: MultiPolygon, lines: Polyline[], version: number): Statement {
  const g = geometryColumns(territory, lines);
  return sql(
    `UPDATE players SET territory = ?, lines = ?, area_km2 = ?, minx = ?, miny = ?, maxx = ?, maxy = ?, version = ?
     WHERE id = ?`,
    g.territory,
    g.lines,
    g.area,
    g.minx,
    g.miny,
    g.maxx,
    g.maxy,
    version,
    id,
  );
}

/** Fails the batch (rolling it back) unless the world is still at `version`. */
const guardVersion = (version: number) =>
  sql('INSERT INTO conflict_guard (ok) SELECT 0 FROM world WHERE id = 1 AND version <> ?', version);

export const bumpWorld = () => sql('UPDATE world SET version = version + 1 WHERE id = 1');
export const currentVersion = '(SELECT version FROM world WHERE id = 1)';

// ---------------------------------------------------------------------------

export async function worldRank(db: Db, area: number): Promise<number | null> {
  if (area <= 0) return null;
  const row = await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM players WHERE area_km2 > ?', area);
  return (row?.n ?? 0) + 1;
}

async function averageKm(db: Db, playerId: string, now: number): Promise<number | null> {
  const row = await db.first<{ a: number | null }>(
    'SELECT AVG(distance_km) AS a FROM runs WHERE player_id = ? AND ended_at >= ? AND distance_km > 0',
    playerId,
    now - ACTIVE_WINDOW_MS,
  );
  return row?.a ?? null;
}

export async function meFor(db: Db, p: PlayerRow, tzOffsetMin: number, now: number): Promise<Me> {
  const lines = JSON.parse(p.lines) as Polyline[];
  const [pending, today, unread, rank, avg] = await Promise.all([
    db.first<{ id: string; distance_km: number; ended_at: number }>(
      "SELECT id, distance_km, ended_at FROM runs WHERE player_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1",
      p.id,
    ),
    db.first<{ s: number | null }>(
      'SELECT SUM(distance_km) AS s FROM runs WHERE player_id = ? AND local_date = ?',
      p.id,
      localDateOf(now, tzOffsetMin),
    ),
    db.first<{ n: number }>(
      `SELECT COUNT(*) AS n FROM events WHERE player_id = ?
       AND id > COALESCE((SELECT last_seen_id FROM event_reads WHERE player_id = ?), 0)`,
      p.id,
      p.id,
    ),
    worldRank(db, p.area_km2),
    averageKm(db, p.id, now),
  ]);
  return {
    id: p.id,
    nickname: p.nickname,
    color: p.color,
    lang: p.lang,
    area_km2: p.area_km2,
    linked: !!p.auth_sub_hash,
    tip: tipOf(lines),
    pending_run: pending ? { id: pending.id, distance_km: pending.distance_km, ended_at: pending.ended_at } : null,
    today_km: roundTo(today?.s ?? 0, 3),
    unread: unread?.n ?? 0,
    world_rank: rank,
    avg_km: avg === null ? null : roundTo(avg, 3),
  };
}

// ---------------------------------------------------------------------------
// Runs

export interface RunInput {
  measured_km: unknown;
  started_at?: unknown;
  ended_at?: unknown;
  tz_offset_min?: unknown;
}

export async function recordRun(db: Db, player: PlayerRow, input: RunInput, now: number): Promise<RecordRunResponse> {
  const measured = Number(input.measured_km);
  if (!Number.isFinite(measured) || measured < 0) throw new HttpError(400, 'bad_distance');
  if (measured < 0.001) throw new HttpError(400, 'too_short');

  const endedRaw = Number(input.ended_at);
  const endedAt = Number.isFinite(endedRaw) ? clamp(Math.round(endedRaw), now - 7 * 24 * 3600_000, now) : now;
  const startedRaw = Number(input.started_at);
  const startedAt = Number.isFinite(startedRaw) ? clamp(Math.round(startedRaw), 0, endedAt) : endedAt;
  const tz = clamp(Math.round(Number(input.tz_offset_min) || 0), -840, 840);
  const localDate = localDateOf(endedAt, tz);

  const today = await db.first<{ s: number | null }>(
    'SELECT SUM(distance_km) AS s FROM runs WHERE player_id = ? AND local_date = ?',
    player.id,
    localDate,
  );
  const left = Math.max(0, DAILY_LIMIT_KM - (today?.s ?? 0));
  const measuredKm = roundTo(measured, 3);
  const distance = roundTo(Math.min(measuredKm, left), 3);
  if (distance < 0.001) throw new HttpError(409, 'daily_limit');

  // The paper grows with the number of recent runners and never shrinks.
  const active = await db.first<{ n: number }>(
    'SELECT COUNT(DISTINCT player_id) AS n FROM runs WHERE ended_at >= ? AND player_id <> ?',
    now - ACTIVE_WINDOW_MS,
    player.id,
  );
  const runners = (active?.n ?? 0) + 1;
  const half = Math.max(MIN_HALF_KM, Math.sqrt(runners * AREA_PER_ACTIVE_KM2) / 2);

  const id = randomToken(12);
  await db.batch([
    // An unused drawing right is lost once the next run is recorded.
    sql("UPDATE runs SET status = 'expired' WHERE player_id = ? AND status = 'pending'", player.id),
    sql(
      `INSERT INTO runs (id, player_id, distance_km, measured_km, started_at, ended_at, local_date, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      id,
      player.id,
      distance,
      measuredKm,
      startedAt,
      endedAt,
      localDate,
      now,
    ),
    sql('UPDATE world SET version = version + 1, half_km = MAX(half_km, ?) WHERE id = 1', roundTo(half, 3)),
    sql(
      `UPDATE players SET last_run_at = ?, last_run_km = ?, version = ${currentVersion} WHERE id = ?`,
      endedAt,
      distance,
      player.id,
    ),
  ]);
  return { run: { id, distance_km: distance, ended_at: endedAt }, capped: distance < measuredKm };
}

// ---------------------------------------------------------------------------
// Drawing

function normalizeStroke(raw: unknown, halfKm: number): Polyline {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_STROKE_POINTS) throw new HttpError(400, 'bad_stroke');
  const pts: Polyline = raw.map((p) => {
    if (!Array.isArray(p)) throw new HttpError(400, 'bad_stroke');
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new HttpError(400, 'bad_stroke');
    return [clamp(x, -halfKm, halfKm), clamp(y, -halfKm, halfKm)] as Pt;
  });
  const stroke = roundPolyline(pts, STROKE_DECIMALS);
  if (stroke.length < 2) throw new HttpError(400, 'bad_stroke');
  return stroke;
}

export interface DrawOutcome {
  response: DrawResponse;
  notes: PushNote[];
}

export async function drawRun(db: Db, playerId: string, runId: string, rawStroke: unknown, now: number): Promise<DrawOutcome> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const world = await db.first<{ version: number; half_km: number }>('SELECT version, half_km FROM world WHERE id = 1');
    if (!world) throw new HttpError(500, 'no_world');
    const run = await db.first<RunRow>('SELECT * FROM runs WHERE id = ? AND player_id = ?', runId, playerId);
    if (!run) throw new HttpError(404, 'run_not_found');
    if (run.status !== 'pending') throw new HttpError(409, run.status === 'expired' ? 'run_expired' : 'run_used');
    const me = await db.first<PlayerRow>('SELECT * FROM players WHERE id = ?', playerId);
    if (!me) throw new HttpError(404, 'player_not_found');

    const lines = JSON.parse(me.lines) as Polyline[];
    const territory = JSON.parse(me.territory) as MultiPolygon;
    const stroke = normalizeStroke(rawStroke, world.half_km);
    const tip = tipOf(lines);
    if (tip) {
      if (dist(stroke[0], tip) > TIP_TOLERANCE_KM) throw new HttpError(409, 'tip_moved');
      stroke[0] = tip;
    }
    const length = polylineLength(stroke);
    if (Math.abs(length - run.distance_km) > Math.max(0.01, run.distance_km * 0.02)) {
      throw new HttpError(400, 'length_mismatch');
    }

    const captured = roundMultiPolygon(computeCapture(lines, stroke), GEOM_DECIMALS);
    const myLines = appendStroke(lines, stroke);
    const myTerritory = captured.length ? roundMultiPolygon(unionAll([territory, captured]), GEOM_DECIMALS) : territory;
    const oldArea = multiPolygonArea(territory);
    const newArea = multiPolygonArea(myTerritory);
    const next = world.version + 1;

    const statements: Statement[] = [guardVersion(world.version), bumpWorld()];
    const events: Statement[] = [];
    const notes: PushNote[] = [];
    const took: TookEntry[] = [];
    const event = (to: string, type: string, actor: string, area: number | null) =>
      events.push(
        sql(
          `INSERT INTO events (player_id, type, actor_id, area_km2, run_km, run_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          to,
          type,
          actor,
          area === null ? null : roundTo(area, 9),
          run.distance_km,
          run.ended_at,
          now,
        ),
      );

    const cb = bboxOf(captured);
    if (cb) {
      const victims = await db.all<PlayerRow>(
        'SELECT * FROM players WHERE id <> ? AND maxx >= ? AND minx <= ? AND maxy >= ? AND miny <= ?',
        me.id,
        cb.minx,
        cb.maxx,
        cb.miny,
        cb.maxy,
      );
      for (const v of victims) {
        const vTerritory = JSON.parse(v.territory) as MultiPolygon;
        const vLines = JSON.parse(v.lines) as Polyline[];

        let lost = 0;
        let nextTerritory = vTerritory;
        const vb = bboxOf(vTerritory);
        if (vb && bboxIntersects(vb, cb)) {
          const before = multiPolygonArea(vTerritory);
          const after = roundMultiPolygon(differenceOf(vTerritory, captured), GEOM_DECIMALS);
          lost = before - multiPolygonArea(after);
          if (lost > MIN_LOSS_KM2) nextTerritory = after;
          else lost = 0;
        }

        const nextLines = clipPolylinesOutside(vLines, captured).map((pl) => roundPolyline(pl, GEOM_DECIMALS));
        const linesChanged = JSON.stringify(nextLines) !== JSON.stringify(vLines);
        if (!lost && !linesChanged) continue;

        statements.push(updateGeometry(v.id, nextTerritory, nextLines, next));
        const note = (kind: PushNote['kind'], area: number) =>
          notes.push({ player_id: v.id, lang: v.lang, kind, actor: me.nickname, run_km: run.distance_km, area_km2: area });

        if (lost) {
          event(v.id, 'taken', me.id, lost);
          event(me.id, 'took', v.id, lost);
          note('taken', lost);
          took.push({ player_id: v.id, nickname: v.nickname, color: v.color, area_km2: roundTo(lost, 9) });
        }
        const oldTip = tipOf(vLines);
        const newTip = tipOf(nextLines);
        if (vLines.length && !nextLines.length) {
          event(v.id, 'wiped', me.id, null);
          note('wiped', 0);
        } else if (oldTip && newTip && dist(oldTip, newTip) > 1e-6) {
          event(v.id, 'tip_taken', me.id, null);
          note('tip_taken', 0);
        }
      }
    }

    statements.push(updateGeometry(me.id, myTerritory, myLines, next));
    statements.push(sql("UPDATE runs SET status = 'drawn' WHERE id = ?", run.id));
    statements.push(...events);

    try {
      await db.batch(statements);
    } catch (err) {
      const latest = await db.first<{ version: number }>('SELECT version FROM world WHERE id = 1');
      if (latest && latest.version !== world.version) continue; // someone else wrote first; redo
      throw err;
    }

    took.sort((a, b) => b.area_km2 - a.area_km2);
    return {
      response: {
        gained_km2: roundTo(Math.max(0, newArea - oldArea), 9),
        area_km2: roundTo(newArea, 9),
        took,
        world_rank: await worldRank(db, roundTo(newArea, 9)),
      },
      notes,
    };
  }
  throw new HttpError(503, 'busy');
}

// ---------------------------------------------------------------------------
// Rankings and events

export async function rankings(
  db: Db,
  me: PlayerRow | null,
  scope: 'world' | 'class',
  clsParam: number | null,
  now: number,
): Promise<RankingResponse> {
  const since = now - ACTIVE_WINDOW_MS;
  const myAvg = me ? await averageKm(db, me.id, now) : null;
  const myCls = myAvg === null ? null : classOf(myAvg);

  if (scope === 'world') {
    const rows = await db.all<RankingEntry>(
      'SELECT id, nickname, color, area_km2 FROM players WHERE area_km2 > 0 ORDER BY area_km2 DESC, id LIMIT 100',
    );
    return {
      scope,
      cls: null,
      entries: rows.map((r, i) => ({ ...r, rank: i + 1 })),
      my_rank: me ? await worldRank(db, me.area_km2) : null,
      my_cls: myCls,
      my_avg_km: myAvg,
    };
  }

  const cls = clsParam !== null && clsParam >= 0 && clsParam < CLASS_COUNT ? clsParam : (myCls ?? 0);
  const [lo, hi] = classRange(cls);
  const upper = Number.isFinite(hi) ? hi : 1e9;
  const averages = `SELECT player_id, AVG(distance_km) AS avg_km FROM runs
    WHERE ended_at >= ? AND distance_km > 0 GROUP BY player_id`;
  const rows = await db.all<RankingEntry>(
    `SELECT p.id, p.nickname, p.color, p.area_km2, a.avg_km FROM (${averages}) a
     JOIN players p ON p.id = a.player_id
     WHERE a.avg_km >= ? AND a.avg_km < ?
     ORDER BY p.area_km2 DESC, p.id LIMIT 100`,
    since,
    lo,
    upper,
  );
  let myRank: number | null = null;
  if (me && myCls === cls) {
    const row = await db.first<{ n: number }>(
      `SELECT COUNT(*) AS n FROM (${averages}) a JOIN players p ON p.id = a.player_id
       WHERE a.avg_km >= ? AND a.avg_km < ? AND p.area_km2 > ?`,
      since,
      lo,
      upper,
      me.area_km2,
    );
    myRank = (row?.n ?? 0) + 1;
  }
  return {
    scope,
    cls,
    entries: rows.map((r, i) => ({ ...r, avg_km: roundTo(r.avg_km ?? 0, 3), rank: i + 1 })),
    my_rank: myRank,
    my_cls: myCls,
    my_avg_km: myAvg === null ? null : roundTo(myAvg, 3),
  };
}

export async function listEvents(db: Db, playerId: string, before: number): Promise<{ events: EventItem[]; last_seen_id: number }> {
  const events = await db.all<EventItem>(
    `SELECT e.id, e.type, e.actor_id, p.nickname AS actor_nickname, p.color AS actor_color,
            e.area_km2, e.run_km, e.run_at, e.created_at
     FROM events e LEFT JOIN players p ON p.id = e.actor_id
     WHERE e.player_id = ? AND (? = 0 OR e.id < ?)
     ORDER BY e.id DESC LIMIT 50`,
    playerId,
    before,
    before,
  );
  const seen = await db.first<{ last_seen_id: number }>('SELECT last_seen_id FROM event_reads WHERE player_id = ?', playerId);
  return { events, last_seen_id: seen?.last_seen_id ?? 0 };
}

export async function markEventsSeen(db: Db, playerId: string, lastId: number): Promise<void> {
  await db.run(
    `INSERT INTO event_reads (player_id, last_seen_id) VALUES (?, ?)
     ON CONFLICT (player_id) DO UPDATE SET last_seen_id = MAX(last_seen_id, excluded.last_seen_id)`,
    playerId,
    lastId,
  );
}
