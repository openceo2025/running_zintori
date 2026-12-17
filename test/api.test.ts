import { createECDH, randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
// @ts-ignore -- http_ece ships no type declarations
import ece from 'http_ece';
import { generateVapidKeys } from '../src/server/push.ts';
import type { Polyline } from '../src/shared/geometry.ts';
import type { CreatePlayerResponse, DrawResponse, EventsResponse, RankingResponse, RecordRunResponse, SyncResponse } from '../src/shared/types.ts';
import { createApp } from '../src/server/app.ts';
import type { AppConfig } from '../src/server/config.ts';
import type { Db } from '../src/server/db.ts';
import { nodeDb } from '../src/server/db-node.ts';

const cfg: AppConfig = { vapid: null, google: null, publicUrl: null, debugTools: false };

let db: Db;
let app: ReturnType<typeof createApp>;

async function call<T>(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await app.request(path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as T };
}

async function join(nickname: string, color: string) {
  const { status, data } = await call<CreatePlayerResponse>('POST', '/api/players', undefined, { nickname, color, lang: 'ja' });
  expect(status).toBe(200);
  return data;
}

async function runAndDraw(token: string, stroke: Polyline) {
  let km = 0;
  for (let i = 1; i < stroke.length; i++) km += Math.hypot(stroke[i][0] - stroke[i - 1][0], stroke[i][1] - stroke[i - 1][1]);
  const run = await call<RecordRunResponse>('POST', '/api/runs', token, { measured_km: km, started_at: Date.now() - 1800_000, ended_at: Date.now() });
  expect(run.status).toBe(200);
  const drawn = await call<DrawResponse>('POST', `/api/runs/${run.data.run.id}/draw`, token, { stroke });
  expect(drawn.status).toBe(200);
  return drawn.data;
}

async function me(token: string) {
  return (await call<SyncResponse>('GET', '/api/sync?since=0', token)).data;
}

beforeEach(() => {
  db = nodeDb(':memory:');
  app = createApp(db, cfg);
});

describe('a game between two players', () => {
  it('captures, takes tips, wipes out and respawns', async () => {
    const a = await join('あお', '#2f5dd7');
    const b = await join('あか', '#e8453c');

    // A closes a 1 km square.
    const first = await runAndDraw(a.token, [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]);
    expect(first.gained_km2).toBeCloseTo(1, 6);
    expect(first.world_rank).toBe(1);

    // B's first loop overlaps A's top-right quarter.
    const second = await runAndDraw(b.token, [[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5], [0.5, 0.5]]);
    expect(second.gained_km2).toBeCloseTo(1, 6);
    expect(second.took).toHaveLength(1);
    expect(second.took[0].area_km2).toBeCloseTo(0.25, 6);

    let world = await me(a.token);
    const aPublic = world.players.find((p) => p.id === a.me.id)!;
    expect(aPublic.area_km2).toBeCloseTo(0.75, 6);
    expect(aPublic.lines).toHaveLength(2); // the erased corner split A's line in two
    expect(world.me!.tip).toEqual([0, 0]);
    expect(world.me!.unread).toBe(1);

    // B encloses A's tip; A continues from where the line left B's new area.
    await runAndDraw(b.token, [[0.5, 0.5], [0.5, -0.3], [-0.3, -0.3], [-0.3, 0.3], [0.6, 0.3]]);
    world = await me(a.token);
    expect(world.me!.tip![0]).toBeCloseTo(0, 6);
    expect(world.me!.tip![1]).toBeCloseTo(0.3, 6);
    expect(world.me!.area_km2).toBeCloseTo(0.6, 6);

    // A cannot start anywhere but the tip.
    const run = await call<RecordRunResponse>('POST', '/api/runs', a.token, { measured_km: 1 });
    const wrongStart = await call('POST', `/api/runs/${run.data.run.id}/draw`, a.token, { stroke: [[3, 3], [4, 3]] });
    expect(wrongStart.status).toBe(409);
    const tooShort = await call('POST', `/api/runs/${run.data.run.id}/draw`, a.token, { stroke: [[0, 0.3], [0, 0.8]] });
    expect(tooShort.status).toBe(400);

    // B surrounds everything A has left.
    const wipe = await runAndDraw(b.token, [[0.6, 0.3], [0.6, -0.5], [1.6, -0.5], [1.6, 1.6], [-0.5, 1.6], [-0.5, -0.4], [0.7, -0.4]]);
    expect(wipe.took[0].area_km2).toBeCloseTo(0.6, 6);
    world = await me(a.token);
    expect(world.me!.tip).toBeNull();
    expect(world.me!.area_km2).toBe(0);

    const events = await call<EventsResponse>('GET', '/api/events', a.token);
    // Newest first; within one drawing the loss is recorded before the wipe-out.
    expect(events.data.events.map((e) => e.type)).toEqual(['wiped', 'taken', 'tip_taken', 'taken', 'taken']);
    expect(events.data.events[1].actor_nickname).toBe('あか');
    expect(events.data.events[1].run_km).toBeCloseTo(9.2, 6);

    // With no line left, A respawns anywhere.
    const respawn = await runAndDraw(a.token, [[5, 5], [6, 5]]);
    expect(respawn.gained_km2).toBe(0);
    world = await me(a.token);
    expect(world.me!.tip).toEqual([6, 5]);

    const ranking = await call<RankingResponse>('GET', '/api/rankings?scope=world', a.token);
    expect(ranking.data.entries[0].id).toBe(b.me.id);
    expect(ranking.data.my_rank).toBeNull();
    const byClass = await call<RankingResponse>('GET', '/api/rankings?scope=class', b.token);
    expect(byClass.data.my_cls).toBe(2); // B averages (4 + 3.1 + 9.2) / 3 km
    expect(byClass.data.my_rank).toBe(1);
  });

  it('keeps the old loop when a later stroke only pokes into it', async () => {
    const a = await join('ひとり', '#3ba55c');
    await runAndDraw(a.token, [[-0.5, 0], [1, 0], [1, 1], [0, 1], [0, -0.5]]);
    const poke = await runAndDraw(a.token, [[0, -0.5], [0.3, -0.5], [0.3, 0.5]]);
    expect(poke.gained_km2).toBeCloseTo(0.15, 6);
  });
});

describe('runs', () => {
  it('drops an unused drawing right when the next run is recorded', async () => {
    const a = await join('はしる', '#f57c2b');
    const first = await call<RecordRunResponse>('POST', '/api/runs', a.token, { measured_km: 2 });
    await call<RecordRunResponse>('POST', '/api/runs', a.token, { measured_km: 3 });
    const late = await call<{ error: string }>('POST', `/api/runs/${first.data.run.id}/draw`, a.token, { stroke: [[0, 0], [2, 0]] });
    expect(late.status).toBe(409);
    expect(late.data.error).toBe('run_expired');
    expect((await me(a.token)).me!.pending_run!.distance_km).toBe(3);
  });

  it('caps the day at 100 km in the runner’s time zone', async () => {
    const a = await join('ultra', '#6a4cc9');
    const at = Date.UTC(2026, 8, 28, 3, 0); // 12:00 in Tokyo
    const tz = -540;
    const r1 = await call<RecordRunResponse>('POST', '/api/runs', a.token, { measured_km: 99, ended_at: at, tz_offset_min: tz });
    expect(r1.data.capped).toBe(false);
    const r2 = await call<RecordRunResponse>('POST', '/api/runs', a.token, { measured_km: 5, ended_at: at + 60_000, tz_offset_min: tz });
    expect(r2.data.run.distance_km).toBe(1);
    expect(r2.data.capped).toBe(true);
    const r3 = await call<{ error: string }>('POST', '/api/runs', a.token, { measured_km: 1, ended_at: at + 120_000, tz_offset_min: tz });
    expect(r3.status).toBe(409);
    expect(r3.data.error).toBe('daily_limit');
  });

  it('grows the paper as more people run', async () => {
    for (let i = 0; i < 12; i++) {
      const p = await join(`runner${i}`, '#1fa3a0');
      await call('POST', '/api/runs', p.token, { measured_km: 1 });
    }
    const world = await me('');
    // 12 runners x 50 km² = 600 km², a square about 24.5 km wide.
    expect(world.half_km).toBeCloseTo(Math.sqrt(600) / 2, 2);
  });
});

describe('concurrency', () => {
  it('redoes a draw when another write lands first', async () => {
    const a = await join('せっかち', '#e4579b');
    const run = await call<RecordRunResponse>('POST', '/api/runs', a.token, { measured_km: 4 });
    // Simulate a concurrent writer: the first batch of the draw finds the world moved on.
    const inner = db;
    let interfered = false;
    db = {
      ...inner,
      async batch(statements) {
        if (!interfered && statements.some((s) => s.sql.includes('conflict_guard'))) {
          interfered = true;
          await inner.run('UPDATE world SET version = version + 1 WHERE id = 1');
        }
        return inner.batch(statements);
      },
    };
    app = createApp(db, cfg);
    const res = await call<DrawResponse>('POST', `/api/runs/${run.data.run.id}/draw`, a.token, {
      stroke: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]],
    });
    expect(interfered).toBe(true);
    expect(res.status).toBe(200);
    expect(res.data.area_km2).toBeCloseTo(1, 6);
  });
});

