import type { Db, SqlValue } from './db.ts';

// The slice of the Cloudflare D1 API this app uses. Declared here instead of pulling in
// @cloudflare/workers-types, whose globals clash with the DOM types the client needs.
interface D1Statement {
  bind(...values: SqlValue[]): D1Statement;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta: { changes?: number } }>;
}

export interface D1Database {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<unknown>;
}

/** Cloudflare D1 adapter. D1 runs a batch as a single transaction. */
export function d1Db(d1: D1Database): Db {
  return {
    async all<T>(text: string, ...params: SqlValue[]) {
      const res = await d1.prepare(text).bind(...params).all<T>();
      return res.results;
    },
    async first<T>(text: string, ...params: SqlValue[]) {
      return (await d1.prepare(text).bind(...params).first<T>()) ?? null;
    },
    async run(text: string, ...params: SqlValue[]) {
      const res = await d1.prepare(text).bind(...params).run();
      return { changes: res.meta.changes ?? 0 };
    },
    async batch(statements) {
      if (!statements.length) return;
      await d1.batch(statements.map((st) => d1.prepare(st.sql).bind(...st.params)));
    },
  };
}
