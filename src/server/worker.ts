// Cloudflare Workers entry point (ChatGPT Sites runs on Workers + D1).
// Static files are served by the assets binding; only /api and /auth reach this code.
import { createApp } from './app.ts';
import { configFromEnv } from './config.ts';
import { d1Db, type D1Database } from './db-d1.ts';

interface Env {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  props: unknown;
}

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/') && !pathname.startsWith('/auth/')) return env.ASSETS.fetch(request);
    app ??= createApp(d1Db(env.DB), configFromEnv(env as unknown as Record<string, unknown>));
    return app.fetch(request, env, ctx);
  },
};
