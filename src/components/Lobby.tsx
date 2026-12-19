import {
  Check,
  Copy,
  Film,
  KeyRound,
  PlusCircle,
  RefreshCw,
  Sparkles,
  Subtitles,
  Ticket,
  Users,
  Wifi,
} from 'lucide-react';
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

const MARQUEE_ITEMS = [
  '🎬 پخش همزمان دقیق',
  '🖤 تم مشکی مطلق AMOLED',
  '📝 استخراج خودکار زیرنویس فارسی',
  '💬 چت زنده و ریپلای بدون مزاحمت',
  '📱 بزرگنمایی تمام‌صفحه عمودی و افقی',
  '⚡ همگام‌سازی خودکار اینترنت ضعیف',
];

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
    <div className="min-h-dvh w-full bg-black text-zinc-100 relative overflow-x-hidden overflow-y-auto flex flex-col">
      {/* === Cinematic Atmospheric Backdrop (Pure AMOLED #000000 + Volumetric Projector Beams) === */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        {/* Top projector light cones */}
        <div
          className="animate-beam-a absolute -top-40 right-[8%] w-[280px] sm:w-[420px] h-[720px] rounded-full blur-[95px]"
          style={{
            background:
              'linear-gradient(180deg, rgba(244,63,94,0.38) 0%, rgba(251,146,60,0.12) 45%, rgba(0,0,0,0) 85%)',
          }}
        />
        <div
          className="animate-beam-b absolute -top-36 left-[6%] w-[240px] sm:w-[360px] h-[640px] rounded-full blur-[100px]"
          style={{
            background:
              'linear-gradient(180deg, rgba(245,158,11,0.22) 0%, rgba(244,63,94,0.08) 50%, rgba(0,0,0,0) 85%)',
          }}
        />

        {/* Subtle radial spotlight grid */}
        <div
          className="absolute inset-0 opacity-[0.14]"
          style={{
            backgroundImage:
              'radial-gradient(rgba(255,255,255,0.28) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
            maskImage: 'radial-gradient(circle at 50% 30%, black 15%, transparent 72%)',
            WebkitMaskImage: 'radial-gradient(circle at 50% 30%, black 15%, transparent 72%)',
          }}
        />

        {/* Bottom cinema vignette glow */}
        <div className="absolute -bottom-32 left-1/2 -translate-x-1/2 w-[560px] h-[220px] rounded-full bg-rose-700/15 blur-[120px]" />
      </div>

      {/* === Top Cinema Header Bar === */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center shadow-lg shadow-rose-600/30">
            <Film className="w-5 h-5 text-white" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-extrabold tracking-tight text-white">سینما با هم</div>
            <div className="text-[10px] text-zinc-500 font-mono">AMOLED WATCH PARTY</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onlineReady ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] sm:text-[11px] font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 backdrop-blur-md">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <Wifi className="w-3 h-3 hidden sm:block" />
              سرور آنلاین فعال
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] sm:text-[11px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/25">
              <Sparkles className="w-3 h-3" />
              حالت تست محلی
            </span>
          )}
          <span className="px-2 py-1 rounded-full text-[10px] font-mono text-zinc-400 bg-zinc-950/90 border border-zinc-800/80">
            {APP_VERSION}
          </span>
        </div>
      </header>

      {/* === Main Hero Stage === */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-8 flex flex-col justify-center">
        <div className="grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] gap-6 lg:gap-10 items-center">
          {/* === Right Column (RTL): Creative Cinema Showcase & Live Sync Artwork === */}
          <div className="space-y-4 sm:space-y-6 text-center lg:text-right order-1">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.04] border border-white/10 text-[11px] text-rose-200 backdrop-blur-md">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.9)]" />
              سالن خصوصی دونفره — هر جا که باشید، در یک لحظه
            </div>

            <h1 className="text-3xl sm:text-5xl lg:text-[54px] font-black tracking-tight leading-[1.18] text-white">
              یک فیلم،{' '}
              <span className="bg-gradient-to-l from-amber-300 via-rose-400 to-rose-500 bg-clip-text text-transparent">
                دو صفحه
              </span>
              <br />
              دقیقاً در یک ثانیه!
            </h1>

            <p className="text-xs sm:text-sm lg:text-base text-zinc-400 leading-relaxed max-w-lg mx-auto lg:mx-0">
              لینک فیلم یا فایل خودتان را بگذارید، زیرنویس فارسی خودکار استخراج می‌شود و همراه با چت زنده، ریپلای و تم مشکی مطلق AMOLED با هم تماشا کنید.
            </p>

            {/* === Interactive Visual Artwork: Two Synced Cinema Screens Connected by Live Pulse === */}
            <div className="relative max-w-md mx-auto lg:mx-0 pt-2 pb-1">
              {/* Floating emoji reactions */}
              <span className="animate-float-slow pointer-events-none select-none absolute -top-1 left-6 z-20 text-lg sm:text-xl px-2 py-0.5 rounded-full bg-zinc-950/90 border border-white/10 shadow-lg">
                ❤️
              </span>
              <span className="animate-float-alt pointer-events-none select-none absolute -bottom-2 right-10 z-20 text-base sm:text-lg px-2 py-0.5 rounded-full bg-zinc-950/90 border border-white/10 shadow-lg">
                🍿
              </span>

              <div className="rounded-3xl p-[1px] bg-gradient-to-l from-rose-500/40 via-white/10 to-amber-400/35 shadow-2xl shadow-rose-950/30">
                <div className="rounded-[23px] bg-zinc-950/90 backdrop-blur-xl p-3.5 sm:p-4 relative overflow-hidden">
                  {/* Subtle top sheen */}
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-l from-transparent via-white/30 to-transparent" />

                  <div className="flex items-center justify-between gap-2.5 sm:gap-3">
                    {/* Screen A (Host) */}
                    <div className="flex-1 rounded-2xl bg-black border border-zinc-800/90 p-2 relative overflow-hidden">
                      <div className="aspect-video rounded-xl bg-gradient-to-br from-rose-950/80 via-zinc-950 to-amber-950/60 relative flex items-center justify-center overflow-hidden">
                        <div className="w-7 h-7 rounded-full bg-rose-500/20 border border-rose-400/40 flex items-center justify-center">
                          <div className="w-0 h-0 border-t-[4px] border-t-transparent border-b-[4px] border-b-transparent border-r-[7px] border-r-rose-300 mr-0.5" />
                        </div>
                        <span className="absolute bottom-1 inset-x-1.5 text-[8px] font-medium text-amber-200 bg-black/75 rounded px-1 py-0.5 text-center truncate">
                          «بیا فیلم رو شروع کنیم!»
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[9px] text-zinc-400 px-0.5">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          میزبان
                        </span>
                        <span className="font-mono text-zinc-500">12:48</span>
                      </div>
                    </div>

                    {/* Glowing Live Sync Bridge */}
                    <div className="flex flex-col items-center gap-1 shrink-0 w-10 sm:w-12">
                      <div className="w-full h-[3px] rounded-full bg-zinc-800 relative overflow-hidden">
                        <div className="animate-pulse-wave absolute inset-y-0 left-0 w-1/2 rounded-full bg-gradient-to-r from-transparent via-rose-400 to-amber-300" />
                      </div>
                      <span className="text-[8px] font-mono font-bold tracking-wider text-rose-300">
                        SYNC
                      </span>
                      <div className="w-full h-[3px] rounded-full bg-zinc-800 relative overflow-hidden">
                        <div
                          className="animate-pulse-wave absolute inset-y-0 left-0 w-1/2 rounded-full bg-gradient-to-r from-transparent via-amber-300 to-rose-400"
                          style={{ animationDelay: '0.8s' }}
                        />
                      </div>
                    </div>

                    {/* Screen B (Guest) */}
                    <div className="flex-1 rounded-2xl bg-black border border-zinc-800/90 p-2 relative overflow-hidden">
                      <div className="aspect-video rounded-xl bg-gradient-to-br from-rose-950/80 via-zinc-950 to-amber-950/60 relative flex items-center justify-center overflow-hidden">
                        <div className="w-7 h-7 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
                          <div className="w-0 h-0 border-t-[4px] border-t-transparent border-b-[4px] border-b-transparent border-r-[7px] border-r-amber-200 mr-0.5" />
                        </div>
                        <span className="absolute bottom-1 inset-x-1.5 text-[8px] font-medium text-amber-200 bg-black/75 rounded px-1 py-0.5 text-center truncate">
                          «بیا فیلم رو شروع کنیم!»
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[9px] text-zinc-400 px-0.5">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          مهمان
                        </span>
                        <span className="font-mono text-zinc-500">12:48</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Feature Pills */}
            <div className="hidden sm:flex flex-wrap items-center justify-center lg:justify-start gap-2 text-[11px] text-zinc-300 pt-1">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-950/90 border border-zinc-800/90">
                <Subtitles className="w-3.5 h-3.5 text-amber-400" />
                استخراج زیرنویس فارسی
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-950/90 border border-zinc-800/90">
                <Sparkles className="w-3.5 h-3.5 text-rose-400" />
                مکث خودکار اینترنت ضعیف
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-950/90 border border-zinc-800/90">
                <Ticket className="w-3.5 h-3.5 text-emerald-400" />
                بدون ثبت‌نام
              </span>
            </div>
          </div>

          {/* === Left Column (RTL): Luxury VIP Cinema Ticket Form Card === */}
          <div className="w-full max-w-md mx-auto lg:mr-auto lg:ml-0 order-2">
            <div className="relative rounded-[30px] p-[1px] bg-gradient-to-br from-rose-500/60 via-zinc-700/40 to-amber-400/50 shadow-[0_24px_80px_-20px_rgba(244,63,94,0.35)]">
              <form
                onSubmit={handleSubmit}
                noValidate
                className="relative rounded-[29px] bg-[#070709]/95 backdrop-blur-2xl overflow-hidden"
              >
                {/* Animated subtle holographic light sweep */}
                <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[29px]">
                  <div className="animate-shimmer absolute -inset-y-8 w-24 bg-gradient-to-r from-transparent via-white/[0.045] to-transparent" />
                </div>

                {/* Ticket Top Stub Header */}
                <div className="px-5 pt-4 pb-3 flex items-center justify-between border-b border-dashed border-zinc-800 relative">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-rose-500/20 to-amber-500/20 border border-rose-500/30 flex items-center justify-center">
                      <Ticket className="w-4 h-4 text-rose-300" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">بلیت ورود به سالن</div>
                      <div className="text-[10px] font-mono text-zinc-500">VIP PASS • 2 SEATS</div>
                    </div>
                  </div>
                  <div className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-amber-300">
                    {activeTab === 'host' ? generatedCode : joinCode || '------'}
                  </div>

                  {/* Semicircular Ticket Cutout Notches */}
                  <div className="pointer-events-none absolute -bottom-2.5 -right-2.5 w-5 h-5 rounded-full bg-black border-l border-rose-500/30" />
                  <div className="pointer-events-none absolute -bottom-2.5 -left-2.5 w-5 h-5 rounded-full bg-black border-r border-amber-400/30" />
                </div>

                {/* Ticket Body */}
                <div className="p-5 sm:p-6 space-y-4 relative z-10">
                  {/* Role Selector Tabs */}
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-black border border-zinc-800/90">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('host');
                        setError('');
                      }}
                      className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                        activeTab === 'host'
                          ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-lg shadow-rose-600/25'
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
                          ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-lg shadow-rose-600/25'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Users className="w-4 h-4" />
                      ورود با کد (مهمان)
                    </button>
                  </div>

                  {/* Display Name */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="display-name-input"
                      className="block text-xs font-medium text-zinc-300"
                    >
                      نام شما در اتاق
                    </label>
                    <input
                      id="display-name-input"
                      type="text"
                      maxLength={24}
                      value={userName}
                      onChange={(e) => setUserName(e.target.value)}
                      placeholder="مثلاً: علی، سارا..."
                      className="w-full h-11 sm:h-12 px-4 rounded-2xl bg-black border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition"
                    />
                  </div>

                  {activeTab === 'host' ? (
                    <>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="room-title-input"
                          className="block text-xs font-medium text-zinc-300"
                        >
                          نام فیلم یا عنوان اتاق (اختیاری)
                        </label>
                        <input
                          id="room-title-input"
                          type="text"
                          maxLength={40}
                          value={roomTitle}
                          onChange={(e) => setRoomTitle(e.target.value)}
                          placeholder="مثلاً: شب فیلم Interstellar"
                          className="w-full h-11 sm:h-12 px-4 rounded-2xl bg-black border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition"
                        />
                      </div>

                      <div className="rounded-2xl bg-black border border-zinc-800/90 p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] text-zinc-500">کد اختصاصی اتاق شما</div>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-base sm:text-lg font-extrabold tracking-[0.18em] bg-gradient-to-l from-amber-300 to-rose-400 bg-clip-text text-transparent font-mono">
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
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/70 active:scale-95 text-xs font-medium text-zinc-100 transition shrink-0"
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
                      <label
                        htmlFor="join-code-input"
                        className="block text-xs font-medium text-zinc-300"
                      >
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
                          className="w-full h-11 sm:h-12 pr-10 pl-4 rounded-2xl bg-black border border-zinc-800 text-center text-base font-mono tracking-[0.25em] text-white placeholder:text-zinc-700 focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition uppercase"
                        />
                      </div>
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full h-12 rounded-2xl bg-gradient-to-l from-amber-500 via-rose-500 to-rose-600 hover:brightness-110 active:scale-[0.98] text-sm sm:text-base font-extrabold text-white shadow-xl shadow-rose-600/30 transition cursor-pointer"
                  >
                    {activeTab === 'host' ? 'ساخت اتاق و ورود به سینما' : 'ورود به اتاق تماشا'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </main>

      {/* === Bottom Film-Strip Marquee Ticker === */}
      <footer className="relative z-10 w-full border-t border-zinc-900/90 bg-black/80 backdrop-blur-md overflow-hidden py-2.5 mt-2">
        <div className="flex w-max animate-marquee-rtl gap-8 text-[11px] text-zinc-400 whitespace-nowrap">
          {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, idx) => (
            <span key={`${item}-${idx}`} className="inline-flex items-center gap-2">
              {item}
              <span className="text-zinc-700">✦</span>
            </span>
          ))}
        </div>
      </footer>
    </div>
  );
}
