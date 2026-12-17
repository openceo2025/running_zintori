// Local development: the API server (restarts on change) plus Vite with hot reload.
// Open http://localhost:5173 — Vite forwards /api and /auth to the API server.
import { spawn } from 'node:child_process';

const children = [
  spawn(process.execPath, ['--watch', 'src/server/node.ts'], {
    stdio: 'inherit',
    env: { PORT: '8787', DB_PATH: 'data/dev.db', ...process.env },
  }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' }),
];

const stop = () => {
  for (const c of children) c.kill();
  process.exit();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const c of children) c.on('exit', stop);
