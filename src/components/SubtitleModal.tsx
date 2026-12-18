import { Captions, Link as LinkIcon, Loader2, RotateCcw, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { decodeSubtitleBuffer, DEFAULT_SUBTITLE_SETTINGS } from '../lib/subtitles';
import type { EmbeddedTrackInfo, SubtitleSettings } from '../types/room';

interface SubtitleModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: SubtitleSettings;
  onUpdateSettings: (next: SubtitleSettings) => void;
  activeSubtitleName: string | null;
  cueCount: number;
  embeddedTracks: EmbeddedTrackInfo[];
  activeEmbeddedId: string | null;
  extractingLabel: string | null;
  canExtractRemoteMkv: boolean;
  onSelectEmbeddedTrack: (track: EmbeddedTrackInfo | null) => void;
  onExtractRemoteMkv: () => void;
  onLoadSubtitleText: (fileName: string, rawText: string) => void;
  onClearSubtitle: () => void;
}

const COLOR_PRESETS = [
  { label: 'سفید', value: '#ffffff' },
  { label: 'زرد سینمایی', value: '#fde047' },
  { label: 'آبی روشن', value: '#7dd3fc' },
  { label: 'سبز روشن', value: '#86efac' },
];

export function SubtitleModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  activeSubtitleName,
  cueCount,
  embeddedTracks,
  activeEmbeddedId,
  extractingLabel,
  canExtractRemoteMkv,
  onSelectEmbeddedTrack,
  onExtractRemoteMkv,
  onLoadSubtitleText,
  onClearSubtitle,
}: SubtitleModalProps) {
  const [subUrl, setSubUrl] = useState('');
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const buffer = await file.arrayBuffer();
      const text = decodeSubtitleBuffer(buffer);
      onLoadSubtitleText(file.name, text);
    } catch {
      setError('خواندن فایل زیرنویس با خطا مواجه شد.');
    }
    e.target.value = '';
  };

  const handleFetchUrl = async () => {
    const trimmed = subUrl.trim();
    if (!trimmed) return;
    setLoadingUrl(true);
    setError('');
    try {
      let res: Response;
      try {
        res = await fetch(trimmed);
        if (!res.ok) throw new Error('HTTP error');
      } catch {
        res = await fetch(`/api/proxy?url=${encodeURIComponent(trimmed)}`);
      }
      if (!res.ok) throw new Error('HTTP error');
      const buffer = await res.arrayBuffer();
      const text = decodeSubtitleBuffer(buffer);
      const name = trimmed.split('/').pop()?.split('?')[0] || 'subtitle.srt';
      onLoadSubtitleText(name, text);
      setSubUrl('');
    } catch {
      setError('دریافت لینک زیرنویس ناموفق بود؛ فایل را دانلود و آپلود کنید.');
    } finally {
      setLoadingUrl(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="تنظیمات زیرنویس"
        className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-zinc-900 border border-zinc-800 p-4 sm:p-5 pb-safe space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <Captions className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white">تنظیمات زیرنویس</h2>
              <p className="text-[11px] text-zinc-400">
                پشتیبانی از Softsub فارسی (.srt / .vtt) و تنظیم ظاهر
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="w-9 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Preview */}
        <div className="rounded-2xl bg-gradient-to-b from-zinc-800 to-zinc-950 border border-zinc-800 h-24 flex items-end justify-center p-3 relative overflow-hidden">
          <div className="absolute top-2 right-3 text-[10px] text-zinc-400">
            پیش‌نمایش زنده
          </div>
          {settings.enabled ? (
            <div
              dir={settings.rtl ? 'rtl' : 'ltr'}
              style={{
                fontSize: `${settings.fontSize}px`,
                color: settings.color,
                backgroundColor: `rgba(0, 0, 0, ${settings.bgOpacity})`,
                textShadow:
                  settings.bgOpacity < 0.25
                    ? '0 2px 6px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,1)'
                    : 'none',
              }}
              className="px-3 py-1 rounded-lg font-medium leading-snug text-center transition-all"
            >
              این یک نمونه زیرنویس فارسی است!
            </div>
          ) : (
            <span className="text-xs text-zinc-500 mb-2">
              زیرنویس نرم‌افزاری خاموش است (مناسب فیلم‌های Hardsub)
            </span>
          )}
        </div>

        {/* Embedded Subtitle Tracks inside Video */}
        {(embeddedTracks.length > 0 || extractingLabel || canExtractRemoteMkv) && (
          <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                زیرنویس‌های داخل خود فیلم
              </span>
              {extractingLabel && (
                <span className="text-[11px] text-amber-300 flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {extractingLabel}
                </span>
              )}
            </div>

            {embeddedTracks.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {embeddedTracks.map((track) => {
                  const selected = activeEmbeddedId === track.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => onSelectEmbeddedTrack(track)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                        selected
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      {track.label}
                      {track.language && track.language !== 'und' ? ` (${track.language})` : ''}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => onSelectEmbeddedTrack(null)}
                  className={`px-3 py-1.5 rounded-xl text-xs border transition ${
                    activeEmbeddedId === null
                      ? 'bg-zinc-800 border-zinc-700 text-zinc-200'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  خاموش
                </button>
              </div>
            ) : canExtractRemoteMkv && !extractingLabel ? (
              <button
                type="button"
                onClick={onExtractRemoteMkv}
                className="w-full h-9 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-semibold text-amber-200 transition"
              >
                استخراج خودکار زیرنویس از داخل لینک فیلم
              </button>
            ) : null}
          </div>
        )}

        {/* Quick Timing Sync Bar */}
        <div className="rounded-2xl bg-zinc-950 border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-zinc-200">هماهنگی زمان زیرنویس</div>
            <div className="text-[10px] text-zinc-500">جلو یا عقب بودن دیالوگ</div>
          </div>
          <div className="flex items-center gap-1.5" dir="ltr">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  offsetSeconds: Number((settings.offsetSeconds - 0.5).toFixed(1)),
                })
              }
              className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-mono text-white"
            >
              -0.5s
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, offsetSeconds: 0 })}
              className="min-w-[48px] px-1.5 py-1.5 rounded-lg bg-zinc-900 text-center text-xs font-mono text-amber-300"
              title="ریست زمان به صفر"
            >
              {settings.offsetSeconds > 0 ? `+${settings.offsetSeconds}` : settings.offsetSeconds}s
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  offsetSeconds: Number((settings.offsetSeconds + 0.5).toFixed(1)),
                })
              }
              className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-mono text-white"
            >
              +0.5s
            </button>
          </div>
        </div>

        {/* Upload or Clear Subtitle */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="flex-1 cursor-pointer h-11 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition">
              <Upload className="w-4 h-4" />
              <span>انتخاب فایل زیرنویس (.srt / .vtt)</span>
              <input
                type="file"
                accept=".srt,.vtt,text/vtt,application/x-subrip"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
            {activeSubtitleName && (
              <button
                type="button"
                onClick={onClearSubtitle}
                className="h-11 px-3.5 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-rose-400 flex items-center justify-center gap-1.5 text-xs"
                title="حذف زیرنویس"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {activeSubtitleName && (
            <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2 flex items-center justify-between">
              <span className="truncate">فایل فعال: {activeSubtitleName}</span>
              <span className="shrink-0 mr-2">{cueCount} خط</span>
            </div>
          )}

          {/* Optional Direct URL */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <LinkIcon className="w-4 h-4 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                dir="ltr"
                value={subUrl}
                onChange={(e) => setSubUrl(e.target.value)}
                placeholder="https://.../subtitle.srt"
                className="w-full h-10 pr-9 pl-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-rose-500"
              />
            </div>
            <button
              type="button"
              onClick={handleFetchUrl}
              disabled={loadingUrl || !subUrl.trim()}
              className="h-10 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-xs font-medium text-white shrink-0"
            >
              {loadingUrl ? 'دریافت...' : 'بارگذاری'}
            </button>
          </div>

          {error && (
            <p className="text-xs text-rose-400 bg-rose-500/10 rounded-xl px-3 py-2">{error}</p>
          )}
        </div>

        {/* Enable & RTL Toggles */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, enabled: !settings.enabled })}
            className={`h-10 rounded-2xl border text-xs font-semibold transition ${
              settings.enabled
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400'
            }`}
          >
            {settings.enabled ? 'نمایش زیرنویس: روشن' : 'نمایش زیرنویس: خاموش'}
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, rtl: !settings.rtl })}
            className={`h-10 rounded-2xl border text-xs font-semibold transition ${
              settings.rtl
                ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400'
            }`}
          >
            {settings.rtl ? 'جهت متن: راست‌به‌چپ (فارسی)' : 'جهت متن: چپ‌به‌راست'}
          </button>
        </div>

        {/* Appearance Sliders */}
        <div className="space-y-3.5 rounded-2xl bg-zinc-950/70 border border-zinc-800 p-3.5">
          {/* Font Size */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">اندازه قلم</span>
              <span className="text-zinc-400 font-mono">{settings.fontSize}px</span>
            </div>
            <input
              type="range"
              min={13}
              max={34}
              value={settings.fontSize}
              onChange={(e) =>
                onUpdateSettings({ ...settings, fontSize: Number(e.target.value) })
              }
              className="w-full accent-rose-500"
            />
          </div>

          {/* Color */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-300">رنگ متن</span>
            <div className="flex items-center gap-2">
              {COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, color: preset.value })}
                  style={{ backgroundColor: preset.value }}
                  className={`w-7 h-7 rounded-full border-2 transition ${
                    settings.color === preset.value
                      ? 'border-rose-500 scale-110'
                      : 'border-zinc-700'
                  }`}
                  title={preset.label}
                />
              ))}
            </div>
          </div>

          {/* Background Opacity */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">تیرگی کادر پشت زیرنویس</span>
              <span className="text-zinc-400 font-mono">
                {Math.round(settings.bgOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.95}
              step={0.05}
              value={settings.bgOpacity}
              onChange={(e) =>
                onUpdateSettings({ ...settings, bgOpacity: Number(e.target.value) })
              }
              className="w-full accent-rose-500"
            />
          </div>

          {/* Bottom Offset */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300">فاصله از پایین تصویر</span>
              <span className="text-zinc-400 font-mono">{settings.bottomOffset}px</span>
            </div>
            <input
              type="range"
              min={8}
              max={96}
              step={4}
              value={settings.bottomOffset}
              onChange={(e) =>
                onUpdateSettings({ ...settings, bottomOffset: Number(e.target.value) })
              }
              className="w-full accent-rose-500"
            />
          </div>
        </div>

        {/* Reset */}
        <button
          type="button"
          onClick={() => onUpdateSettings(DEFAULT_SUBTITLE_SETTINGS)}
          className="w-full h-10 rounded-xl bg-zinc-800/70 hover:bg-zinc-800 text-xs text-zinc-300 flex items-center justify-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          بازگشت تنظیمات ظاهر به حالت پیش‌فرض
        </button>
      </div>
    </div>
  );
}
