import type { SubtitleCue, SubtitleSettings } from '../types/room';

export const DEFAULT_SUBTITLE_SETTINGS: SubtitleSettings = {
  enabled: true,
  fontSize: 18,
  color: '#ffffff',
  bgOpacity: 0.65,
  bottomOffset: 24,
  offsetSeconds: 0,
  rtl: true,
};

const SUBTITLE_STORAGE_KEY = 'cinema-sync:subtitle-settings:v1';

export function loadSubtitleSettings(): SubtitleSettings {
  try {
    const raw = localStorage.getItem(SUBTITLE_STORAGE_KEY);
    if (!raw) return DEFAULT_SUBTITLE_SETTINGS;
    return { ...DEFAULT_SUBTITLE_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SUBTITLE_SETTINGS;
  }
}

export function saveSubtitleSettings(settings: SubtitleSettings): void {
  try {
    localStorage.setItem(SUBTITLE_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors in private browsing
  }
}

/**
 * Decode subtitle file buffer as UTF-8, falling back to Windows-1256 (common for older Persian SRTs).
 */
export function decodeSubtitleBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);

  // Check UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }

  try {
    const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return utf8Text;
  } catch {
    // Fallback to Windows-1256 for legacy Persian subtitle files
    try {
      return new TextDecoder('windows-1256').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

function parseTimestamp(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const hours = Number(parts[0]);
    const minutes = Number(parts[1]);
    const seconds = Number(parts[2]);
    return hours * 3600 + minutes * 60 + seconds;
  }
  if (parts.length === 2) {
    const minutes = Number(parts[0]);
    const seconds = Number(parts[1]);
    return minutes * 60 + seconds;
  }
  return 0;
}

function cleanCueText(raw: string): string {
  return raw
    .replace(/\{\\[^}]+\}/g, '') // Strip ASS override tags like {\an8}
    .replace(/<\/?(font|i|b|u)[^>]*>/gi, '') // Strip basic HTML styling tags safely
    .replace(/\r/g, '')
    .trim();
}

/**
 * Parse both SRT and WebVTT subtitle text into sorted cue objects.
 */
export function parseSubtitles(content: string): SubtitleCue[] {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^WEBVTT[^\n]*\n+/i, '');

  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  let idx = 1;

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) continue;

    // Find the line containing timestamp arrow "-->"
    const timeLineIndex = lines.findIndex((line) => line.includes('-->'));
    if (timeLineIndex === -1) continue;

    const timeLine = lines[timeLineIndex];
    const [startRaw, endRawWithSettings] = timeLine.split('-->');
    if (!startRaw || !endRawWithSettings) continue;

    const endRaw = endRawWithSettings.trim().split(/\s+/)[0];
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw);

    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue;

    const text = cleanCueText(lines.slice(timeLineIndex + 1).join('\n'));
    if (!text) continue;

    cues.push({
      id: idx++,
      start,
      end,
      text,
    });
  }

  cues.sort((a, b) => a.start - b.start);
  return cues;
}

/**
 * Binary-search active subtitle cue for smooth 60fps lookup.
 */
export function findActiveCue(
  cues: SubtitleCue[],
  currentTimeSeconds: number,
  offsetSeconds: number,
): SubtitleCue | null {
  if (cues.length === 0) return null;
  const target = currentTimeSeconds + offsetSeconds;

  let low = 0;
  let high = cues.length - 1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const cue = cues[mid];
    if (target < cue.start) {
      high = mid - 1;
    } else if (target > cue.end) {
      low = mid + 1;
    } else {
      return cue;
    }
  }

  // Fallback linear scan nearby in case cues overlap slightly
  for (let i = Math.max(0, low - 2); i <= Math.min(cues.length - 1, low + 2); i++) {
    if (target >= cues[i].start && target <= cues[i].end) {
      return cues[i];
    }
  }

  return null;
}
