// Measures the distance moved between Start and Stop with the phone's GPS.
// Progress is saved on every accepted fix so a crash or reload loses nothing.

const STORE_KEY = 'hashirigaki.run';
/** Fixes less precise than this (metres) are ignored rather than counted. */
const MAX_ACCURACY_M = 35;

interface Fix {
  lat: number;
  lon: number;
}

export interface RunState {
  startedAt: number;
  /** Set when the runner pressed Stop but the run was not yet accepted by the server. */
  endedAt: number | null;
  meters: number;
  last: Fix | null;
}

export type GpsStatus = 'idle' | 'waiting' | 'ok' | 'weak' | 'denied' | 'unsupported';

function haversine(a: Fix, b: Fix): number {
  const R = 6_371_000;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export class RunTracker {
  state: RunState | null = null;
  status: GpsStatus = 'idle';
  accuracy: number | null = null;
  wakeLocked: boolean | null = null;
  onChange: () => void = () => {};

  private watchId: number | null = null;
  private wakeLock: WakeLockSentinel | null = null;

  constructor() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) this.state = JSON.parse(raw) as RunState;
    } catch {
      this.state = null;
    }
    document.addEventListener('visibilitychange', () => {
      // The browser drops the wake lock whenever the page is hidden.
      if (document.visibilityState === 'visible' && this.running) void this.lockScreen();
    });
  }

  get running(): boolean {
    return !!this.state && this.state.endedAt === null;
  }

  get km(): number {
    return (this.state?.meters ?? 0) / 1000;
  }

  start(): void {
    this.state = { startedAt: Date.now(), endedAt: null, meters: 0, last: null };
    this.save();
    this.watch();
    void this.lockScreen();
    this.onChange();
  }

  /** Continues a run that was in progress when the page was closed. */
  resume(): void {
    if (!this.running) return;
    this.state!.last = null; // do not bridge the gap with a straight line
    this.save();
    this.watch();
    void this.lockScreen();
  }

  stop(): void {
    if (!this.state) return;
    this.state.endedAt = Date.now();
    this.save();
    this.unwatch();
    void this.unlockScreen();
    this.onChange();
  }

  /** Undoes stop() when the runner changes their mind. */
  unstop(): void {
    if (!this.state) return;
    this.state.endedAt = null;
    this.state.last = null;
    this.save();
    this.watch();
    void this.lockScreen();
    this.onChange();
  }

  clear(): void {
    this.unwatch();
    void this.unlockScreen();
    this.state = null;
    this.status = 'idle';
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {
      // storage unavailable
    }
    this.onChange();
  }

  addDebugMeters(m: number): void {
    if (!this.state) return;
    this.state.meters += m;
    this.save();
    this.onChange();
  }

  private save(): void {
    try {
      if (this.state) localStorage.setItem(STORE_KEY, JSON.stringify(this.state));
    } catch {
      // storage unavailable; the run lives in memory only
    }
  }

  private watch(): void {
    if (this.watchId !== null) return;
    if (!('geolocation' in navigator)) {
      this.status = 'unsupported';
      this.onChange();
      return;
    }
    this.status = 'waiting';
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => this.onFix(pos),
      (err) => {
        this.status = err.code === err.PERMISSION_DENIED ? 'denied' : 'waiting';
        this.onChange();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );
  }

  private unwatch(): void {
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
  }

  private onFix(pos: GeolocationPosition): void {
    const st = this.state;
    if (!st || st.endedAt !== null) return;
    this.accuracy = pos.coords.accuracy;
    if (pos.coords.accuracy > MAX_ACCURACY_M) {
      this.status = 'weak';
      this.onChange();
      return;
    }
    this.status = 'ok';
    const fix: Fix = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    if (!st.last) {
      st.last = fix;
    } else {
      // Standing still, GPS wanders by a few metres. Only count movement that
      // clearly exceeds the fix's own uncertainty.
      const d = haversine(st.last, fix);
      const threshold = Math.min(15, Math.max(4, pos.coords.accuracy * 0.5));
      if (d >= threshold) {
        st.meters += d;
        st.last = fix;
      }
    }
    this.save();
    this.onChange();
  }

  private async lockScreen(): Promise<void> {
    if (!('wakeLock' in navigator)) {
      this.wakeLocked = false;
      this.onChange();
      return;
    }
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
      this.wakeLocked = true;
    } catch {
      this.wakeLocked = false;
    }
    this.onChange();
  }

  private async unlockScreen(): Promise<void> {
    try {
      await this.wakeLock?.release();
    } catch {
      // already released
    }
    this.wakeLock = null;
  }
}
