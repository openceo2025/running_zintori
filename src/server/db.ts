// A minimal async SQLite interface implemented by both Cloudflare D1 and node:sqlite.

export type SqlValue = string | number | null;

export interface Statement {
  sql: string;
  params: SqlValue[];
}

export interface Db {
  all<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): Promise<T[]>;
  first<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): Promise<T | null>;
  run(sql: string, ...params: SqlValue[]): Promise<{ changes: number }>;
  /** Runs all statements in one transaction; any error rolls every one back. */
  batch(statements: Statement[]): Promise<void>;
}

export const sql = (text: string, ...params: SqlValue[]): Statement => ({ sql: text, params });

export const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS world (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL,
    half_km REAL NOT NULL
  )`,
  `INSERT OR IGNORE INTO world (id, version, half_km) VALUES (1, 0, 10)`,
  // Inserting a 0 here fails the CHECK and aborts the surrounding batch.
  `CREATE TABLE IF NOT EXISTS conflict_guard (ok INTEGER NOT NULL CHECK (ok = 1))`,
  `CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    nickname TEXT NOT NULL,
    color TEXT NOT NULL,
    lang TEXT NOT NULL DEFAULT 'ja',
    territory TEXT NOT NULL DEFAULT '[]',
    lines TEXT NOT NULL DEFAULT '[]',
    area_km2 REAL NOT NULL DEFAULT 0,
    minx REAL, miny REAL, maxx REAL, maxy REAL,
    last_run_at INTEGER,
    last_run_km REAL,
    version INTEGER NOT NULL DEFAULT 0,
    auth_sub_hash TEXT UNIQUE,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS players_version ON players (version)`,
  `CREATE INDEX IF NOT EXISTS players_area ON players (area_km2)`,
  `CREATE TABLE IF NOT EXISTS tokens (
    token_hash TEXT PRIMARY KEY,
    player_id TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL,
    distance_km REAL NOT NULL,
    measured_km REAL NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL,
    local_date TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS runs_player ON runs (player_id, ended_at)`,
  `CREATE INDEX IF NOT EXISTS runs_ended ON runs (ended_at)`,
  `CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL,
    type TEXT NOT NULL,
    actor_id TEXT,
    area_km2 REAL,
    run_km REAL,
    run_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS events_player ON events (player_id, id)`,
  `CREATE TABLE IF NOT EXISTS event_reads (
    player_id TEXT PRIMARY KEY,
    last_seen_id INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS push_subs (
    endpoint TEXT PRIMARY KEY,
    player_id TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS push_player ON push_subs (player_id)`,
  // Short-lived one-time values: OAuth state, link tickets, login codes.
  `CREATE TABLE IF NOT EXISTS auth_tickets (
    id_hash TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    player_id TEXT,
    expires_at INTEGER NOT NULL
  )`,
];

export async function ensureSchema(db: Db): Promise<void> {
  await db.batch(SCHEMA.map((s) => sql(s)));
}
