export type LiveState = 'live' | 'offline' | 'unknown';
export type PlatformId = 'twitch' | 'tiktok';

export interface Platform {
  id: PlatformId;
  channel: string;
  enabled: boolean;
}

export interface LiveResult {
  state: LiveState;
  /** Plataforma donde se detectó el directo (solo cuando state === 'live'). */
  platform: PlatformId | null;
}

const TIMEOUT_MS = 7000;

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Client-ID público que usa la propia web de Twitch. No es una API key de
 * usuario: no requiere registro ni token y el endpoint permite CORS.
 */
const TWITCH_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';

interface TwitchStatusResponse {
  data?: {
    user?: { stream?: { id?: string } | null } | null;
  };
  errors?: { message?: string }[];
}

/**
 * Twitch mediante su GraphQL público. `stream` es `null` cuando está offline
 * y trae un `id` cuando está en directo. Es fiable incluso si el canal tiene
 * un título guardado, cosa que el endpoint de estado de decapi confundía.
 */
export async function checkTwitch(channel: string): Promise<LiveState> {
  if (!channel) return 'unknown';
  try {
    const res = await fetchWithTimeout('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers: {
        'Client-ID': TWITCH_CLIENT_ID,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: 'query($login:String!){user(login:$login){stream{id}}}',
        variables: { login: channel.toLowerCase() },
      }),
    });
    if (!res.ok) return checkTwitchFallback(channel);

    const data = (await res.json()) as TwitchStatusResponse;
    if (data.errors?.length || !data.data) return 'unknown';

    const user = data.data.user;
    if (!user) return 'unknown';
    return user.stream?.id ? 'live' : 'offline';
  } catch {
    return checkTwitchFallback(channel);
  }
}

/** Respaldo con decapi.me (sin API key) por si el GraphQL falla. */
async function checkTwitchFallback(channel: string): Promise<LiveState> {
  try {
    const res = await fetchWithTimeout(
      `https://decapi.me/twitch/uptime/${encodeURIComponent(channel)}`
    );
    if (!res.ok) return 'unknown';
    const text = (await res.text()).trim().toLowerCase();
    if (!text || text.includes('not found') || text.includes('error')) return 'unknown';
    return text.includes('offline') ? 'offline' : 'live';
  } catch {
    return 'unknown';
  }
}

/**
 * TikTok mediante la Pages Function /api/live/tiktok, que a su vez consulta
 * tiktok.com/api-live/user/room (endpoint público sin API key, sin CORS).
 */
export async function checkTikTok(username: string): Promise<LiveState> {
  if (!username) return 'unknown';
  try {
    const res = await fetchWithTimeout(
      `/api/live/tiktok?user=${encodeURIComponent(username)}`
    );
    if (!res.ok) return 'unknown';
    const data = (await res.json()) as { live?: boolean | null };
    if (data.live === true) return 'live';
    if (data.live === false) return 'offline';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Consulta todas las plataformas en paralelo. Si cualquiera está en vivo, gana esa. */
export async function checkLiveStatus(platforms: Platform[]): Promise<LiveResult> {
  const enabled = platforms.filter((p) => p.enabled && p.channel);
  if (!enabled.length) return { state: 'unknown', platform: null };

  const results = await Promise.all(
    enabled.map(async (platform) => {
      const state =
        platform.id === 'twitch'
          ? await checkTwitch(platform.channel)
          : await checkTikTok(platform.channel);
      return { state, platform: platform.id };
    })
  );

  const live = results.find((r) => r.state === 'live');
  if (live) return { state: 'live', platform: live.platform };

  const offline = results.find((r) => r.state === 'offline');
  if (offline) return { state: 'offline', platform: null };

  return { state: 'unknown', platform: null };
}
