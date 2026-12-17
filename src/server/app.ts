import { Hono, type Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { NICKNAME_MAX, type ConfigResponse, type CreatePlayerResponse, type Lang, type SyncResponse } from '../shared/types.ts';
import type { AppConfig } from './config.ts';
import { ensureSchema, sql, type Db } from './db.ts';
import {
  bumpWorld,
  currentVersion,
  drawRun,
  listEvents,
  markEventsSeen,
  meFor,
  rankings,
  recordRun,
  toPublic,
  type PlayerRow,
} from './game.ts';
import { pushText, type PushNote } from './messages.ts';
import { b64urlDecode, sendPush } from './push.ts';
import { HttpError, clamp, randomToken, sha256 } from './util.ts';

const TICKET_TTL_MS = 10 * 60_000;

function parseNickname(raw: unknown): string {
  const nick = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const len = [...nick].length;
  if (len < 1 || len > NICKNAME_MAX) throw new HttpError(400, 'bad_nickname');
  return nick;
}

function parseColor(raw: unknown): string {
  const color = String(raw ?? '').toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(color)) throw new HttpError(400, 'bad_color');
  return color;
}

function parseLang(raw: unknown): Lang {
  return raw === 'en' ? 'en' : 'ja';
}

async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const data = await c.req.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

/** Keeps a task running after the response on Workers; on Node it simply runs. */
function background(c: Context, task: Promise<unknown>): void {
  const safe = task.catch((err) => console.error('background task failed', err));
  try {
    c.executionCtx.waitUntil(safe);
  } catch {
    // No execution context outside Workers.
  }
}

