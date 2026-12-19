import {
  MkvStreamParser,
  findFirstClusterOffset,
  type MkvTrackMeta,
} from '../src/lib/mkvCore';

interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, Content-Type',
  'Access-Control-Expose-Headers':
    'Content-Length, Content-Range, Accept-Ranges, Content-Type, Content-Disposition',
};

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '0.0.0.0' || lower === '::1') return true;
  if (lower.endsWith('.local') || lower.endsWith('.internal')) return true;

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

function validateTargetUrl(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return null;
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return null;
  if (isBlockedHostname(target.hostname)) return null;
  return target;
}

function parseTotalSizeFromContentRange(header: string | null): number {
  if (!header) return 0;
  const match = header.match(/\/(\d+)\s*$/);
  return match ? Number(match[1]) : 0;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function handleProxy(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(request.url);
  const target = validateTargetUrl(reqUrl.searchParams.get('url'));
  if (!target) {
    return new Response('Invalid or disallowed target URL', { status: 400, headers: CORS_HEADERS });
  }

  const upstreamHeaders = new Headers();
  const range = request.headers.get('Range');
  if (range) upstreamHeaders.set('Range', range);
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

interface MkvChunkRequestBody {
  url?: string;
  start?: number;
  end?: number;
  tracks?: MkvTrackMeta[];
  timestampScaleNs?: number;
}

/**
 * Edge MKV subtitle chunk extractor.
 * Downloads ONE chunk on Cloudflare's gigabit edge, extracts ONLY subtitle text cues (~1KB JSON),
 * and discards the ~8MB video/audio frames so the mobile browser never re-downloads the movie.
 */
async function handleMkvChunk(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let body: MkvChunkRequestBody;
  try {
    body = (await request.json()) as MkvChunkRequestBody;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const target = validateTargetUrl(body.url);
  if (!target) {
    return jsonResponse({ error: 'Invalid or disallowed target URL' }, 400);
  }

  const start = Math.max(0, Math.floor(Number(body.start) || 0));
  const maxChunkSpan = 10 * 1024 * 1024; // Cap per edge request at 10MB
  const rawEnd = Math.floor(Number(body.end) || start + 4 * 1024 * 1024 - 1);
  const end = Math.min(start + maxChunkSpan - 1, Math.max(start, rawEnd));

  try {
    const upstream = await fetch(target.toString(), {
      method: 'GET',
      headers: {
        Range: `bytes=${start}-${end}`,
        'User-Agent': 'CinemaSync-EdgeSub/1.0',
      },
      redirect: 'follow',
    });

    if (upstream.status === 416) {
      return jsonResponse({
        status: 416,
        totalSize: start,
        timestampScaleNs: body.timestampScaleNs || 1_000_000,
        tracks: body.tracks || [],
        cues: [],
      });
    }

    if (upstream.status !== 206 && upstream.status !== 200) {
      return jsonResponse({ error: `Upstream returned ${upstream.status}` }, 502);
    }

    const totalSize =
      parseTotalSizeFromContentRange(upstream.headers.get('content-range')) ||
      Number(upstream.headers.get('content-length') || '0');

    const rawBytes = new Uint8Array(await upstream.arrayBuffer());
    const parser = new MkvStreamParser();

    if (start > 0 && Array.isArray(body.tracks) && body.tracks.length > 0) {
      parser.seedTracks(body.tracks, body.timestampScaleNs || 1_000_000);
      const clusterOffset = findFirstClusterOffset(rawBytes);
      if (clusterOffset !== -1) {
        parser.feed(rawBytes.subarray(clusterOffset));
      }
    } else {
      parser.feed(rawBytes);
    }

    parser.finish();

    return jsonResponse({
      status: upstream.status,
      totalSize,
      bytesRead: rawBytes.byteLength,
      timestampScaleNs: parser.getTimestampScaleNs(),
      tracks: parser.getTracks(),
      cues: parser.getRawCues(),
    });
  } catch {
    return jsonResponse({ error: 'Upstream edge fetch failed' }, 502);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/proxy') {
      return handleProxy(request);
    }
    if (url.pathname === '/api/mkv-chunk') {
      return handleMkvChunk(request);
    }
    return env.ASSETS.fetch(request);
  },
};
