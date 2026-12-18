interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, Content-Type',
  'Access-Control-Expose-Headers':
    'Content-Length, Content-Range, Accept-Ranges, Content-Type, Content-Disposition',
};

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '0.0.0.0' || lower === '::1') return true;
  if (lower.endsWith('.local') || lower.endsWith('.internal')) return true;

  // Block private IPv4 ranges
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

async function handleProxy(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(request.url);
  const targetRaw = reqUrl.searchParams.get('url');
  if (!targetRaw) {
    return new Response('Missing url parameter', { status: 400, headers: CORS_HEADERS });
  }

  let target: URL;
  try {
    target = new URL(targetRaw);
  } catch {
    return new Response('Invalid target URL', { status: 400, headers: CORS_HEADERS });
  }

  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return new Response('Unsupported protocol', { status: 400, headers: CORS_HEADERS });
  }

  if (isBlockedHostname(target.hostname)) {
    return new Response('Target host is not allowed', { status: 403, headers: CORS_HEADERS });
  }

  const upstreamHeaders = new Headers();
  const range = request.headers.get('Range');
  if (range) {
    upstreamHeaders.set('Range', range);
  }
  upstreamHeaders.set('User-Agent', 'CinemaSync-Proxy/1.0');

  try {
    const upstream = await fetch(target.toString(), {
      method: request.method,
      headers: upstreamHeaders,
      redirect: 'follow',
    });

    const responseHeaders = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(CORS_HEADERS)) {
      responseHeaders.set(k, v);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch {
    return new Response('Upstream fetch failed', { status: 502, headers: CORS_HEADERS });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/proxy') {
      return handleProxy(request);
    }
    return env.ASSETS.fetch(request);
  },
};
