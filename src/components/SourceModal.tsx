import { Film, FolderOpen, Globe, Info, Sparkles, X } from 'lucide-react';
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

  if (!isOpen) return null;

  const handleSubmitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    onSelectUrl(trimmed, titleInput.trim());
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
        className="w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-zinc-900 border border-zinc-800 p-5 pb-safe space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">انتخاب منبع فیلم</h2>
              <p className="text-[11px] text-zinc-400">
                پخش از لینک مستقیم هاست یا فایل دانلودشده روی گوشی
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-zinc-950 border border-zinc-800">
          <button
            type="button"
            onClick={() => setTab('url')}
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
          <form onSubmit={handleSubmitUrl} className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">
                لینک مستقیم فایل ویدیو
              </label>
              <input
                type="url"
                dir="ltr"
                required
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/movie.mp4"
                className="w-full h-11 px-3.5 rounded-2xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">
                عنوان نمایشی فیلم (اختیاری)
              </label>
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="مثلاً: Inception (2010)"
                className="w-full h-11 px-3.5 rounded-2xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex gap-2">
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
                }}
                className="h-11 px-3.5 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-xs text-amber-300 flex items-center gap-1.5 shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                لینک تست
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3.5">
            <label className="cursor-pointer flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-zinc-700 hover:border-rose-500/70 bg-zinc-950/70 p-6 text-center transition">
              <FolderOpen className="w-8 h-8 text-rose-400" />
              <div className="text-sm font-semibold text-white">
                انتخاب فایل ویدیو از حافظه دستگاه
              </div>
              <div className="text-[11px] text-zinc-400 leading-relaxed">
                اگر فیلم را قبلاً از تلگرام دانلود کرده‌اید، هر دو نفر فایل همان فیلم را از گوشی خود انتخاب کنید تا بدون نیاز به هاست با هم سینک شود.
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

        {/* Telegram & Hosting Reality Note */}
        <div className="rounded-2xl bg-zinc-950 border border-zinc-800/90 p-3.5 flex gap-2.5 text-[11px] text-zinc-400 leading-relaxed">
          <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-zinc-200">نکته درباره فایل فیلم و تلگرام:</p>
            <p>
              تلگرام لینک مستقیم پخش (Stream) به مرورگر نمی‌دهد و سرور رایگان ورسل هم برای فایل‌های حجیم فیلم ساخته نشده است. برای تماشای آنلاین دو راه عالی دارید:
            </p>
            <ul className="list-disc pr-4 space-y-0.5">
              <li>آپلود فیلم در سرویس رایگان مثل <strong>Cloudflare R2</strong> (تا ۱۰ گیگ رایگان) یا هاست دانلود و قرار دادن لینک مستقیم MP4 در بالا.</li>
              <li>یا دانلود فایل از کانال تلگرام روی هر دو گوشی و انتخاب از بخش «فایل گوشی».</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
