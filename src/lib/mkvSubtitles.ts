import type { SubtitleCue } from '../types/room';

export interface ExtractedSubtitleTrack {
  trackNumber: number;
  language: string;
  name: string;
  codecId: string;
  cues: SubtitleCue[];
  rawSrt: string;
}

interface MkvTrackMeta {
  trackNumber: number;
  trackType: number;
  codecId: string;
  language: string;
  name: string;
}

const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_TIMESTAMP_SCALE = 0x2ad7b1;
const ID_TRACKS = 0x1654ae6b;
const ID_TRACK_ENTRY = 0xae;
const ID_TRACK_NUMBER = 0xd7;
const ID_TRACK_TYPE = 0x83;
const ID_CODEC_ID = 0x86;
const ID_TRACK_NAME = 0x536e;
const ID_LANGUAGE = 0x22b59c;
const ID_LANGUAGE_BCP47 = 0x22b59d;
const ID_CLUSTER = 0x1f43b675;
const ID_CLUSTER_TIMESTAMP = 0xe7;
const ID_SIMPLE_BLOCK = 0xa3;
const ID_BLOCK_GROUP = 0xa0;
const ID_BLOCK = 0xa1;
const ID_BLOCK_DURATION = 0x9b;

const TRACK_TYPE_SUBTITLE = 0x11;

const CONTAINER_IDS = new Set([
  ID_SEGMENT,
  ID_INFO,
  ID_TRACKS,
  ID_TRACK_ENTRY,
  ID_CLUSTER,
  ID_BLOCK_GROUP,
]);

const SUPPORTED_CODECS = new Set([
  'S_TEXT/UTF8',
  'S_TEXT/ASCII',
  'S_TEXT/ASS',
  'S_TEXT/SSA',
  'S_TEXT/WEBVTT',
]);

function readVintId(buf: Uint8Array, offset: number): { value: number; length: number } | null {
  if (offset >= buf.length) return null;
  const first = buf[offset];
  if (first === 0) return null;

  let length = 1;
  let mask = 0x80;
  while ((first & mask) === 0) {
    mask >>= 1;
    length++;
    if (length > 4) return null; // Element IDs are at most 4 bytes in Matroska
  }

  if (offset + length > buf.length) return null;

  let value = 0;
  for (let i = 0; i < length; i++) {
    value = value * 256 + buf[offset + i];
  }
  return { value, length };
}

function readVintSize(
  buf: Uint8Array,
  offset: number,
): { value: number; length: number; unknown: boolean } | null {
  if (offset >= buf.length) return null;
  const first = buf[offset];
  if (first === 0) return null;

  let length = 1;
  let mask = 0x80;
  while ((first & mask) === 0) {
    mask >>= 1;
    length++;
    if (length > 8) return null;
  }

  if (offset + length > buf.length) return null;

  const firstPayload = first & (mask - 1);
  let value = firstPayload;
  let allOnes = firstPayload === mask - 1;

  for (let i = 1; i < length; i++) {
    const b = buf[offset + i];
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }

  return { value, length, unknown: allOnes };
}

function readUIntBE(buf: Uint8Array, offset: number, length: number): number {
  let val = 0;
  for (let i = 0; i < length; i++) {
    val = val * 256 + buf[offset + i];
  }
  return val;
}

function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('windows-1256').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

function cleanAssLine(raw: string): string {
  // Matroska S_TEXT/ASS block format: ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text
  let text = raw;
  let commas = 0;
  let splitIdx = -1;
  for (let i = 0; i < raw.length; i++) {
    if (raw.charCodeAt(i) === 44) {
      commas++;
      if (commas === 8) {
        splitIdx = i + 1;
        break;
      }
    }
  }
  if (splitIdx !== -1) {
    text = raw.slice(splitIdx);
  }

  return text
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\h/g, ' ')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\r/g, '')
    .trim();
}

function cleanSrtLine(raw: string): string {
  return raw
    .replace(/\{\\[^}]+\}/g, '')
    .replace(/<\/?(font|i|b|u)[^>]*>/gi, '')
    .replace(/\r/g, '')
    .trim();
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const secs = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const mins = totalMin % 60;
  const hrs = Math.floor(totalMin / 60);

  const p2 = (n: number) => String(n).padStart(2, '0');
  const p3 = (n: number) => String(n).padStart(3, '0');
  return `${p2(hrs)}:${p2(mins)}:${p2(secs)},${p3(ms)}`;
}

