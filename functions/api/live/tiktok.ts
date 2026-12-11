/**
 * GET /api/live/tiktok?user=<username>
 *
 * Consulta el endpoint público que usa el propio cliente web de TikTok
 * (tiktok.com/api-live/user/room). No requiere API key ni login, pero no
 * envía cabeceras CORS, por eso la petición debe salir del servidor.
 *
 * Respuesta: { live: true | false | null, ... }
 *   - true  -> la sala existe y está en directo
 *   - false -> el usuario existe pero está offline
 *   - null  -> no se pudo determinar (usuario inexistente, rate limit, fallo)
 */

interface Env {
  // Sin variables de entorno: el endpoint es público.
}

const CACHE_SECONDS = 45;
const USERNAME = /^[\w.]{1,64}$/;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${CACHE_SECONDS}`,
      'access-control-allow-origin': '*',
    },
  });
}

interface TikTokRoom {
  statusCode?: number;
  message?: string;
  data?: {
    user?: {
      uniqueId?: string;
      roomId?: string;
      status?: number;
    };
    liveRoom?: {
      status?: number;
      roomId?: string;
    };
  };
}

export const onRequestGet: PagesFunction<Env> = async ({ request }) => {
  const url = new URL(request.url);
  const user = (url.searchParams.get('user') ?? '').replace(/^@/, '').trim();

  if (!USERNAME.test(user)) {
    return json({ live: null, error: 'invalid_user' }, 400);
  }

  try {
    const upstream = new URL('https://www.tiktok.com/api-live/user/room/');
    upstream.searchParams.set('aid', '1988');
    upstream.searchParams.set('app_name', 'tiktok_web');
    upstream.searchParams.set('device_platform', 'web_pc');
    upstream.searchParams.set('sourceType', '54');
    upstream.searchParams.set('uniqueId', user);

    const response = await fetch(upstream, {
      headers: {
        accept: 'application/json, text/plain, */*',
        'accept-language': 'en-US,en;q=0.9',
        referer: `https://www.tiktok.com/@${user}/live`,
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
    });

    if (!response.ok) {
      return json({ live: null, error: `upstream_http_${response.status}` }, 502);
    }

    const body = (await response.json()) as TikTokRoom;

    // 19881007 = el usuario no existe en TikTok.
    if (body?.statusCode === 19881007) {
      return json({ live: null, error: 'user_not_found' }, 404);
    }
    if (body?.statusCode) {
      return json({ live: null, error: `tiktok_${body.statusCode}` }, 502);
    }

    const userInfo = body?.data?.user;
    if (!userInfo) {
      return json({ live: null, error: 'no_user_data' }, 502);
    }

    // En la API web de TikTok: liveRoom.status 2 = en vivo, 4 = terminado.
    // `roomId` por sí solo NO sirve: sigue presente cuando el directo ya acabó.
    const live = body?.data?.liveRoom?.status === 2 && Boolean(userInfo.roomId);

    return json({ live, username: user });
  } catch {
    return json({ live: null, error: 'upstream_error' }, 502);
  }
};
