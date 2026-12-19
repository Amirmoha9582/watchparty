import {
  MkvStreamParser,
  buildExtractedTracks,
  isPersianTrack,
  type ExtractedSubtitleTrack,
  type MkvTrackMeta,
  type RawMkvCue,
} from './mkvCore';

export { isPersianTrack, type ExtractedSubtitleTrack };

export function extractMkvSubtitlesFromBuffer(bytes: Uint8Array): ExtractedSubtitleTrack[] {
  const parser = new MkvStreamParser();
  parser.feed(bytes);
  return parser.finish();
}

const READ_CHUNK_BYTES = 2 * 1024 * 1024; // 2MB local file chunks

export async function extractMkvSubtitlesFromFile(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<ExtractedSubtitleTrack[]> {
  const parser = new MkvStreamParser();
  let offset = 0;

  while (offset < file.size) {
    const end = Math.min(file.size, offset + READ_CHUNK_BYTES);
    const buffer = await file.slice(offset, end).arrayBuffer();
    parser.feed(new Uint8Array(buffer));
    offset = end;

    if (onProgress && file.size > 0) {
      onProgress(Math.min(100, Math.round((offset / file.size) * 100)));
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  return parser.finish();
}

interface EdgeChunkResponse {
  status: number;
  totalSize: number;
  bytesRead?: number;
  timestampScaleNs: number;
  tracks: MkvTrackMeta[];
  cues: RawMkvCue[];
}

const EDGE_FIRST_CHUNK_BYTES = 4 * 1024 * 1024;
const EDGE_CHUNK_BYTES = 8 * 1024 * 1024;
const EDGE_OVERLAP_BYTES = 256 * 1024;
const EDGE_CONCURRENCY = 6;
const MAX_CHUNK_RETRIES = 3;

async function postEdgeChunkWithRetry(
  body: {
    url: string;
    start: number;
    end: number;
    tracks?: MkvTrackMeta[];
    timestampScaleNs?: number;
  },
  signal?: AbortSignal,
): Promise<EdgeChunkResponse> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= MAX_CHUNK_RETRIES; attempt++) {
    try {
      const res = await fetch('/api/mkv-chunk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      if (!res.ok) {
        throw new Error(`Edge chunk HTTP ${res.status}`);
      }
      return (await res.json()) as EdgeChunkResponse;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err;
      await new Promise<void>((resolve) => setTimeout(resolve, 350 * attempt));
    }
  }
  throw lastErr ?? new Error('Edge chunk failed');
}

/**
 * Primary ultra-fast extractor: Cloudflare Edge parses 8MB chunks on its gigabit network
 * and sends only ~1KB JSON subtitle lines to the user's mobile phone.
 */
async function tryEdgeMkvExtraction(
  url: string,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
  onPartialTracks?: (tracks: ExtractedSubtitleTrack[]) => void,
): Promise<ExtractedSubtitleTrack[] | null> {
  let first: EdgeChunkResponse;
  try {
    const res = await fetch('/api/mkv-chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, start: 0, end: EDGE_FIRST_CHUNK_BYTES - 1 }),
      signal,
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    first = (await res.json()) as EdgeChunkResponse;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }

  const tracks = first.tracks || [];
  const scale = first.timestampScaleNs || 1_000_000;
  const totalSize = first.totalSize || 0;
  const allCues: RawMkvCue[] = [...(first.cues || [])];

  if (tracks.length === 0) {
    return [];
  }

  let completedBytes = first.bytesRead || EDGE_FIRST_CHUNK_BYTES;
  if (onProgress && totalSize > 0) {
    onProgress(Math.min(100, Math.round((completedBytes / totalSize) * 100)));
  }
  if (onPartialTracks && allCues.length > 0) {
    onPartialTracks(buildExtractedTracks(tracks, allCues));
  }

  if (totalSize > 0 && completedBytes < totalSize && first.status === 206) {
    const ranges: { start: number; end: number; size: number }[] = [];
    let cursor = completedBytes;
    while (cursor < totalSize) {
      const end = Math.min(totalSize - 1, cursor + EDGE_CHUNK_BYTES - 1);
      const startWithOverlap = Math.max(0, cursor - EDGE_OVERLAP_BYTES);
      ranges.push({ start: startWithOverlap, end, size: end - cursor + 1 });
      cursor = end + 1;
    }

    let nextIdx = 0;
    let doneBytes = completedBytes;
    let lastEmitAt = 0;

    const workerCount = Math.min(EDGE_CONCURRENCY, ranges.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (true) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        if (nextIdx >= ranges.length) break;
        const item = ranges[nextIdx++];

        const chunk = await postEdgeChunkWithRetry(
          {
            url,
            start: item.start,
            end: item.end,
            tracks,
            timestampScaleNs: scale,
          },
          signal,
        );

        if (chunk.cues && chunk.cues.length > 0) {
          allCues.push(...chunk.cues);
        }

        doneBytes += item.size;
        if (onProgress) {
          onProgress(Math.min(100, Math.round((doneBytes / totalSize) * 100)));
        }

        const now = Date.now();
        if (onPartialTracks && allCues.length > 0 && now - lastEmitAt > 600) {
          lastEmitAt = now;
          onPartialTracks(buildExtractedTracks(tracks, allCues));
        }
      }
    });

    await Promise.all(workers);
  }

  return buildExtractedTracks(tracks, allCues);
}

const REMOTE_RANGE_CHUNK_BYTES = 8 * 1024 * 1024;
const REMOTE_CONCURRENCY = 4;

function parseTotalSizeFromContentRange(header: string | null): number {
  if (!header) return 0;
  const match = header.match(/\/(\d+)\s*$/);
  return match ? Number(match[1]) : 0;
}

