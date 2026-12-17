// Bundles the Node.js server into one file so the VPS only needs `node dist/server/node.mjs`.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/server/node.ts'],
  outfile: 'dist/server/node.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  // Some dependencies are CommonJS and expect `require`.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
console.log('server bundle written to dist/server/node.mjs');
