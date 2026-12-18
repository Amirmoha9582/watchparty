import { Check, Copy, Film, KeyRound, PlusCircle, RefreshCw, Sparkles, Users } from 'lucide-react';
import { useState } from 'react';
import { isSupabaseConfigured } from '../lib/realtime';
import { buildInviteLink, generateRoomCode } from '../lib/utils';
import { APP_VERSION } from '../lib/version';
import type { Role, RoomJoinConfig } from '../types/room';

interface LobbyProps {
  initialRoomCode?: string;
  initialRoomTitle?: string;
  initialUserName?: string;
  onJoin: (config: RoomJoinConfig) => void;
}

export function Lobby({
  initialRoomCode = '',
  initialRoomTitle = '',
  initialUserName = '',
  onJoin,
}: LobbyProps) {
  const hasInviteCode = initialRoomCode.trim().length > 0;
  const [activeTab, setActiveTab] = useState<Role>(hasInviteCode ? 'guest' : 'host');
  const [userName, setUserName] = useState(initialUserName);
  const [roomTitle, setRoomTitle] = useState(initialRoomTitle);
  const [generatedCode, setGeneratedCode] = useState(() => generateRoomCode());
  const [joinCode, setJoinCode] = useState(initialRoomCode.toUpperCase());
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const onlineReady = isSupabaseConfigured();

  const handleCopyInvite = async () => {
    const link = buildInviteLink(generatedCode, roomTitle);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('مرورگر اجازه کپی خودکار نداد؛ پس از ساخت اتاق لینک را کپی کنید.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = userName.trim();
    if (!cleanName) {
      setError('لطفاً ابتدا نام نمایشی خود را وارد کنید.');
      return;
    }

    if (activeTab === 'host') {
      setError('');
      onJoin({
        roomCode: generatedCode,
        roomTitle: roomTitle.trim() || 'سینمای دونفره',
        userName: cleanName,
        role: 'host',
      });
      return;
    }

    const cleanCode = joinCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setError('کد اتاق معتبر نیست (معمولاً ۶ کاراکتر است).');
      return;
    }
    setError('');
    onJoin({
      roomCode: cleanCode,
      roomTitle: initialRoomTitle || `اتاق ${cleanCode}`,
      userName: cleanName,
      role: 'guest',
    });
  };

  return (
    <div className="min-h-dvh w-full bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center px-4 py-5 sm:py-8 relative overflow-y-auto overflow-x-hidden">
      {/* Ambient cinematic glow */}
      <div className="pointer-events-none absolute -top-28 right-1/2 translate-x-1/2 w-[360px] h-[360px] rounded-full bg-rose-600/20 blur-[110px]" />
      <div className="pointer-events-none absolute -bottom-28 left-1/4 w-[300px] h-[300px] rounded-full bg-amber-500/10 blur-[110px]" />

      <div className="w-full max-w-md relative z-10 space-y-4 sm:space-y-5">
        {/* Logo & Hero */}
        <div className="text-center space-y-1.5 sm:space-y-2">
          <div className="inline-flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-rose-500 to-amber-500 shadow-lg shadow-rose-500/25 mb-0.5">
            <Film className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            سینما با هم
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-sm mx-auto">
            تماشای همزمان فیلم با زیرنویس فارسی، چت زنده بدون مزاحمت و هماهنگی لحظه‌ای روی موبایل و دسکتاپ
          </p>

          <div className="pt-1 flex justify-center">
            {onlineReady ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                اتصال آنلاین فعال (آماده بین دو گوشی)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/25">
                <Sparkles className="w-3.5 h-3.5" />
                حالت تست محلی (برای آنلاین شدن بین دو دستگاه، کلید Supabase لازم است)
              </span>
            )}
          </div>
        </div>

        {/* Main Card */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-3xl bg-zinc-900/90 border border-zinc-800/90 backdrop-blur-xl p-4 sm:p-6 shadow-2xl space-y-4"
        >
          {/* Role Selector Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-zinc-950 border border-zinc-800">
            <button
              type="button"
              onClick={() => {
                setActiveTab('host');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                activeTab === 'host'
                  ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-md shadow-rose-500/20'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <PlusCircle className="w-4 h-4" />
              ساخت اتاق (میزبان)
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('guest');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                activeTab === 'guest'
                  ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-md shadow-rose-500/20'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Users className="w-4 h-4" />
              ورود با کد (مهمان)
            </button>
          </div>

          {/* Display Name */}
          <div className="space-y-1.5">
            <label htmlFor="display-name-input" className="block text-xs font-medium text-zinc-300">
              نام شما در اتاق
            </label>
            <input
              id="display-name-input"
              type="text"
              maxLength={24}
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              placeholder="مثلاً: علی، سارا..."
              className="w-full h-11 sm:h-12 px-4 rounded-2xl bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition"
            />
          </div>

          {activeTab === 'host' ? (
            <>
              <div className="space-y-1.5">
                <label htmlFor="room-title-input" className="block text-xs font-medium text-zinc-300">
                  نام فیلم یا عنوان اتاق (اختیاری)
                </label>
                <input
                  id="room-title-input"
                  type="text"
                  maxLength={40}
                  value={roomTitle}
                  onChange={(e) => setRoomTitle(e.target.value)}
                  placeholder="مثلاً: شب فیلم Interstellar"
                  className="w-full h-11 sm:h-12 px-4 rounded-2xl bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition"
                />
              </div>

              <div className="rounded-2xl bg-zinc-950/80 border border-zinc-800 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-zinc-400">کد اختصاصی اتاق شما</div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-base sm:text-lg font-extrabold tracking-widest text-rose-400 font-mono">
                      {generatedCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGeneratedCode(generateRoomCode())}
                      className="w-7 h-7 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 flex items-center justify-center transition"
                      title="ساخت کد جدید"
                      aria-label="ساخت کد جدید"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:scale-95 text-xs font-medium text-zinc-100 transition shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      کپی شد
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      کپی لینک
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="join-code-input" className="block text-xs font-medium text-zinc-300">
                کد اتاق (یا لینک دعوت را باز کنید)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-zinc-500 absolute right-4 top-1/2 -translate-y-1/2" />
                <input
                  id="join-code-input"
                  type="text"
                  maxLength={10}
                  dir="ltr"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="A1B2C3"
                  className="w-full h-11 sm:h-12 pr-10 pl-4 rounded-2xl bg-zinc-950 border border-zinc-800 text-center text-base font-mono tracking-[0.25em] text-white placeholder:text-zinc-600 focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition uppercase"
                />
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-300"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full h-11 sm:h-12 rounded-2xl bg-gradient-to-r from-rose-600 to-amber-500 hover:from-rose-500 hover:to-amber-400 active:scale-[0.99] text-sm sm:text-base font-bold text-white shadow-lg shadow-rose-600/25 transition"
          >
            {activeTab === 'host' ? 'ساخت اتاق و ورود به سینما' : 'ورود به اتاق تماشا'}
          </button>
        </form>

        {/* Feature highlights */}
        <div className="grid grid-cols-3 gap-2 text-center text-[11px] text-zinc-400">
          <div className="rounded-2xl bg-zinc-900/50 border border-zinc-800/70 py-2.5 px-2">
            🎬 پخش همزمان دقیق
          </div>
          <div className="rounded-2xl bg-zinc-900/50 border border-zinc-800/70 py-2.5 px-2">
            💬 چت بی‌مزاحمت
          </div>
          <div className="rounded-2xl bg-zinc-900/50 border border-zinc-800/70 py-2.5 px-2">
            📝 زیرنویس حرفه‌ای
          </div>
        </div>

        <div className="text-center text-[10px] font-mono text-zinc-600 pt-1">
          سینما با هم • {APP_VERSION}
        </div>
      </div>
    </div>
  );
}
