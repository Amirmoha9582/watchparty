import { describe, expect, it, vi } from 'vitest';
import {
  extractMkvSubtitlesFromBuffer,
  extractMkvSubtitlesFromFile,
  extractMkvSubtitlesFromUrl,
} from '../mkvSubtitles';

function encodeVintSize(value: number): number[] {
  if (value < 0x7f) return [0x80 | value];
  if (value < 0x3fff) return [0x40 | (value >> 8), value & 0xff];
  throw new Error('Test helper supports up to 16KB elements');
}

function el(idBytes: number[], payload: number[]): number[] {
  return [...idBytes, ...encodeVintSize(payload.length), ...payload];
}

function elUnknown(idBytes: number[], payload: number[]): number[] {
  return [...idBytes, 0xff, ...payload];
}

function asciiBytes(str: string): number[] {
  return Array.from(new TextEncoder().encode(str));
}

function uintBytes(val: number, len = 2): number[] {
  const out: number[] = [];
  for (let i = len - 1; i >= 0; i--) {
    out.push((val >> (i * 8)) & 0xff);
  }
  return out;
}

function makeMkvBlock(trackNum: number, relTimeMs: number, text: string): number[] {
  const hi = (relTimeMs >> 8) & 0xff;
  const lo = relTimeMs & 0xff;
  return [0x80 | trackNum, hi, lo, 0x00, ...asciiBytes(text)];
}

function buildSampleMkvBytes(): Uint8Array {
  const ebmlHeader = el([0x1a, 0x45, 0xdf, 0xa3], [0x42, 0x86, 0x81, 0x01]);
  const info = el([0x15, 0x49, 0xa9, 0x66], el([0x2a, 0xd7, 0xb1], uintBytes(1_000_000, 4)));

  const videoTrack = el([0xae], [
    ...el([0xd7], [1]), // TrackNumber 1
    ...el([0x83], [1]), // Video
    ...el([0x86], asciiBytes('V_MPEG4/ISO/AVC')),
  ]);

  const englishAssTrack = el([0xae], [
    ...el([0xd7], [2]), // TrackNumber 2
    ...el([0x83], [0x11]), // Subtitle
    ...el([0x86], asciiBytes('S_TEXT/ASS')),
    ...el([0x22, 0xb5, 0x9c], asciiBytes('eng')),
    ...el([0x53, 0x6e], asciiBytes('English ASS')),
  ]);

  const persianSrtTrack = el([0xae], [
    ...el([0xd7], [3]), // TrackNumber 3
    ...el([0x83], [0x11]), // Subtitle
    ...el([0x86], asciiBytes('S_TEXT/UTF8')),
    ...el([0x22, 0xb5, 0x9c], asciiBytes('per')),
    ...el([0x53, 0x6e], asciiBytes('Persian')),
  ]);

  const tracks = el([0x16, 0x54, 0xae, 0x6b], [...videoTrack, ...englishAssTrack, ...persianSrtTrack]);

  // Fake 400-byte video packet to verify skipping works cleanly
  const videoBlock = el([0xa3], [0x81, 0x00, 0x00, 0x80, ...new Array(400).fill(0xab)]);

  // Persian SRT BlockGroup (Block then BlockDuration)
  const persianBlockGroup = el([0xa0], [
    ...el([0xa1], makeMkvBlock(3, 500, 'سلام بر همگی')),
    ...el([0x9b], uintBytes(2500, 2)),
  ]);

  // English ASS BlockGroup (BlockDuration BEFORE Block!)
  const englishBlockGroup = el([0xa0], [
    ...el([0x9b], uintBytes(3000, 2)),
    ...el([0xa1], makeMkvBlock(2, 1000, '1,0,Default,,0,0,0,,{\\i1}Hello\\NWorld')),
  ]);

  const cluster = elUnknown([0x1f, 0x43, 0xb6, 0x75], [
    ...el([0xe7], uintBytes(1000, 2)), // Cluster Timestamp = 1.0s
    ...videoBlock,
    ...persianBlockGroup,
    ...englishBlockGroup,
  ]);

  const segment = elUnknown([0x18, 0x53, 0x80, 0x67], [...info, ...tracks, ...cluster]);

  return new Uint8Array([...ebmlHeader, ...segment]);
}

