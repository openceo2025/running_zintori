// Runs the built server with a throwaway database and the "+1 km" test button,
// for trying the game on a computer without GPS. Build first: npm run build
process.env.DEBUG_TOOLS ??= '1';
process.env.DB_PATH ??= 'data/preview.db';
process.env.PORT ??= '8787';

// Push needs a VAPID key pair; make a temporary one if none is configured.
if (!process.env.VAPID_PUBLIC_KEY) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  process.env.VAPID_PUBLIC_KEY = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
  process.env.VAPID_PRIVATE_KEY = jwk.d;
}

await import('../dist/server/node.mjs');