describe('push notifications', () => {
  it('sends the victim an encrypted notification and forgets dead subscriptions', async () => {
    const vapid = { ...(await generateVapidKeys()), subject: 'mailto:test@example.com' };
    app = createApp(db, { ...cfg, vapid });
    const a = await join('あお', '#2f5dd7');
    const b = await join('あか', '#e8453c');
    const phone = createECDH('prime256v1');
    phone.generateKeys();
    const auth = randomBytes(16).toString('base64url');
    const sub = await call('POST', '/api/push/subscribe', a.token, {
      endpoint: 'https://push.example.com/send/abc',
      keys: { p256dh: phone.getPublicKey().toString('base64url'), auth },
    });
    expect(sub.status).toBe(200);

    const sent: { url: string; init: RequestInit }[] = [];
    let reply = 201;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent.push({ url: String(url), init });
      return new Response(null, { status: reply });
    }) as typeof fetch;
    const settle = async (n: number) => {
      for (let i = 0; i < 100 && sent.length < n; i++) await new Promise((r) => setTimeout(r, 10));
    };
    try {
      await runAndDraw(a.token, [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]);
      await runAndDraw(b.token, [[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5], [0.5, 0.5]]);
      await settle(1);
      expect(sent).toHaveLength(1);
      const headers = sent[0].init.headers as Record<string, string>;
      expect(sent[0].url).toBe('https://push.example.com/send/abc');
      expect(headers.Authorization).toMatch(/^vapid t=.+, k=/);
      expect(headers['Content-Encoding']).toBe('aes128gcm');
      const plain = ece.decrypt(Buffer.from(sent[0].init.body as Uint8Array), { version: 'aes128gcm', privateKey: phone, authSecret: auth });
      const msg = JSON.parse(plain.toString('utf8'));
      expect(msg.body).toContain('「あか」が');
      expect(msg.url).toBe('/#news');

      // A 410 from the push service means the phone unsubscribed: stop sending to it.
      reply = 410;
      await runAndDraw(b.token, [[0.5, 0.5], [0.5, -0.5], [0.2, -0.5], [0.2, 0.3], [0.7, 0.3]]);
      await settle(2);
      expect(sent).toHaveLength(2);
      for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 10));
      const left = await db.all('SELECT * FROM push_subs');
      expect(left).toHaveLength(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('sign-in for carrying a game over', () => {
  const google = { clientId: 'client-123', clientSecret: 'secret' };

  /** Walks the redirect flow with Google's token endpoint stubbed to return `sub`. */
  async function signIn(sub: string, ticket?: string): Promise<string> {
    const start = await app.request(`/auth/google/start${ticket ? `?ticket=${ticket}` : ''}`);
    expect(start.status).toBe(302);
    const state = new URL(start.headers.get('Location')!).searchParams.get('state')!;
    const payload = Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: google.clientId, sub })).toString('base64url');
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => Response.json({ id_token: `x.${payload}.y` })) as unknown as typeof fetch;
    try {
      const cb = await app.request(`/auth/google/callback?state=${state}&code=abc`);
      return cb.headers.get('Location')!;
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  it('links a game, then restores it on another device', async () => {
    app = createApp(db, { ...cfg, google, publicUrl: 'https://game.example.com' });
    const a = await join('ひっこし', '#9bc53d');
    const ticket = await call<{ ticket: string }>('POST', '/api/auth/ticket', a.token);
    const linked = await signIn('google-user-1', ticket.data.ticket);
    const code = /^\/#login=(.+)$/.exec(linked)![1];
    expect((await me(a.token)).me!.linked).toBe(true);
    // Exchanging the code issues a token for the same player.
    const same = await call<CreatePlayerResponse>('POST', '/api/auth/exchange', undefined, { code });
    expect(same.data.me.id).toBe(a.me.id);
    expect((await call('POST', '/api/auth/exchange', undefined, { code })).status).toBe(400); // one-time

    // A new phone signs in with the same Google account and gets the game back.
    const restored = await signIn('google-user-1');
    const code2 = /^\/#login=(.+)$/.exec(restored)![1];
    const other = await call<CreatePlayerResponse>('POST', '/api/auth/exchange', undefined, { code: code2 });
    expect(other.data.me.id).toBe(a.me.id);
    expect(other.data.token).not.toBe(a.token);
    expect((await me(a.token)).me).not.toBeNull(); // the old phone keeps working too
  });

  it('refuses an account that has no game yet', async () => {
    app = createApp(db, { ...cfg, google });
    expect(await signIn('stranger')).toBe('/#login=not_linked');
  });

  it('never stores the account id itself', async () => {
    app = createApp(db, { ...cfg, google });
    const a = await join('ひみつ', '#b04bc2');
    const ticket = await call<{ ticket: string }>('POST', '/api/auth/ticket', a.token);
    await signIn('google-user-secret', ticket.data.ticket);
    const row = await db.first<{ auth_sub_hash: string }>('SELECT auth_sub_hash FROM players WHERE id = ?', a.me.id);
    expect(row!.auth_sub_hash).toBeTruthy();
    expect(row!.auth_sub_hash).not.toContain('google-user-secret');
  });
});

describe('profile', () => {
  it('rejects empty nicknames and bad colors', async () => {
    expect((await call('POST', '/api/players', undefined, { nickname: '  ', color: '#ffffff' })).status).toBe(400);
    expect((await call('POST', '/api/players', undefined, { nickname: 'ok', color: 'red' })).status).toBe(400);
  });

  it('updates nickname and color, visible to others', async () => {
    const a = await join('before', '#2b2a33');
    const res = await call<{ me: { nickname: string; color: string } }>('PATCH', '/api/me', a.token, { nickname: 'after', color: '#F2DA3A' });
    expect(res.data.me.nickname).toBe('after');
    expect(res.data.me.color).toBe('#f2da3a');
    const world = await me('');
    expect(world.players.find((p) => p.id === a.me.id)!.nickname).toBe('after');
  });
});
