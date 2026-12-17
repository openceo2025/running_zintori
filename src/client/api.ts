import type { Polyline } from '../shared/geometry.ts';
import type {
  ConfigResponse,
  CreatePlayerResponse,
  DrawResponse,
  EventsResponse,
  Lang,
  Me,
  RankingResponse,
  RecordRunResponse,
  SyncResponse,
} from '../shared/types.ts';

const TOKEN_KEY = 'hashirigaki.token';

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage unavailable; the session lasts until reload
  }
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const tz = () => new Date().getTimezoneOffset();

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'error');
  return data as T;
}

export const api = {
  config: () => request<ConfigResponse>('GET', '/api/config'),
  createPlayer: (nickname: string, color: string, lang: Lang) =>
    request<CreatePlayerResponse>('POST', `/api/players?tz=${tz()}`, { nickname, color, lang }),
  sync: (since: number) => request<SyncResponse>('GET', `/api/sync?since=${since}&tz=${tz()}`),
  updateMe: (patch: Partial<Pick<Me, 'nickname' | 'color' | 'lang'>>) => request<{ me: Me }>('PATCH', `/api/me?tz=${tz()}`, patch),
  recordRun: (measuredKm: number, startedAt: number, endedAt: number) =>
    request<RecordRunResponse>('POST', '/api/runs', {
      measured_km: measuredKm,
      started_at: startedAt,
      ended_at: endedAt,
      tz_offset_min: tz(),
    }),
  draw: (runId: string, stroke: Polyline) => request<DrawResponse>('POST', `/api/runs/${encodeURIComponent(runId)}/draw`, { stroke }),
  events: (before = 0) => request<EventsResponse>('GET', `/api/events?before=${before}`),
  markSeen: (lastId: number) => request<{ ok: true }>('POST', '/api/events/seen', { last_id: lastId }),
  rankings: (scope: 'world' | 'class', cls?: number) =>
    request<RankingResponse>('GET', `/api/rankings?scope=${scope}${cls === undefined ? '' : `&cls=${cls}`}`),
  subscribe: (sub: PushSubscriptionJSON) => request<{ ok: true }>('POST', '/api/push/subscribe', sub),
  unsubscribe: (endpoint: string) => request<{ ok: true }>('POST', '/api/push/unsubscribe', { endpoint }),
  loginTicket: () => request<{ ticket: string }>('POST', '/api/auth/ticket'),
  exchange: (code: string) => request<CreatePlayerResponse>('POST', `/api/auth/exchange?tz=${tz()}`, { code }),
};
