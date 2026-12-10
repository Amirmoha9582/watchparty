import { describe, expect, it } from 'vitest';
import {
  decodeSubtitleBuffer,
  findActiveCue,
  parseSubtitles,
} from '../subtitles';

describe('Subtitle Engine (SRT, VTT, Encoding & Timing Offset)', () => {
  it('parses Persian SRT with comma timestamps, multi-line cues, and strips ASS/HTML tags', () => {
    const srt = `1
00:00:01,500 --> 00:00:04,200
{\\an8}سلام دنیا
خط دوم زیرنویس

2
00:01:05,000 --> 00:01:08,500
<i>دیالوگ <b>مهم</b> فیلم</i>
`;
    const cues = parseSubtitles(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      start: 1.5,
      end: 4.2,
      text: 'سلام دنیا\nخط دوم زیرنویس',
    });
    expect(cues[1]).toMatchObject({
      start: 65,
      end: 68.5,
      text: 'دیالوگ مهم فیلم',
    });
  });

  it('parses WebVTT format with WEBVTT header and cue settings', () => {
    const vtt = `WEBVTT - Title

00:10.000 --> 00:13.500 align:center
فصل اول آغاز می‌شود
`;
    const cues = parseSubtitles(vtt);
    expect(cues).toHaveLength(1);
    expect(cues[0].start).toBe(10);
    expect(cues[0].end).toBe(13.5);
    expect(cues[0].text).toBe('فصل اول آغاز می‌شود');
  });

  it('decodes UTF-8 BOM and falls back cleanly for legacy Windows-1256 Persian bytes', () => {
    const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('سلام')]);
    expect(decodeSubtitleBuffer(utf8Bom.buffer)).toBe('سلام');

    // Invalid UTF-8 sequence (Windows-1256 Persian 'س' = 0xD3, 'ل' = 0xE1, 'ا' = 0xC7, 'م' = 0xE3)
    const win1256 = new Uint8Array([0xd3, 0xe1, 0xc7, 0xe3]);
    const decoded = decodeSubtitleBuffer(win1256.buffer);
    expect(decoded).toBe('سلام');
  });

  it('finds active cue using binary search and respects positive/negative offsetSeconds', () => {
    const cues = parseSubtitles(`1
00:00:05,000 --> 00:00:08,000
خط اول

2
00:00:12,000 --> 00:00:15,000
خط دوم
`);
    expect(findActiveCue(cues, 4.5, 0)).toBeNull();
    expect(findActiveCue(cues, 6.2, 0)?.text).toBe('خط اول');
    expect(findActiveCue(cues, 4.5, 1.0)?.text).toBe('خط اول');
    expect(findActiveCue(cues, 13.0, -2.0)).toBeNull();
    expect(findActiveCue(cues, 16.0, -2.0)?.text).toBe('خط دوم');
  });
});