export function createApp(db: Db, cfg: AppConfig) {
  const app = new Hono();
  let ready: Promise<void> | null = null;

  app.use('*', async (_c, next) => {
    ready ??= ensureSchema(db).catch((err) => {
      ready = null;
      throw err;
    });
    await ready;
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.code }, err.status as ContentfulStatusCode);
    console.error(err);
    return c.json({ error: 'server_error' }, 500);
  });

  const optionalPlayer = async (c: Context): Promise<PlayerRow | null> => {
    const m = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '');
    if (!m) return null;
    return db.first<PlayerRow>(
      'SELECT p.* FROM tokens t JOIN players p ON p.id = t.player_id WHERE t.token_hash = ?',
      await sha256(m[1]),
    );
  };
  const requirePlayer = async (c: Context): Promise<PlayerRow> => {
    const p = await optionalPlayer(c);
    if (!p) throw new HttpError(401, 'unauthorized');
    return p;
  };
  const tzOf = (c: Context) => clamp(Math.round(Number(c.req.query('tz')) || 0), -840, 840);

  const createTicket = async (kind: string, playerId: string | null, ttl = TICKET_TTL_MS) => {
    const raw = randomToken();
    const now = Date.now();
    await db.batch([
      sql('DELETE FROM auth_tickets WHERE expires_at < ?', now),
      sql('INSERT INTO auth_tickets (id_hash, kind, player_id, expires_at) VALUES (?, ?, ?, ?)', await sha256(raw), kind, playerId, now + ttl),
    ]);
    return raw;
  };
  const consumeTicket = async (kind: string, raw: string | undefined) => {
    if (!raw) return null;
    const hash = await sha256(raw);
    const row = await db.first<{ player_id: string | null; expires_at: number }>(
      'SELECT player_id, expires_at FROM auth_tickets WHERE id_hash = ? AND kind = ?',
      hash,
      kind,
    );
    if (!row) return null;
    await db.run('DELETE FROM auth_tickets WHERE id_hash = ?', hash);
    return row.expires_at >= Date.now() ? row : null;
  };
  const issueToken = async (playerId: string) => {
    const token = randomToken(24);
    await db.run('INSERT INTO tokens (token_hash, player_id, created_at) VALUES (?, ?, ?)', await sha256(token), playerId, Date.now());
    return token;
  };

  const deliver = async (notes: PushNote[]) => {
    const vapid = cfg.vapid;
    if (!vapid || !notes.length) return;
    const ids = [...new Set(notes.map((n) => n.player_id))];
    const subs = await db.all<{ endpoint: string; player_id: string; p256dh: string; auth: string }>(
      `SELECT endpoint, player_id, p256dh, auth FROM push_subs WHERE player_id IN (${ids.map(() => '?').join(',')})`,
      ...ids,
    );
    await Promise.all(
      notes.flatMap((note, i) =>
        subs
          .filter((s) => s.player_id === note.player_id)
          .map(async (s) => {
            const { title, body } = pushText(note);
            // A unique tag keeps every notification instead of replacing the last one.
            const result = await sendPush(s, { title, body, url: '/#news', tag: `${note.kind}-${Date.now()}-${i}` }, vapid);
            if (result === 'gone') await db.run('DELETE FROM push_subs WHERE endpoint = ?', s.endpoint);
          }),
      ),
    );
  };

  // -------------------------------------------------------------------------

  app.get('/api/config', (c) =>
    c.json<ConfigResponse>({
      vapid_public_key: cfg.vapid?.publicKey ?? null,
      login_provider: cfg.google ? 'google' : null,
      debug_tools: cfg.debugTools,
    }),
  );

  app.post('/api/players', async (c) => {
    const b = await body(c);
    const nickname = parseNickname(b.nickname);
    const color = parseColor(b.color);
    const lang = parseLang(b.lang);
    const id = randomToken(9);
    const token = randomToken(24);
    const now = Date.now();
    await db.batch([
      bumpWorld(),
      sql(
        `INSERT INTO players (id, nickname, color, lang, version, created_at) VALUES (?, ?, ?, ?, ${currentVersion}, ?)`,
        id,
        nickname,
        color,
        lang,
        now,
      ),
      sql('INSERT INTO tokens (token_hash, player_id, created_at) VALUES (?, ?, ?)', await sha256(token), id, now),
    ]);
    const player = (await db.first<PlayerRow>('SELECT * FROM players WHERE id = ?', id))!;
    return c.json<CreatePlayerResponse>({ token, me: await meFor(db, player, tzOf(c), now) });
  });

  app.get('/api/sync', async (c) => {
    const since = Math.max(0, Math.floor(Number(c.req.query('since')) || 0));
    const world = await db.first<{ version: number; half_km: number }>('SELECT version, half_km FROM world WHERE id = 1');
    const rows = await db.all<PlayerRow>('SELECT * FROM players WHERE version > ? ORDER BY version', since);
    const player = await optionalPlayer(c);
    return c.json<SyncResponse>({
      version: world?.version ?? 0,
      half_km: world?.half_km ?? 10,
      players: rows.map(toPublic),
      me: player ? await meFor(db, player, tzOf(c), Date.now()) : null,
    });
  });

  app.patch('/api/me', async (c) => {
    const player = await requirePlayer(c);
    const b = await body(c);
    const nickname = b.nickname === undefined ? player.nickname : parseNickname(b.nickname);
    const color = b.color === undefined ? player.color : parseColor(b.color);
    const lang = b.lang === undefined ? player.lang : parseLang(b.lang);
    await db.batch([
      bumpWorld(),
      sql(
        `UPDATE players SET nickname = ?, color = ?, lang = ?, version = ${currentVersion} WHERE id = ?`,
        nickname,
        color,
        lang,
        player.id,
      ),
    ]);
    const updated = (await db.first<PlayerRow>('SELECT * FROM players WHERE id = ?', player.id))!;
    return c.json({ me: await meFor(db, updated, tzOf(c), Date.now()) });
  });

  app.post('/api/runs', async (c) => {
    const player = await requirePlayer(c);
    const b = await body(c);
    return c.json(await recordRun(db, player, { ...b, measured_km: b.measured_km }, Date.now()));
  });

  app.post('/api/runs/:id/draw', async (c) => {
    const player = await requirePlayer(c);
    const b = await body(c);
    const outcome = await drawRun(db, player.id, c.req.param('id'), b.stroke, Date.now());
    background(c, deliver(outcome.notes));
    return c.json(outcome.response);
  });

  app.get('/api/events', async (c) => {
    const player = await requirePlayer(c);
    const before = Math.max(0, Math.floor(Number(c.req.query('before')) || 0));
    return c.json(await listEvents(db, player.id, before));
  });

  app.post('/api/events/seen', async (c) => {
    const player = await requirePlayer(c);
    const b = await body(c);
    const lastId = Math.max(0, Math.floor(Number(b.last_id) || 0));
    await markEventsSeen(db, player.id, lastId);
    return c.json({ ok: true });
  });

  app.get('/api/rankings', async (c) => {
    const player = await optionalPlayer(c);
    const scope = c.req.query('scope') === 'class' ? 'class' : 'world';
    const clsRaw = c.req.query('cls');
    const cls = clsRaw === undefined || clsRaw === '' ? null : Math.floor(Number(clsRaw));
    return c.json(await rankings(db, player, scope, Number.isFinite(cls) ? cls : null, Date.now()));
  });

  app.post('/api/push/subscribe', async (c) => {
    const player = await requirePlayer(c);
    const b = await body(c);
    const keys = (b.keys ?? {}) as Record<string, unknown>;
    const endpoint = String(b.endpoint ?? '');
    const p256dh = String(keys.p256dh ?? '');
    const auth = String(keys.auth ?? '');
    if (!endpoint.startsWith('https://') || !p256dh || !auth) throw new HttpError(400, 'bad_subscription');
    if (b64urlDecode(p256dh).length !== 65 || b64urlDecode(auth).length < 16) throw new HttpError(400, 'bad_subscription');
    await db.run(
      `INSERT INTO push_subs (endpoint, player_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET player_id = excluded.player_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      endpoint,
      player.id,
      p256dh,
      auth,
      Date.now(),
    );
    return c.json({ ok: true });
  });

  app.post('/api/push/unsubscribe', async (c) => {
    const player = await requirePlayer(c);
    const b = await body(c);
    await db.run('DELETE FROM push_subs WHERE endpoint = ? AND player_id = ?', String(b.endpoint ?? ''), player.id);
    return c.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Sign-in, used only to carry a game over to another device. Only an opaque
  // hash of the provider's account id is stored; no name or email is requested.

  app.post('/api/auth/ticket', async (c) => {
    const player = await requirePlayer(c);
    if (!cfg.google) throw new HttpError(404, 'login_unavailable');
    return c.json({ ticket: await createTicket('link', player.id) });
  });

  app.post('/api/auth/exchange', async (c) => {
    const b = await body(c);
    const row = await consumeTicket('login', typeof b.code === 'string' ? b.code : undefined);
    if (!row?.player_id) throw new HttpError(400, 'bad_code');
    const player = await db.first<PlayerRow>('SELECT * FROM players WHERE id = ?', row.player_id);
    if (!player) throw new HttpError(404, 'player_not_found');
    const token = await issueToken(player.id);
    return c.json<CreatePlayerResponse>({ token, me: await meFor(db, player, tzOf(c), Date.now()) });
  });

  const redirectUri = (c: Context) => `${cfg.publicUrl ?? new URL(c.req.url).origin}/auth/google/callback`;

  app.get('/auth/google/start', async (c) => {
    if (!cfg.google) return c.redirect('/#login=unavailable');
    const link = await consumeTicket('link', c.req.query('ticket'));
    const state = await createTicket('state', link?.player_id ?? null);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', cfg.google.clientId);
    url.searchParams.set('redirect_uri', redirectUri(c));
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid');
    url.searchParams.set('state', state);
    url.searchParams.set('prompt', 'select_account');
    return c.redirect(url.toString());
  });

  app.get('/auth/google/callback', async (c) => {
    const google = cfg.google;
    if (!google) return c.redirect('/#login=unavailable');
    const state = await consumeTicket('state', c.req.query('state'));
    const code = c.req.query('code');
    if (!state || !code) return c.redirect('/#login=error');

    let sub: string | null = null;
    try {
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: google.clientId,
          client_secret: google.clientSecret,
          redirect_uri: redirectUri(c),
          grant_type: 'authorization_code',
        }),
      });
      const data = (await res.json()) as { id_token?: string };
      // The token came straight from Google over TLS, so its claims can be read without re-verifying the signature.
      const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(data.id_token?.split('.')[1] ?? '')));
      const issuerOk = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
      if (res.ok && issuerOk && claims.aud === google.clientId && typeof claims.sub === 'string') sub = claims.sub;
    } catch (err) {
      console.error('google token exchange failed', err);
    }
    if (!sub) return c.redirect('/#login=error');

    const subHash = await sha256(`google:${sub}`);
    const linked = await db.first<{ id: string }>('SELECT id FROM players WHERE auth_sub_hash = ?', subHash);
    let target = linked?.id ?? null;
    if (!target && state.player_id) {
      await db.run('UPDATE players SET auth_sub_hash = ? WHERE id = ? AND auth_sub_hash IS NULL', subHash, state.player_id);
      target = state.player_id;
    }
    if (!target) return c.redirect('/#login=not_linked');
    const loginCode = await createTicket('login', target, 5 * 60_000);
    return c.redirect(`/#login=${loginCode}`);
  });

  return app;
}
