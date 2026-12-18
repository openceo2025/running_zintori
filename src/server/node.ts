// Node.js entry point (VPS). Serves the API and the built client from one process.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createApp } from './app.ts';
import { configFromEnv } from './config.ts';
import { nodeDb } from './db-node.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

const env = process.env;
const staticDir = env.STATIC_DIR ?? 'dist/client';
const db = nodeDb(env.DB_PATH ?? 'data/hashirigaki.db');
const cfg = configFromEnv(env);

const root = new Hono();
root.route('/', createApp(db, cfg));
root.use(
  '/*',
  serveStatic({
    root: staticDir,
    onFound: (path, c) => {
      // The service worker and the page must always be fresh; hashed assets can be cached forever.
      if (path.includes('/assets/')) c.header('Cache-Control', 'public, max-age=31536000, immutable');
      else c.header('Cache-Control', 'no-cache');
    },
  }),
);
root.get('*', serveStatic({ path: join(staticDir, 'index.html') }));

const port = Number(env.PORT ?? 8787);
serve({ fetch: root.fetch, port, hostname:env.HASHIRIGAKI_LISTEN_HOST || undefined }, (info) => {
  console.log(`Hashirigaki is listening on http://localhost:${info.port}`);
  if (!cfg.vapid) console.log('Push notifications are off: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (npm run gen:vapid).');
  if (!cfg.google) console.log('Sign-in is off: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.');
});