async function fetchWithProxyFallback(
  url: string,
  useProxy: boolean,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ response: Response; usedProxy: boolean }> {
  if (!useProxy) {
    try {
      const direct = await fetch(url, { headers, signal });
      if (direct.ok) {
        return { response: direct, usedProxy: false };
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }

  const proxyUrl = `/api/proxy?url=${encodeURIComponent(url)}`;
  const proxied = await fetch(proxyUrl, { headers, signal });
  if (!proxied.ok) {
    throw new Error(`HTTP ${proxied.status}`);
  }
  return { response: proxied, usedProxy: true };
}

async function fetchRangeChunkWithRetry(
  url: string,
  useProxy: boolean,
  start: number,
  end: number,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; eof: boolean }> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= MAX_CHUNK_RETRIES; attempt++) {
    try {
      const { response } = await fetchWithProxyFallback(
        url,
        useProxy,
        { Range: `bytes=${start}-${end}` },
        signal,
      );
      if (response.status === 416) {
        return { bytes: new Uint8Array(0), eof: true };
      }
      if (response.status !== 206 && response.status !== 200) {
        throw new Error(`Unexpected status ${response.status}`);
      }
      return { bytes: new Uint8Array(await response.arrayBuffer()), eof: false };
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err;
      await new Promise<void>((resolve) => setTimeout(resolve, 350 * attempt));
    }
  }
  throw lastErr ?? new Error('Chunk download failed');
}

export async function extractMkvSubtitlesFromUrl(
  url: string,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
  onPartialTracks?: (tracks: ExtractedSubtitleTrack[]) => void,
): Promise<ExtractedSubtitleTrack[]> {
  // Fast path: extract directly on Cloudflare Edge (sends ~1KB JSON per 8MB chunk instead of video bytes)
  const edgeResult = await tryEdgeMkvExtraction(url, onProgress, signal, onPartialTracks);
  if (edgeResult !== null) {
    return edgeResult;
  }

  // Fallback path: browser-side parallel Range download via direct fetch or /api/proxy
  const parser = new MkvStreamParser();
  let useProxy = false;

  const firstEnd = REMOTE_RANGE_CHUNK_BYTES - 1;
  const firstAttempt = await fetchWithProxyFallback(
    url,
    useProxy,
    { Range: `bytes=0-${firstEnd}` },
    signal,
  );
  useProxy = firstAttempt.usedProxy;
  const firstRes = firstAttempt.response;

  if (firstRes.status === 206) {
    const totalSize = parseTotalSizeFromContentRange(firstRes.headers.get('content-range'));
    const firstBuf = new Uint8Array(await firstRes.arrayBuffer());
    parser.feed(firstBuf);
    let fedBytes = firstBuf.byteLength;

    if (onProgress && totalSize > 0) {
      onProgress(Math.min(100, Math.round((fedBytes / totalSize) * 100)));
    }
    if (onPartialTracks) {
      const partial = parser.snapshot();
      if (partial.length > 0) onPartialTracks(partial);
    }

    if (totalSize > 0 && fedBytes < totalSize) {
      const ranges: { index: number; start: number; end: number }[] = [];
      let cursor = fedBytes;
      let idx = 0;
      while (cursor < totalSize) {
        const end = Math.min(totalSize - 1, cursor + REMOTE_RANGE_CHUNK_BYTES - 1);
        ranges.push({ index: idx++, start: cursor, end });
        cursor = end + 1;
      }

      const completed = new Map<number, Uint8Array>();
      let nextToSchedule = 0;
      let nextToFeed = 0;
      let failedError: unknown = null;

      const drainCompleted = () => {
        let fedAny = false;
        while (completed.has(nextToFeed)) {
          const data = completed.get(nextToFeed)!;
          completed.delete(nextToFeed);
          nextToFeed++;
          if (data.byteLength > 0) {
            parser.feed(data);
            fedBytes += data.byteLength;
            fedAny = true;
          }
        }
        if (fedAny) {
          if (onProgress) {
            onProgress(Math.min(100, Math.round((fedBytes / totalSize) * 100)));
          }
          if (onPartialTracks) {
            const partial = parser.snapshot();
            if (partial.length > 0) onPartialTracks(partial);
          }
        }
      };

      const workerCount = Math.min(REMOTE_CONCURRENCY, ranges.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (!failedError) {
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          while (!failedError && nextToSchedule - nextToFeed >= REMOTE_CONCURRENCY + 2) {
            await new Promise<void>((resolve) => setTimeout(resolve, 60));
            if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          }
          if (failedError || nextToSchedule >= ranges.length) break;

          const item = ranges[nextToSchedule++];
          try {
            const result = await fetchRangeChunkWithRetry(
              url,
              useProxy,
              item.start,
              item.end,
              signal,
            );
            completed.set(item.index, result.eof ? new Uint8Array(0) : result.bytes);
            drainCompleted();
          } catch (err) {
            failedError = err;
            break;
          }
        }
      });

      await Promise.all(workers);
      if (failedError) throw failedError;
      drainCompleted();
    }

    return parser.finish();
  }

  if (!firstRes.body) {
    throw new Error('Failed to fetch remote MKV stream');
  }
  const contentLength = Number(firstRes.headers.get('content-length') || '0');
  const reader = firstRes.body.getReader();
  let received = 0;
  let lastEmitAt = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      parser.feed(value);
      received += value.byteLength;
      if (onProgress && contentLength > 0) {
        onProgress(Math.min(100, Math.round((received / contentLength) * 100)));
      }
      const now = Date.now();
      if (onPartialTracks && now - lastEmitAt > 2000) {
        lastEmitAt = now;
        const partial = parser.snapshot();
        if (partial.length > 0) onPartialTracks(partial);
      }
    }
  }

  return parser.finish();
}
