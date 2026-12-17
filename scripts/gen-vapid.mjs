// Prints a fresh VAPID key pair for Web Push. Put the values in .env (or Workers secrets).
const toB64url = (bytes) => Buffer.from(bytes).toString('base64url');

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));

console.log(`VAPID_PUBLIC_KEY=${toB64url(pub)}`);
console.log(`VAPID_PRIVATE_KEY=${jwk.d}`);
console.log('VAPID_SUBJECT=mailto:you@example.com');
