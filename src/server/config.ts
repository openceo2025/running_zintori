import type { VapidKeys } from './push.ts';

export interface AppConfig {
  vapid: VapidKeys | null;
  google: { clientId: string; clientSecret: string } | null;
  /** Public origin, e.g. https://hashirigaki.example.com. Used for OAuth redirects. */
  publicUrl: string | null;
  /** Shows a "+1 km" button on the run screen for local testing. */
  debugTools: boolean;
}

export function configFromEnv(env: Record<string, unknown>): AppConfig {
  const str = (k: string) => {
    const v = env[k];
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  };
  const vapidPublic = str('VAPID_PUBLIC_KEY');
  const vapidPrivate = str('VAPID_PRIVATE_KEY');
  const googleId = str('GOOGLE_CLIENT_ID');
  const googleSecret = str('GOOGLE_CLIENT_SECRET');
  return {
    vapid:
      vapidPublic && vapidPrivate
        ? { publicKey: vapidPublic, privateKey: vapidPrivate, subject: str('VAPID_SUBJECT') ?? 'mailto:admin@example.com' }
        : null,
    google: googleId && googleSecret ? { clientId: googleId, clientSecret: googleSecret } : null,
    publicUrl: str('PUBLIC_URL')?.replace(/\/+$/, '') ?? null,
    debugTools: str('DEBUG_TOOLS') === '1',
  };
}
