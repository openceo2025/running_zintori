import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { Db, SqlValue } from './db.ts';

/** node:sqlite adapter. Calls are synchronous underneath, so a batch never interleaves. */
export function nodeDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');

  const cache = new Map<string, StatementSync>();
  const prep = (text: string) => {
    let st = cache.get(text);
    if (!st) {
      st = db.prepare(text);
      cache.set(text, st);
    }
    return st;
  };

  return {
    async all<T>(text: string, ...params: SqlValue[]) {
      return prep(text).all(...params) as T[];
    },
    async first<T>(text: string, ...params: SqlValue[]) {
      return (prep(text).get(...params) as T | undefined) ?? null;
    },
    async run(text: string, ...params: SqlValue[]) {
      return { changes: Number(prep(text).run(...params).changes) };
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        for (const st of statements) prep(st.sql).run(...st.params);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}
