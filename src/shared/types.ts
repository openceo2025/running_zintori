import type { MultiPolygon, Polyline, Pt } from './geometry.ts';

export const DAILY_LIMIT_KM = 100;
/** Paper area granted per player who ran in the last 30 days. */
export const AREA_PER_ACTIVE_KM2 = 50;
export const MIN_HALF_KM = 10;
export const ACTIVE_WINDOW_MS = 30 * 24 * 3600 * 1000;
export const NICKNAME_MAX = 20;

/** Upper bounds of the average-distance classes, in km. */
export const CLASS_BOUNDS = [3, 5, 10, 21, Infinity] as const;
export const CLASS_COUNT = CLASS_BOUNDS.length;

export function classOf(avgKm: number): number {
  return CLASS_BOUNDS.findIndex((b) => avgKm < b);
}

export function classRange(cls: number): [number, number] {
  return [cls === 0 ? 0 : CLASS_BOUNDS[cls - 1], CLASS_BOUNDS[cls]];
}

export type Lang = 'ja' | 'en';

export interface PublicPlayer {
  id: string;
  nickname: string;
  color: string;
  territory: MultiPolygon;
  lines: Polyline[];
  area_km2: number;
  last_run_at: number | null;
  last_run_km: number | null;
}

export interface PendingRun {
  id: string;
  distance_km: number;
  ended_at: number;
}

export interface Me {
  id: string;
  nickname: string;
  color: string;
  lang: Lang;
  area_km2: number;
  linked: boolean;
  tip: Pt | null;
  pending_run: PendingRun | null;
  today_km: number;
  unread: number;
  world_rank: number | null;
  avg_km: number | null;
}

export interface SyncResponse {
  version: number;
  half_km: number;
  players: PublicPlayer[];
  me: Me | null;
}

export interface ConfigResponse {
  vapid_public_key: string | null;
  login_provider: 'google' | null;
  debug_tools: boolean;
}

export interface CreatePlayerResponse {
  token: string;
  me: Me;
}

export interface RecordRunResponse {
  run: PendingRun;
  capped: boolean;
}

export interface TookEntry {
  player_id: string;
  nickname: string;
  color: string;
  area_km2: number;
}

export interface DrawResponse {
  gained_km2: number;
  area_km2: number;
  took: TookEntry[];
  world_rank: number | null;
}

export type EventType = 'taken' | 'took' | 'tip_taken' | 'wiped';

export interface EventItem {
  id: number;
  type: EventType;
  actor_id: string | null;
  actor_nickname: string | null;
  actor_color: string | null;
  area_km2: number | null;
  run_km: number | null;
  run_at: number | null;
  created_at: number;
}

export interface EventsResponse {
  events: EventItem[];
  last_seen_id: number;
}

export interface RankingEntry {
  rank: number;
  id: string;
  nickname: string;
  color: string;
  area_km2: number;
  avg_km?: number;
}

export interface RankingResponse {
  scope: 'world' | 'class';
  cls: number | null;
  entries: RankingEntry[];
  my_rank: number | null;
  my_cls: number | null;
  my_avg_km: number | null;
}
