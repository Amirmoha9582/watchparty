import { ChevronDown, Film, FolderOpen, Globe, Info, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import type { VideoSource } from '../types/room';

interface SourceModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSource: VideoSource | null;
  onSelectUrl: (url: string, title: string) => void;
  onSelectLocalFile: (file: File) => void;
}

const SAMPLE_VIDEO_URL =
  'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';

export function SourceModal({
  isOpen,
  onClose,
  currentSource,
  onSelectUrl,
  onSelectLocalFile,
}: SourceModalProps) {
  const [tab, setTab] = useState<'url' | 'local'>(
    currentSource?.mode === 'local' ? 'local' : 'url',
  );
  const [urlInput, setUrlInput] = useState(currentSource?.url || '');
  const [titleInput, setTitleInput] = useState(currentSource?.title || '');
  const [urlError, setUrlError] = useState('');
  const [showGuide, setShowGuide] = useState(false);

  if (!isOpen) return null;

  const normalizeVideoUrl = (rawUrl: string): string => {
    try {
      const parsed = new URL(rawUrl);
      // Auto-convert @MyDlPlusBot preview page links into direct inline stream links
      if (
        parsed.hostname.includes('filemydl.ir') &&
        parsed.pathname.endsWith('/dl.php') &&
        parsed.searchParams.has('f') &&
        !parsed.searchParams.has('raw')
      ) {
        parsed.protocol = 'https:';
        parsed.searchParams.set('raw', '1');
        return parsed.toString();
      }
      return parsed.toString();
    } catch {
      return rawUrl;
    }
  };

  const handleSubmitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setUrlError('لینک مستقیم ویدیو را وارد کنید.');
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setUrlError('لینک باید با http:// یا https:// شروع شود.');
        return;
      }
    } catch {
      setUrlError('فرمت آدرس لینک معتبر نیست.');
      return;
    }

    const finalUrl = normalizeVideoUrl(trimmed);
    setUrlError('');
    onSelectUrl(finalUrl, titleInput.trim());
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onSelectLocalFile(file);
    onClose();
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="انتخاب منبع فیلم"
        className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-zinc-900 border border-zinc-800 p-4 sm:p-5 pb-safe space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white">انتخاب منبع فیلم</h2>
              <p className="text-[11px] text-zinc-400">
                پخش از لینک مستقیم هاست یا فایل دانلودشده روی گوشی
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

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-zinc-950 border border-zinc-800">
          <button
            type="button"
            onClick={() => {
              setTab('url');
              setUrlError('');
            }}
            className={`h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === 'url' ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Globe className="w-4 h-4" />
            لینک مستقیم (MP4 / M3U8)
          </button>
          <button
            type="button"
            onClick={() => setTab('local')}
            className={`h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === 'local' ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            فایل گوشی / سیستم
          </button>
        </div>

        {tab === 'url' ? (
          <form onSubmit={handleSubmitUrl} noValidate className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="video-url-input" className="block text-xs font-medium text-zinc-300">
                لینک مستقیم فایل ویدیو
              </label>
              <input
                id="video-url-input"
                type="url"
                dir="ltr"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setUrlError('');
                }}
                placeholder="https://example.com/movie.mp4"
                className="w-full h-11 px-3.5 rounded-2xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="video-title-input" className="block text-xs font-medium text-zinc-300">
                عنوان نمایشی فیلم (اختیاری)
              </label>
              <input
                id="video-title-input"
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="مثلاً: Inception (2010)"
                className="w-full h-11 px-3.5 rounded-2xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-rose-500"
              />
            </div>

            {urlError && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                {urlError}
              </p>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 h-11 rounded-2xl bg-rose-600 hover:bg-rose-500 text-xs sm:text-sm font-bold text-white transition"
              >
                پخش برای هر دو نفر
              </button>
              <button
                type="button"
                onClick={() => {
                  setUrlInput(SAMPLE_VIDEO_URL);
                  setTitleInput('ویدیوی تست همگام‌سازی');
                  setUrlError('');
                }}
                className="h-11 px-3.5 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-xs text-amber-300 flex items-center gap-1.5 shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                لینک تست
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            <label className="cursor-pointer flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-zinc-700 hover:border-rose-500/70 bg-zinc-950/70 p-5 text-center transition">
              <FolderOpen className="w-8 h-8 text-rose-400" />
              <div className="text-sm font-semibold text-white">
                انتخاب فایل ویدیو از حافظه دستگاه
              </div>
              <div className="text-[11px] text-zinc-400 leading-relaxed">
                اگر فیلم را از تلگرام دانلود کرده‌اید، هر دو نفر فایل همان فیلم را از گوشی خود انتخاب کنید تا بدون نیاز به هاست با هم سینک شود.
              </div>
              <input
                type="file"
                accept="video/*,.mkv"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>
        )}

        {/* Collapsible Telegram & Hosting Guide */}
        <div className="rounded-2xl bg-zinc-950 border border-zinc-800/90 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-900/70 transition"
          >
            <span className="flex items-center gap-2">
              <Info className="w-4 h-4 text-sky-400 shrink-0" />
              راهنمای فایل فیلم و تلگرام
            </span>
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform ${
                showGuide ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showGuide && (
            <div className="px-3.5 pb-3.5 pt-1 text-[11px] text-zinc-400 leading-relaxed space-y-1.5 border-t border-zinc-800/70">
              <p>
                تلگرام لینک استریم مستقیم به مرورگر نمی‌دهد. برای تماشای آنلاین دو راه رایگان و راحت دارید:
              </p>
              <ul className="list-disc pr-4 space-y-1">
                <li>
                  آپلود فیلم در <strong>Cloudflare R2</strong> (تا ۱۰ گیگ رایگان با لینک مستقیم) یا هاست دانلود و قرار دادن لینک MP4 در بخش بالا.
                </li>
                <li>
                  یا دانلود فیلم از تلگرام روی هر دو گوشی و انتخاب از تب «فایل گوشی / سیستم».
                </li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