function cuesToSrt(cues: SubtitleCue[]): string {
  return cues
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSrtTimestamp(cue.start)} --> ${formatSrtTimestamp(cue.end)}\n${cue.text}`,
    )
    .join('\n\n');
}

interface RawCue {
  trackNumber: number;
  startSec: number;
  durationSec: number | null;
  text: string;
}

/**
 * Stateful streaming Matroska (MKV) subtitle extractor.
 * Parses Segment/Info/Tracks/Cluster elements chunk-by-chunk while skipping heavy video/audio blocks.
 */
class MkvStreamParser {
  private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  private streamPos = 0;
  private skipRemaining = 0;

  // Container stack holds absolute end positions (Infinity when unknown size)
  private stack: { id: number; end: number }[] = [];

  private timestampScaleNs = 1_000_000;
  private tracks = new Map<number, MkvTrackMeta>();
  private currentTrack: MkvTrackMeta | null = null;
  private clusterTimestampTicks = 0;

  private pendingBlockGroup: {
    trackNumber: number;
    startSec: number;
    text: string;
  } | null = null;
  private pendingBlockGroupDurationTicks: number | null = null;

  private rawCues: RawCue[] = [];

  feed(chunk: Uint8Array): void {
    if (chunk.length === 0) return;

    let slice = chunk;
    if (this.skipRemaining > 0) {
      if (chunk.length <= this.skipRemaining) {
        this.skipRemaining -= chunk.length;
        this.streamPos += chunk.length;
        return;
      }
      slice = chunk.subarray(this.skipRemaining);
      this.streamPos += this.skipRemaining;
      this.skipRemaining = 0;
    }

    if (this.buffer.length === 0) {
      this.buffer = slice;
    } else {
      const merged = new Uint8Array(this.buffer.length + slice.length);
      merged.set(this.buffer, 0);
      merged.set(slice, this.buffer.length);
      this.buffer = merged;
    }

    this.processBuffer();
  }

  private closeContainersAt(absPos: number): void {
    while (this.stack.length > 0 && absPos >= this.stack[this.stack.length - 1].end) {
      const closed = this.stack.pop()!;
      this.onContainerEnd(closed.id);
    }
  }

  private onContainerEnd(id: number): void {
    if (id === ID_TRACK_ENTRY && this.currentTrack) {
      if (this.currentTrack.trackNumber > 0) {
        this.tracks.set(this.currentTrack.trackNumber, this.currentTrack);
      }
      this.currentTrack = null;
    } else if (id === ID_BLOCK_GROUP && this.pendingBlockGroup) {
      const bg = this.pendingBlockGroup;
      const durationSec =
        this.pendingBlockGroupDurationTicks !== null
          ? (this.pendingBlockGroupDurationTicks * this.timestampScaleNs) / 1_000_000_000
          : null;
      this.rawCues.push({
        trackNumber: bg.trackNumber,
        startSec: bg.startSec,
        durationSec,
        text: bg.text,
      });
      this.pendingBlockGroup = null;
      this.pendingBlockGroupDurationTicks = null;
    }
  }

  private processBuffer(): void {
    let cursor = 0;

    while (cursor < this.buffer.length) {
      this.closeContainersAt(this.streamPos + cursor);

      const idInfo = readVintId(this.buffer, cursor);
      if (!idInfo) {
        // Wait for more bytes if at edge (max ID len 4)
        if (this.buffer.length - cursor < 4) break;
        cursor++;
        continue;
      }

      const sizeOffset = cursor + idInfo.length;
      const sizeInfo = readVintSize(this.buffer, sizeOffset);
      if (!sizeInfo) break;

      const headerLen = idInfo.length + sizeInfo.length;
      const elementStart = this.streamPos + cursor;

      // Close unknown-size Cluster when another top-level Segment child arrives
      if (
        this.stack.length > 0 &&
        this.stack[this.stack.length - 1].id === ID_CLUSTER &&
        this.stack[this.stack.length - 1].end === Infinity &&
        (idInfo.value === ID_CLUSTER ||
          idInfo.value === ID_TRACKS ||
          idInfo.value === ID_INFO ||
          idInfo.value === 0x1c53bb6b ||
          idInfo.value === 0x1254c367 ||
          idInfo.value === 0x1043a770)
      ) {
        this.onContainerEnd(this.stack.pop()!.id);
      }

      // Close unknown-size BlockGroup if a non-BlockGroup child arrives
      if (
        this.stack.length > 0 &&
        this.stack[this.stack.length - 1].id === ID_BLOCK_GROUP &&
        idInfo.value !== ID_BLOCK &&
        idInfo.value !== ID_BLOCK_DURATION &&
        this.stack[this.stack.length - 1].end === Infinity
      ) {
        this.onContainerEnd(this.stack.pop()!.id);
      }

      if (CONTAINER_IDS.has(idInfo.value)) {
        const end = sizeInfo.unknown ? Infinity : elementStart + headerLen + sizeInfo.value;
        this.stack.push({ id: idInfo.value, end });

        if (idInfo.value === ID_TRACK_ENTRY) {
          this.currentTrack = {
            trackNumber: 0,
            trackType: 0,
            codecId: '',
            language: '',
            name: '',
          };
        } else if (idInfo.value === ID_BLOCK_GROUP) {
          this.pendingBlockGroup = null;
          this.pendingBlockGroupDurationTicks = null;
        }

        cursor += headerLen;
        continue;
      }

      // Leaf element: check if we actually care about its payload
      const payloadSize = sizeInfo.unknown ? 0 : sizeInfo.value;
      const isWantedLeaf = this.isWantedLeaf(idInfo.value);

      if (!isWantedLeaf) {
        cursor += headerLen;
        const remainingInBuf = this.buffer.length - cursor;
        if (payloadSize <= remainingInBuf) {
          cursor += payloadSize;
        } else {
          this.skipRemaining = payloadSize - remainingInBuf;
          cursor = this.buffer.length;
        }
        continue;
      }

      // Wanted leaf: ensure full payload is in buffer (cap at 512KB safety)
      if (payloadSize > 512_000) {
        cursor += headerLen;
        const remainingInBuf = this.buffer.length - cursor;
        if (payloadSize <= remainingInBuf) {
          cursor += payloadSize;
        } else {
          this.skipRemaining = payloadSize - remainingInBuf;
          cursor = this.buffer.length;
        }
        continue;
      }

      if (cursor + headerLen + payloadSize > this.buffer.length) {
        break; // Need more bytes
      }

      const payload = this.buffer.subarray(cursor + headerLen, cursor + headerLen + payloadSize);
      this.handleLeaf(idInfo.value, payload);
      cursor += headerLen + payloadSize;
    }

    this.streamPos += cursor;
    this.closeContainersAt(this.streamPos);

    if (cursor > 0) {
      this.buffer = this.buffer.subarray(cursor);
    }
  }

  private isWantedLeaf(id: number): boolean {
    return (
      id === ID_TIMESTAMP_SCALE ||
      id === ID_TRACK_NUMBER ||
      id === ID_TRACK_TYPE ||
      id === ID_CODEC_ID ||
      id === ID_TRACK_NAME ||
      id === ID_LANGUAGE ||
      id === ID_LANGUAGE_BCP47 ||
      id === ID_CLUSTER_TIMESTAMP ||
      id === ID_SIMPLE_BLOCK ||
      id === ID_BLOCK ||
      id === ID_BLOCK_DURATION
    );
  }

  private handleLeaf(id: number, payload: Uint8Array): void {
    switch (id) {
      case ID_TIMESTAMP_SCALE:
        if (payload.length > 0 && payload.length <= 8) {
          this.timestampScaleNs = readUIntBE(payload, 0, payload.length) || 1_000_000;
        }
        break;
      case ID_TRACK_NUMBER:
        if (this.currentTrack && payload.length > 0) {
          this.currentTrack.trackNumber = readUIntBE(payload, 0, payload.length);
        }
        break;
      case ID_TRACK_TYPE:
        if (this.currentTrack && payload.length > 0) {
          this.currentTrack.trackType = readUIntBE(payload, 0, payload.length);
        }
        break;
      case ID_CODEC_ID:
        if (this.currentTrack) {
          this.currentTrack.codecId = new TextDecoder('ascii').decode(payload).trim();
        }
        break;
      case ID_TRACK_NAME:
        if (this.currentTrack) {
          this.currentTrack.name = decodeText(payload).trim();
        }
        break;
      case ID_LANGUAGE:
      case ID_LANGUAGE_BCP47:
        if (this.currentTrack && !this.currentTrack.language) {
          this.currentTrack.language = new TextDecoder('ascii').decode(payload).trim();
        }
        break;
      case ID_CLUSTER_TIMESTAMP:
        if (payload.length > 0 && payload.length <= 8) {
          this.clusterTimestampTicks = readUIntBE(payload, 0, payload.length);
        }
        break;
      case ID_BLOCK_DURATION:
        if (payload.length > 0 && payload.length <= 8) {
          this.pendingBlockGroupDurationTicks = readUIntBE(payload, 0, payload.length);
        }
        break;
      case ID_SIMPLE_BLOCK:
      case ID_BLOCK: {
        const parsed = this.parseBlockPayload(payload);
        if (!parsed) break;

        if (id === ID_SIMPLE_BLOCK) {
          this.rawCues.push({
            trackNumber: parsed.trackNumber,
            startSec: parsed.startSec,
            durationSec: null,
            text: parsed.text,
          });
        } else {
          this.pendingBlockGroup = {
            trackNumber: parsed.trackNumber,
            startSec: parsed.startSec,
            text: parsed.text,
          };
        }
        break;
      }
    }
  }

  private parseBlockPayload(
    payload: Uint8Array,
  ): { trackNumber: number; startSec: number; text: string } | null {
    const trackVint = readVintSize(payload, 0);
    if (!trackVint) return null;

    const headerEnd = trackVint.length + 3; // +2 bytes int16 relTime + 1 byte flags
    if (payload.length <= headerEnd) return null;

    const track = this.tracks.get(trackVint.value);
    if (!track || track.trackType !== TRACK_TYPE_SUBTITLE) return null;
    if (!SUPPORTED_CODECS.has(track.codecId)) return null;

    const b1 = payload[trackVint.length];
    const b2 = payload[trackVint.length + 1];
    let relTicks = (b1 << 8) | b2;
    if (relTicks & 0x8000) relTicks -= 0x10000;

    const absTicks = Math.max(0, this.clusterTimestampTicks + relTicks);
    const startSec = (absTicks * this.timestampScaleNs) / 1_000_000_000;

    const textBytes = payload.subarray(headerEnd);
    const decoded = decodeText(textBytes);
    const isAss = track.codecId === 'S_TEXT/ASS' || track.codecId === 'S_TEXT/SSA';
    const text = isAss ? cleanAssLine(decoded) : cleanSrtLine(decoded);
    if (!text) return null;

    return {
      trackNumber: track.trackNumber,
      startSec,
      text,
    };
  }

  snapshot(): ExtractedSubtitleTrack[] {
    const byTrack = new Map<number, RawCue[]>();
    for (const cue of this.rawCues) {
      let arr = byTrack.get(cue.trackNumber);
      if (!arr) {
        arr = [];
        byTrack.set(cue.trackNumber, arr);
      }
      arr.push(cue);
    }

    const results: ExtractedSubtitleTrack[] = [];
    for (const [trackNumber, meta] of this.tracks.entries()) {
      if (meta.trackType !== TRACK_TYPE_SUBTITLE || !SUPPORTED_CODECS.has(meta.codecId)) {
        continue;
      }

      const rawList = byTrack.get(trackNumber) || [];
      if (rawList.length === 0) continue;

      rawList.sort((a, b) => a.startSec - b.startSec);

      const cues: SubtitleCue[] = rawList.map((item, idx) => {
        const nextStart = idx + 1 < rawList.length ? rawList[idx + 1].startSec : Infinity;
        const fallbackEnd = Math.min(
          item.startSec + 4.0,
          Math.max(item.startSec + 0.8, nextStart - 0.05),
        );
        const end =
          item.durationSec !== null && item.durationSec > 0
            ? item.startSec + item.durationSec
            : fallbackEnd;
        return {
          id: idx + 1,
          start: item.startSec,
          end,
          text: item.text,
        };
      });

      results.push({
        trackNumber,
        language: meta.language || 'und',
        name: meta.name || '',
        codecId: meta.codecId,
        cues,
        rawSrt: cuesToSrt(cues),
      });
    }

    results.sort((a, b) => {
      const aFa = isPersianTrack(a) ? 0 : 1;
      const bFa = isPersianTrack(b) ? 0 : 1;
      return aFa - bFa || a.trackNumber - b.trackNumber;
    });

    return results;
  }

  finish(): ExtractedSubtitleTrack[] {
    while (this.stack.length > 0) {
      const closed = this.stack.pop()!;
      this.onContainerEnd(closed.id);
    }

    return this.snapshot();
  }
}

export function isPersianTrack(track: { language?: string; name?: string }): boolean {
  const lang = (track.language || '').toLowerCase();
  const name = (track.name || '').toLowerCase();
  return (
    lang === 'fa' ||
    lang === 'fas' ||
    lang === 'per' ||
    lang.startsWith('fa-') ||
    name.includes('persian') ||
    name.includes('farsi') ||
    name.includes('فارسی')
  );
}

export function extractMkvSubtitlesFromBuffer(bytes: Uint8Array): ExtractedSubtitleTrack[] {
  const parser = new MkvStreamParser();
  parser.feed(bytes);
  return parser.finish();
}

const READ_CHUNK_BYTES = 2 * 1024 * 1024; // 2MB chunks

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
    // Yield to event loop so UI stays responsive on mobile devices
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  return parser.finish();
}

const REMOTE_RANGE_CHUNK_BYTES = 8 * 1024 * 1024; // 8MB chunks for fewer HTTP/PHP handshakes
const REMOTE_CONCURRENCY = 4; // Download up to 4 chunks in parallel, feed strictly in order
const MAX_CHUNK_RETRIES = 3;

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
  const parser = new MkvStreamParser();
  let useProxy = false;

  // First chunk probes Range support, total file size, and CORS/proxy path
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
      // Build ordered chunk descriptors for the remainder of the file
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
          // Keep memory bounded if an earlier chunk is retrying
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

  // Fallback for servers that ignore Range header and return 200 OK full stream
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
