import { createECDH } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-ignore -- http_ece ships no type declarations
import ece from 'http_ece';
import { b64urlDecode, b64urlEncode, encryptPayload, generateVapidKeys, p256Jwk, vapidAuthorization } from '../src/server/push.ts';

describe('encryptPayload', () => {
  it('matches the RFC 8291 appendix A example', async () => {
    const body = await encryptPayload(
      new TextEncoder().encode('When I grow up, I want to be a watermelon'),
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      'BTBZMqHH6r4Tts7J_aSIgg',
      {
        senderPrivate: b64urlDecode('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
        senderPublic: b64urlDecode(
          'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
        ),
        salt: b64urlDecode('DGv6ra1nlYgDCS1FRnbzlw'),
      },
    );
    expect(b64urlEncode(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('decrypts with an independent implementation', async () => {
    const ua = createECDH('prime256v1');
    ua.generateKeys();
    const auth = b64urlEncode(crypto.getRandomValues(new Uint8Array(16)));
    const body = await encryptPayload(new TextEncoder().encode('陣地を取られました'), b64urlEncode(ua.getPublicKey()), auth);
    const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret: auth });
    expect(plain.toString('utf8')).toBe('陣地を取られました');
  });
});

describe('vapidAuthorization', () => {
  it('produces an ES256 JWT that verifies with the public key', async () => {
    const keys = { ...(await generateVapidKeys()), subject: 'mailto:test@example.com' };
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, 1_700_000_000_000);
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    expect(match).not.toBeNull();
    const [, h, c, s, k] = match;
    expect(k).toBe(keys.publicKey);
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(c)));
    expect(claims.aud).toBe('https://fcm.googleapis.com');
    expect(claims.sub).toBe('mailto:test@example.com');
    const jwk = p256Jwk(new Uint8Array(32), b64urlDecode(keys.publicKey));
    delete jwk.d;
    const pub = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pub,
      b64urlDecode(s),
      new TextEncoder().encode(`${h}.${c}`),
    );
    expect(ok).toBe(true);
  });
});
