import type { ConfigResponse, Me } from '../shared/types.ts';
import { api, getToken, setToken } from './api.ts';
import { RunTracker } from './run-tracker.ts';
import type { WorldView } from './world-view.ts';

export const S = {
  config: null as ConfigResponse | null,
  me: null as Me | null,
  version: 0,
  halfKm: 10,
  view: null as unknown as WorldView,
  tracker: new RunTracker(),
  drawing: false,
};

const listeners = new Set<() => void>();

export function onChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit(): void {
  for (const fn of listeners) fn();
}

export function setMe(me: Me | null): void {
  S.me = me;
  S.view.meId = me?.id ?? null;
  S.view.invalidate();
  emit();
}

let inFlight: Promise<void> | null = null;

/** Pulls every change since the last sync (or everything with `full`). */
export function sync(full = false): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await api.sync(full ? 0 : S.version);
      S.version = res.version;
      S.halfKm = res.half_km;
      S.view.setHalfKm(res.half_km);
      S.view.setPlayers(res.players);
      // A token the server no longer knows means this device has no game.
      if (getToken() && !res.me) setToken(null);
      setMe(res.me);
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