describe('MKV Embedded Subtitle Extractor', () => {
  it('extracts SRT and ASS subtitle tracks from binary MKV and sorts Persian first', () => {
    const bytes = buildSampleMkvBytes();
    const tracks = extractMkvSubtitlesFromBuffer(bytes);

    expect(tracks).toHaveLength(2);

    // Track 0 should be Persian SRT
    expect(tracks[0]).toMatchObject({
      trackNumber: 3,
      language: 'per',
      name: 'Persian',
      codecId: 'S_TEXT/UTF8',
    });
    expect(tracks[0].cues).toHaveLength(1);
    expect(tracks[0].cues[0]).toMatchObject({
      start: 1.5,
      end: 4.0,
      text: 'سلام بر همگی',
    });
    expect(tracks[0].rawSrt).toContain('00:00:01,500 --> 00:00:04,000');
    expect(tracks[0].rawSrt).toContain('سلام بر همگی');

    // Track 1 should be English ASS with cleaned ASS prefix & \N line break
    expect(tracks[1]).toMatchObject({
      trackNumber: 2,
      language: 'eng',
      codecId: 'S_TEXT/ASS',
    });
    expect(tracks[1].cues[0]).toMatchObject({
      start: 2.0,
      end: 5.0,
      text: 'Hello\nWorld',
    });
  });

  it('extracts embedded tracks from a File via chunked streaming', async () => {
    const bytes = buildSampleMkvBytes();
    const file = new File([bytes.buffer as ArrayBuffer], 'movie.mkv', {
      type: 'video/x-matroska',
    });

    let lastPct = 0;
    const tracks = await extractMkvSubtitlesFromFile(file, (pct) => {
      lastPct = pct;
    });

    expect(lastPct).toBe(100);
    expect(tracks).toHaveLength(2);
    expect(tracks[0].cues[0].text).toBe('سلام بر همگی');
  });

  it('extracts full remote MKV across multiple 206 Range chunks with proxy fallback and retry', async () => {
    const bytes = buildSampleMkvBytes();
    const splitPoint = Math.floor(bytes.length / 2);
    const total = bytes.length;
    let chunk2Attempts = 0;

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);
      // Simulate CORS block on direct URL
      if (!urlStr.startsWith('/api/proxy?url=')) {
        throw new TypeError('CORS blocked');
      }

      const rangeHeader = (init?.headers as Record<string, string> | undefined)?.Range || '';
      const match = rangeHeader.match(/bytes=(\d+)-/);
      const start = match ? Number(match[1]) : 0;

      if (start === 0) {
        const part = new Uint8Array(bytes.subarray(0, splitPoint));
        return new Response(part, {
          status: 206,
          headers: {
            'Content-Range': `bytes 0-${splitPoint - 1}/${total}`,
          },
        });
      }

      // Fail once on second chunk to verify retry logic
      chunk2Attempts++;
      if (chunk2Attempts === 1) {
        throw new TypeError('Temporary network drop');
      }

      const part = new Uint8Array(bytes.subarray(start, total));
      return new Response(part, {
        status: 206,
        headers: {
          'Content-Range': `bytes ${start}-${total - 1}/${total}`,
        },
      });
    });

    vi.stubGlobal('fetch', mockFetch);
    try {
      const partialCounts: number[] = [];
      const tracks = await extractMkvSubtitlesFromUrl(
        'https://example.com/movie.mkv',
        undefined,
        undefined,
        (partial) => partialCounts.push(partial[0]?.cues.length || 0),
      );

      expect(chunk2Attempts).toBe(2);
      expect(tracks).toHaveLength(2);
      expect(tracks[0].cues[0].text).toBe('سلام بر همگی');
      expect(tracks[1].cues[0].text).toBe('Hello\nWorld');
      expect(partialCounts.length).toBeGreaterThan(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
