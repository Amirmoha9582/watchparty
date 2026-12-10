import Hls from 'hls.js';
import {
  Bell,
  BellOff,
  Captions,
  Film,
  Maximize2,
  MessageCircle,
  Minimize2,
  Pause,
  Play,
  RotateCw,
  Settings2,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { findActiveCue } from '../lib/subtitles';
import { formatTime } from '../lib/utils';
import type {
  ChatMessage,
  PlaybackPayload,
  SubtitleCue,
  SubtitleSettings,
  VideoFitMode,
  VideoSource,
} from '../types/room';
import { ChatPanel } from './ChatPanel';

export interface VideoPlayerHandle {
  applyRemotePlayback: (payload: PlaybackPayload) => void;
  getPlaybackSnapshot: () => { isPlaying: boolean; currentTime: number };
}

interface FloatingToast {
  id: string;
  senderName: string;
  text: string;
  kind: 'chat' | 'emoji';
}

interface VideoPlayerProps {
  source: VideoSource | null;
  localObjectUrl: string | null;
  cues: SubtitleCue[];
  subtitleSettings: SubtitleSettings;
  messages: ChatMessage[];
  selfId: string;
  remoteActionNotice: string | null;
  onLocalPlaybackAction: (
    action: 'play' | 'pause' | 'seek',
    isPlaying: boolean,
    currentTime: number,
  ) => void;
  onVideoReadyChange: (ready: boolean) => void;
  onOpenSourceModal: () => void;
  onOpenSubtitleModal: () => void;
  onSendChat: (text: string, kind: 'chat' | 'emoji') => void;
}

const FIT_MODES: { mode: VideoFitMode; label: string }[] = [
  { mode: 'contain', label: 'کامل' },
  { mode: 'cover', label: 'پرکردن' },
  { mode: 'zoom125', label: '۱.۲۵×' },
  { mode: 'zoom150', label: '۱.۵×' },
  { mode: 'zoom175', label: '۱.۷۵×' },
];

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(function VideoPlayer(
  {
    source,
    localObjectUrl,
    cues,
    subtitleSettings,
    messages,
    selfId,
    remoteActionNotice,
    onLocalPlaybackAction,
    onVideoReadyChange,
    onOpenSourceModal,
    onOpenSubtitleModal,
    onSendChat,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const controlsTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' | 'center' }>({
    time: 0,
    side: 'center',
  });
  const isSeekingRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [fitIndex, setFitIndex] = useState(0);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isTheaterFullscreen, setIsTheaterFullscreen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toastsEnabled, setToastsEnabled] = useState(true);
  const [toasts, setToasts] = useState<FloatingToast[]>([]);
  const [unreadInFullscreen, setUnreadInFullscreen] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [seekFeedback, setSeekFeedback] = useState<string | null>(null);
  const [isLandscapeViewport, setIsLandscapeViewport] = useState(false);

  const prevMsgCountRef = useRef(messages.length);
  const isImmersive = isNativeFullscreen || isTheaterFullscreen;
  const activeFit = FIT_MODES[fitIndex];

  // Track mobile landscape viewport automatically
  useEffect(() => {
    const check = () => {
      const landscape = window.innerWidth > window.innerHeight && window.innerHeight < 560;
      setIsLandscapeViewport(landscape);
      if (!landscape && !document.fullscreenElement) {
        setUnreadInFullscreen(0);
        setDrawerOpen(false);
      }
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Track native fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsNativeFullscreen(active);
      if (!active) {
        setDrawerOpen(false);
        setUnreadInFullscreen(0);
        try {
          screen.orientation?.unlock?.();
        } catch {
          // Ignore unsupported orientation unlock
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Show subtle non-intrusive floating toast when partner sends message in immersive/landscape mode
  useEffect(() => {
    if (messages.length <= prevMsgCountRef.current) {
      prevMsgCountRef.current = messages.length;
      return;
    }

    const newlyAdded = messages.slice(prevMsgCountRef.current);
    prevMsgCountRef.current = messages.length;

    const incoming = newlyAdded.filter(
      (m) => m.senderId !== selfId && m.kind !== 'system',
    );
    if (incoming.length === 0) return;

    if ((isImmersive || isLandscapeViewport) && !drawerOpen) {
      setUnreadInFullscreen((n) => n + incoming.length);
    }

    if ((isImmersive || isLandscapeViewport) && toastsEnabled && !drawerOpen) {
      const addedToasts: FloatingToast[] = incoming.map((m) => ({
        id: m.id,
        senderName: m.senderName,
        text: m.text,
        kind: m.kind === 'emoji' ? 'emoji' : 'chat',
      }));

      setToasts((prev) => [...prev, ...addedToasts].slice(-2));

      addedToasts.forEach((toast) => {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== toast.id));
        }, 4500);
      });
    }
  }, [messages, selfId, isImmersive, isLandscapeViewport, toastsEnabled, drawerOpen]);

  // Attach video source (MP4/WebM or HLS .m3u8 or local Blob URL)
  const resolvedSrc = useMemo(() => {
    if (source?.mode === 'local') return localObjectUrl;
    if (source?.mode === 'url') return source.url || null;
    return null;
  }, [source, localObjectUrl]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setVideoError(null);
    setAutoplayBlocked(false);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    onVideoReadyChange(false);

    if (!resolvedSrc) {
      video.removeAttribute('src');
      video.load();
      return;
    }

    const isHls = resolvedSrc.toLowerCase().includes('.m3u8');
    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(resolvedSrc);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setVideoError('خطا در پخش استریم HLS. لینک یا دسترسی CORS سرور را بررسی کنید.');
        }
      });
    } else {
      video.src = resolvedSrc;
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [resolvedSrc, onVideoReadyChange]);

  // Auto-hide controls while playing
  const scheduleControlsHide = useCallback(() => {
    if (controlsTimerRef.current !== null) {
      clearTimeout(controlsTimerRef.current);
    }
    setShowControls(true);
    if (isPlaying) {
      controlsTimerRef.current = window.setTimeout(() => {
        setShowControls(false);
      }, 3400);
    }
  }, [isPlaying]);

  useEffect(() => {
    if (!isPlaying) {
      if (controlsTimerRef.current !== null) {
        clearTimeout(controlsTimerRef.current);
      }
    } else {
      const timer = window.setTimeout(() => {
        setShowControls(false);
      }, 3400);
      controlsTimerRef.current = timer;
      return () => clearTimeout(timer);
    }
  }, [isPlaying]);

  // Imperative sync API for RoomView
  useImperativeHandle(
    ref,
    () => ({
      applyRemotePlayback(payload: PlaybackPayload) {
        const video = videoRef.current;
        if (!video) return;

        // Compensate network latency slightly if currently playing
        const elapsedSec = payload.isPlaying
          ? Math.max(0, (Date.now() - payload.sentAt) / 1000)
          : 0;
        const targetTime = payload.currentTime + (elapsedSec < 5 ? elapsedSec : 0);

        const drift = Math.abs(video.currentTime - targetTime);
        if (payload.action === 'seek' || drift > 1.1) {
          video.currentTime = targetTime;
          setCurrentTime(targetTime);
        }

        if (payload.isPlaying) {
          video
            .play()
            .then(() => {
              setAutoplayBlocked(false);
              setIsPlaying(true);
            })
            .catch(() => {
              setAutoplayBlocked(true);
              setIsPlaying(false);
            });
        } else {
          video.pause();
          setIsPlaying(false);
        }
      },
      getPlaybackSnapshot() {
        const video = videoRef.current;
        return {
          isPlaying: Boolean(video && !video.paused),
          currentTime: video?.currentTime ?? 0,
        };
      },
    }),
    [],
  );

  const handleTogglePlay = () => {
    const video = videoRef.current;
    if (!video || !resolvedSrc) return;
    setAutoplayBlocked(false);

    if (video.paused) {
      video
        .play()
        .then(() => {
          setIsPlaying(true);
          onLocalPlaybackAction('play', true, video.currentTime);
        })
        .catch(() => {
          setAutoplayBlocked(true);
        });
    } else {
      video.pause();
      setIsPlaying(false);
      onLocalPlaybackAction('pause', false, video.currentTime);
    }
    scheduleControlsHide();
  };

  const handleSeekBy = (delta: number) => {
    const video = videoRef.current;
    if (!video || !resolvedSrc) return;
    const next = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + delta));
    video.currentTime = next;
    setCurrentTime(next);
    setSeekFeedback(delta > 0 ? `+${delta} ثانیه` : `${delta} ثانیه`);
    window.setTimeout(() => setSeekFeedback(null), 900);
    onLocalPlaybackAction('seek', !video.paused, next);
    scheduleControlsHide();
  };

  const handleRangeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    setCurrentTime(next);
    if (videoRef.current) {
      videoRef.current.currentTime = next;
    }
  };

  const handleRangeCommit = () => {
    isSeekingRef.current = false;
    const video = videoRef.current;
    if (!video || !resolvedSrc) return;
    onLocalPlaybackAction('seek', !video.paused, video.currentTime);
    scheduleControlsHide();
  };

  const handleToggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
    scheduleControlsHide();
  };

  const handleCycleFit = () => {
    setFitIndex((i) => (i + 1) % FIT_MODES.length);
    scheduleControlsHide();
  };

  const handleToggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;

    if (isNativeFullscreen) {
      try {
        await document.exitFullscreen();
      } catch {
        setIsNativeFullscreen(false);
      }
      setIsTheaterFullscreen(false);
      return;
    }

    if (isTheaterFullscreen) {
      setIsTheaterFullscreen(false);
      setDrawerOpen(false);
      setUnreadInFullscreen(0);
      try {
        screen.orientation?.unlock?.();
      } catch {
        // Ignore
      }
      return;
    }

    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else {
        setIsTheaterFullscreen(true);
      }
      // Attempt landscape orientation lock on mobile browsers that allow it
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        await orientation?.lock?.('landscape');
      } catch {
        // iOS & desktop browsers ignore orientation lock safely
      }
    } catch {
      // Fallback to Theater Fullscreen (works cleanly on iOS Safari)
      setIsTheaterFullscreen(true);
    }
  };

  // Double-tap left/right on mobile to skip -10s / +10s
  const handleStageTap = (e: React.MouseEvent<HTMLElement>) => {
    if (!resolvedSrc) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const side: 'left' | 'right' | 'center' =
      relX < 0.28 ? 'left' : relX > 0.72 ? 'right' : 'center';

    const now = Date.now();
    if (
      side !== 'center' &&
      lastTapRef.current.side === side &&
      now - lastTapRef.current.time < 300
    ) {
      // Note: In RTL/LTR physical left = -10s (rewind), physical right = +10s (forward)
      handleSeekBy(side === 'right' ? 10 : -10);
      lastTapRef.current = { time: 0, side: 'center' };
      return;
    }

    lastTapRef.current = { time: now, side };
    if (showControls) {
      setShowControls(false);
    } else {
      scheduleControlsHide();
    }
  };

  const activeCue = useMemo(() => {
    if (!subtitleSettings.enabled || cues.length === 0) return null;
    return findActiveCue(cues, currentTime, subtitleSettings.offsetSeconds);
  }, [cues, currentTime, subtitleSettings.enabled, subtitleSettings.offsetSeconds]);

  const videoTransformClass = useMemo(() => {
    switch (activeFit.mode) {
      case 'cover':
        return 'object-cover scale-100';
      case 'zoom125':
        return 'object-contain scale-125';
      case 'zoom150':
        return 'object-contain scale-150';
      case 'zoom175':
        return 'object-contain scale-[1.75]';
      default:
        return 'object-contain scale-100';
    }
  }, [activeFit.mode]);

  return (
    <div
      ref={containerRef}
      className={
        isTheaterFullscreen
          ? 'fixed inset-0 z-40 bg-black flex items-center justify-center select-none overflow-hidden'
          : isNativeFullscreen
            ? 'w-full h-full bg-black flex items-center justify-center select-none overflow-hidden relative'
            : 'w-full aspect-video lg:aspect-auto lg:h-full bg-black relative select-none overflow-hidden'
      }
    >
      {/* Video Element */}
      <video
        ref={videoRef}
        playsInline
        preload="metadata"
        onClick={handleStageTap}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          onVideoReadyChange(true);
        }}
        onTimeUpdate={(e) => {
          if (!isSeekingRef.current) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => {
          if (resolvedSrc) {
            setVideoError(
              'پخش این فایل ویدیو در مرورگر ممکن نشد (ممکن است فرمت صدا/تصویر پشتیبانی نشود یا لینک منقضی/بسته باشد).',
            );
          }
        }}
        className={`w-full h-full transition-transform duration-200 ${videoTransformClass}`}
      />

      {/* Empty State when no video selected yet */}
      {!resolvedSrc && (
        <div className="absolute inset-0 z-20 bg-gradient-to-b from-zinc-900/95 to-zinc-950 flex flex-col items-center justify-center p-3 sm:p-5 text-center gap-2 sm:gap-3">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center border border-rose-500/20 shrink-0">
            <Film className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="space-y-0.5 sm:space-y-1 max-w-sm">
            <p className="text-xs sm:text-base font-bold text-white">
              هنوز فیلمی انتخاب نشده است
            </p>
            <p className="text-[11px] sm:text-xs text-zinc-400 leading-relaxed line-clamp-2">
              {source?.mode === 'local'
                ? `میزبان فایل «${source.fileName || 'محلی'}» را انتخاب کرده؛ شما هم همین فایل را انتخاب کنید.`
                : 'لینک مستقیم فیلم را وارد کنید یا فایل دانلودشده را از حافظه دستگاه انتخاب کنید.'}
            </p>
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={onOpenSourceModal}
              className="px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs sm:text-sm font-bold text-white shadow-lg shadow-rose-600/20 transition"
            >
              انتخاب فیلم برای پخش
            </button>
            <button
              type="button"
              onClick={onOpenSubtitleModal}
              className="px-3 py-2 sm:py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs sm:text-sm font-medium text-zinc-200 flex items-center gap-1.5 transition"
            >
              <Captions className="w-4 h-4 text-amber-400" />
              <span>زیرنویس</span>
            </button>
          </div>
        </div>
      )}

      {/* Video Error Banner */}
      {videoError && (
        <div className="absolute inset-0 z-20 bg-black/85 flex flex-col items-center justify-center p-5 text-center gap-3">
          <p className="text-xs sm:text-sm text-rose-300 max-w-md leading-relaxed">
            {videoError}
          </p>
          <button
            type="button"
            onClick={onOpenSourceModal}
            className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white"
          >
            تغییر منبع فیلم
          </button>
        </div>
      )}

      {/* Autoplay Blocked Tap Overlay */}
      {autoplayBlocked && resolvedSrc && (
        <button
          type="button"
          onClick={handleTogglePlay}
          className="absolute inset-0 z-20 bg-black/60 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-white"
        >
          <div className="w-14 h-14 rounded-full bg-rose-600 flex items-center justify-center shadow-xl">
            <Play className="w-7 h-7 fill-current mr-0.5" />
          </div>
          <span className="text-xs sm:text-sm font-semibold px-4 py-1.5 rounded-full bg-black/70">
            برای شروع پخش همزمان و صدا ضربه بزنید
          </span>
        </button>
      )}

      {/* Double-tap Seek Feedback */}
      {seekFeedback && (
        <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 px-4 py-2 rounded-full bg-black/75 border border-white/15 text-xs sm:text-sm font-bold text-white">
          {seekFeedback}
        </div>
      )}

      {/* Partner Playback Action Notice */}
      {remoteActionNotice && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full bg-zinc-900/85 border border-white/10 backdrop-blur-md text-[11px] sm:text-xs text-zinc-100 shadow-lg animate-toast-in">
          {remoteActionNotice}
        </div>
      )}

      {/* Non-Intrusive Floating Chat Toasts (Only in Fullscreen / Landscape) */}
      {(isImmersive || isLandscapeViewport) && toasts.length > 0 && !drawerOpen && (
        <div className="pointer-events-none absolute top-3 left-3 z-20 flex flex-col items-start gap-1.5 max-w-[260px]">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="animate-toast-in rounded-2xl bg-zinc-950/75 border border-white/15 backdrop-blur-md px-3 py-1.5 shadow-xl text-right"
            >
              <span className="text-[10px] font-bold text-rose-400 ml-1.5">
                {toast.senderName}:
              </span>
              <span
                className={
                  toast.kind === 'emoji'
                    ? 'text-xl align-middle'
                    : 'text-xs text-zinc-100 line-clamp-2'
                }
              >
                {toast.text}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Custom Persian Softsub Overlay */}
      {activeCue && (
        <div
          style={{
            bottom: `${subtitleSettings.bottomOffset + (resolvedSrc && (showControls || !isPlaying) ? 58 : 0)}px`,
          }}
          className="pointer-events-none absolute inset-x-3 z-10 flex justify-center transition-all duration-150"
        >
          <div
            dir={subtitleSettings.rtl ? 'rtl' : 'ltr'}
            style={{
              fontSize: `${isImmersive ? subtitleSettings.fontSize + 3 : subtitleSettings.fontSize}px`,
              color: subtitleSettings.color,
              backgroundColor: `rgba(0, 0, 0, ${subtitleSettings.bgOpacity})`,
              textShadow:
                subtitleSettings.bgOpacity < 0.2
                  ? '0 2px 6px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,1)'
                  : 'none',
            }}
            className="max-w-[92%] px-3 py-1 rounded-lg font-medium leading-snug text-center whitespace-pre-line"
          >
            {activeCue.text}
          </div>
        </div>
      )}

      {/* Custom Touch-Friendly Controls Overlay */}
      {resolvedSrc && (
      <div
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/60 to-transparent pt-6 sm:pt-10 pb-2 px-2.5 sm:px-3 transition-opacity duration-200 ${
          showControls || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Seek Bar */}
        <div className="flex items-center gap-2 mb-2" dir="ltr">
          <span className="text-[10px] sm:text-xs font-mono text-zinc-200 min-w-[42px]">
            {formatTime(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.5}
            value={Math.min(currentTime, duration || 100)}
            disabled={!resolvedSrc}
            onMouseDown={() => {
              isSeekingRef.current = true;
            }}
            onTouchStart={() => {
              isSeekingRef.current = true;
            }}
            onChange={handleRangeChange}
            onMouseUp={handleRangeCommit}
            onTouchEnd={handleRangeCommit}
            className="flex-1 h-1.5 accent-rose-500 cursor-pointer"
          />
          <span className="text-[10px] sm:text-xs font-mono text-zinc-400 min-w-[42px] text-right">
            {formatTime(duration)}
          </span>
        </div>

        {/* Action Buttons Row */}
        <div className="flex items-center justify-between gap-1.5">
          {/* Right group in RTL: Play/Pause, -10/+10, Mute */}
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={!resolvedSrc}
              className="w-9 h-9 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white flex items-center justify-center transition active:scale-95"
              title={isPlaying ? 'توقف' : 'پخش'}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current mr-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSeekBy(-10)}
              disabled={!resolvedSrc}
              className="px-2 h-8 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-[11px] font-mono text-white transition"
              title="۱۰ ثانیه عقب"
            >
              -10s
            </button>

            <button
              type="button"
              onClick={() => handleSeekBy(10)}
              disabled={!resolvedSrc}
              className="px-2 h-8 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-[11px] font-mono text-white transition"
              title="۱۰ ثانیه جلو"
            >
              +10s
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 flex items-center justify-center transition"
              title={isMuted ? 'وصل صدا' : 'بی‌صدا'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>

          {/* Left group in RTL: Source, Subtitle, Zoom, Toast Toggle, Chat Drawer, Fullscreen/Rotate */}
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={onOpenSourceModal}
              className="h-8 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-zinc-100 flex items-center gap-1 transition"
              title="تغییر منبع فیلم"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">فیلم</span>
            </button>

            <button
              type="button"
              onClick={onOpenSubtitleModal}
              className={`h-8 px-2 rounded-lg text-[11px] flex items-center gap-1 transition ${
                cues.length > 0 && subtitleSettings.enabled
                  ? 'bg-amber-500/25 text-amber-300 border border-amber-400/30'
                  : 'bg-white/10 hover:bg-white/20 text-zinc-100'
              }`}
              title="تنظیمات زیرنویس"
            >
              <Captions className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">زیرنویس</span>
            </button>

            <button
              type="button"
              onClick={handleCycleFit}
              className="h-8 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-zinc-100 flex items-center gap-1 transition"
              title="بزرگنمایی و نسبت تصویر"
            >
              <ZoomIn className="w-3.5 h-3.5" />
              <span>{activeFit.label}</span>
            </button>

            {(isImmersive || isLandscapeViewport) && (
              <>
                <button
                  type="button"
                  onClick={() => setToastsEnabled((v) => !v)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition ${
                    toastsEnabled
                      ? 'bg-white/10 hover:bg-white/20 text-zinc-100'
                      : 'bg-rose-500/25 text-rose-300'
                  }`}
                  title={toastsEnabled ? 'مخفی‌کردن پیام‌های شناور' : 'نمایش پیام‌های شناور'}
                >
                  {toastsEnabled ? (
                    <Bell className="w-3.5 h-3.5" />
                  ) : (
                    <BellOff className="w-3.5 h-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen((v) => !v);
                    setUnreadInFullscreen(0);
                  }}
                  className="relative w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition"
                  title="باز کردن چت"
                >
                  <MessageCircle className="w-4 h-4" />
                  {unreadInFullscreen > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-[10px] font-bold flex items-center justify-center">
                      {unreadInFullscreen}
                    </span>
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="h-8 px-2 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center gap-1 transition"
              title={isImmersive ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه و چرخش'}
            >
              {isImmersive ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <>
                  <RotateCw className="w-3.5 h-3.5 sm:hidden" />
                  <Maximize2 className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
      )}

      {/* Landscape / Fullscreen Slide-over Translucent Chat Drawer */}
      {(isImmersive || isLandscapeViewport) && drawerOpen && (
        <div className="absolute inset-y-0 left-0 z-30 w-[82vw] max-w-[330px] border-r border-white/10 shadow-2xl flex flex-col">
          <div className="px-3 py-2.5 bg-zinc-950/90 border-b border-white/10 flex items-center justify-between">
            <span className="text-xs font-bold text-white">چت زنده اتاق</span>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-zinc-800 text-zinc-200"
            >
              بستن
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <ChatPanel
              messages={messages}
              selfId={selfId}
              onSendMessage={onSendChat}
              translucent
            />
          </div>
        </div>
      )}
    </div>
  );
});
