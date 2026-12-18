import Hls from 'hls.js';
import {
  Bell,
  BellOff,
  Captions,
  Film,
  Loader2,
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
  ChatMessageReply,
  EmbeddedTrackInfo,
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
  roomTitle: string;
  isHost: boolean;
  source: VideoSource | null;
  localObjectUrl: string | null;
  cues: SubtitleCue[];
  subtitleSettings: SubtitleSettings;
  selectedNativeTrackIndex: number | null;
  extractingLabel: string | null;
  messages: ChatMessage[];
  selfId: string;
  remoteActionNotice: string | null;
  onLocalPlaybackAction: (
    action: 'play' | 'pause' | 'seek' | 'heartbeat' | 'buffer_wait' | 'buffer_ready',
    isPlaying: boolean,
    currentTime: number,
  ) => void;
  onVideoReadyChange: (ready: boolean) => void;
  onNativeTracksChange: (tracks: EmbeddedTrackInfo[]) => void;
  onOpenSourceModal: () => void;
  onOpenSubtitleModal: () => void;
  onToggleSubtitles: () => void;
  onSendChat: (text: string, kind: 'chat' | 'emoji', replyTo?: ChatMessageReply) => void;
}

const FIT_MODES: { mode: VideoFitMode; label: string; notice: string }[] = [
  { mode: 'contain', label: 'کامل', notice: 'نمایش کامل کادر' },
  { mode: 'cover', label: 'پرکردن', notice: 'پر کردن صفحه' },
  { mode: 'zoom125', label: '۱.۲۵×', notice: 'بزرگنمایی ۱.۲۵×' },
  { mode: 'zoom150', label: '۱.۵×', notice: 'بزرگنمایی ۱.۵×' },
  { mode: 'zoom175', label: '۱.۷۵×', notice: 'بزرگنمایی ۱.۷۵×' },
];

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(function VideoPlayer(
  {
    roomTitle,
    isHost,
    source,
    localObjectUrl,
    cues,
    subtitleSettings,
    selectedNativeTrackIndex,
    extractingLabel,
    messages,
    selfId,
    remoteActionNotice,
    onLocalPlaybackAction,
    onVideoReadyChange,
    onNativeTracksChange,
    onOpenSourceModal,
    onOpenSubtitleModal,
    onToggleSubtitles,
    onSendChat,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const controlsTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' | 'center' }>({
    time: 0,
    side: 'center',
  });
  const isSeekingRef = useRef(false);
  const bufferEmitTimerRef = useRef<number | null>(null);
  const emittedBufferWaitRef = useRef(false);
  const pausedByPartnerBufferRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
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
  const [centerFeedback, setCenterFeedback] = useState<string | null>(null);
  const [isLandscapeViewport, setIsLandscapeViewport] = useState(false);
  const [nativeCueText, setNativeCueText] = useState<string | null>(null);

  const prevMsgCountRef = useRef(messages.length);
  const isImmersive = isNativeFullscreen || isTheaterFullscreen;
  const activeFit = FIT_MODES[fitIndex];

  const triggerCenterFeedback = useCallback((label: string) => {
    setCenterFeedback(label);
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setCenterFeedback(null);
    }, 1000);
  }, []);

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
    setIsBuffering(false);
    setNativeCueText(null);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    onVideoReadyChange(false);
    onNativeTracksChange([]);

    if (!resolvedSrc) {
      video.removeAttribute('src');
      video.load();
      return;
    }

    const reportNativeTracks = () => {
      const list: EmbeddedTrackInfo[] = [];
      const tracks = video.textTracks;
      if (tracks) {
        for (let i = 0; i < tracks.length; i++) {
          const t = tracks[i];
          if (t.kind === 'subtitles' || t.kind === 'captions') {
            list.push({
              id: `native-${i}`,
              source: 'native',
              index: i,
              label: t.label || `زیرنویس داخلی ${i + 1}`,
              language: t.language || 'und',
            });
          }
        }
      }
      onNativeTracksChange(list);
    };

    const isHls = resolvedSrc.toLowerCase().includes('.m3u8');
    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(resolvedSrc);
      hls.attachMedia(video);
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
        const list: EmbeddedTrackInfo[] = (data.subtitleTracks || []).map((t, idx) => ({
          id: `native-${idx}`,
          source: 'native',
          index: idx,
          label: t.name || t.lang || `زیرنویس داخلی ${idx + 1}`,
          language: t.lang || 'und',
        }));
        if (list.length > 0) {
          onNativeTracksChange(list);
        }
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setVideoError('خطا در پخش استریم HLS. لینک یا دسترسی CORS سرور را بررسی کنید.');
        }
      });
    } else {
      video.src = resolvedSrc;
    }

    const tracksObj = video.textTracks;
    tracksObj?.addEventListener?.('addtrack', reportNativeTracks);
    video.addEventListener('loadedmetadata', reportNativeTracks);

    return () => {
      tracksObj?.removeEventListener?.('addtrack', reportNativeTracks);
      video.removeEventListener('loadedmetadata', reportNativeTracks);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [resolvedSrc, onVideoReadyChange, onNativeTracksChange]);

  // Sync selected native / HLS subtitle track & listen for active cues
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (hlsRef.current) {
      hlsRef.current.subtitleTrack =
        selectedNativeTrackIndex !== null && subtitleSettings.enabled
          ? selectedNativeTrackIndex
          : -1;
    }

    const tracks = video.textTracks;
    if (!tracks || tracks.length === 0) {
      setNativeCueText(null);
      return;
    }

    let activeTrack: TextTrack | null = null;
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      if (
        selectedNativeTrackIndex !== null &&
        i === selectedNativeTrackIndex &&
        subtitleSettings.enabled &&
        cues.length === 0
      ) {
        t.mode = 'hidden';
        activeTrack = t;
      } else {
        t.mode = 'disabled';
      }
    }

    const readActiveCues = () => {
      if (!activeTrack || !activeTrack.activeCues || activeTrack.activeCues.length === 0) {
        setNativeCueText(null);
        return;
      }
      const lines: string[] = [];
      for (let i = 0; i < activeTrack.activeCues.length; i++) {
        const cue = activeTrack.activeCues[i] as VTTCue;
        if (cue?.text) {
          lines.push(cue.text.replace(/<[^>]+>/g, '').trim());
        }
      }
      setNativeCueText(lines.filter(Boolean).join('\n') || null);
    };

    readActiveCues();
    if (activeTrack) {
      activeTrack.addEventListener('cuechange', readActiveCues);
      return () => {
        activeTrack?.removeEventListener('cuechange', readActiveCues);
      };
    }
  }, [selectedNativeTrackIndex, subtitleSettings.enabled, cues.length, resolvedSrc]);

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

        if (payload.action === 'buffer_wait') {
          if (!video.paused) {
            pausedByPartnerBufferRef.current = true;
            video.pause();
            setIsPlaying(false);
          }
          return;
        }

        if (payload.action === 'buffer_ready') {
          if (pausedByPartnerBufferRef.current) {
            pausedByPartnerBufferRef.current = false;
            if (Math.abs(video.currentTime - payload.currentTime) > 1.0) {
              video.currentTime = payload.currentTime;
              setCurrentTime(payload.currentTime);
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
                });
            }
          }
          return;
        }

        const elapsedSec = payload.isPlaying
          ? Math.max(0, (Date.now() - payload.sentAt) / 1000)
          : 0;
        const targetTime = payload.currentTime + (elapsedSec < 5 ? elapsedSec : 0);

        if (payload.action === 'heartbeat') {
          // Silent drift correction only when playing, not buffering, and drift > 2.5s
          if (
            !video.paused &&
            !isSeekingRef.current &&
            Math.abs(video.currentTime - targetTime) > 2.5
          ) {
            video.currentTime = targetTime;
            setCurrentTime(targetTime);
          }
          return;
        }

        pausedByPartnerBufferRef.current = false;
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

  // Host sends silent drift heartbeat every 10s while actively playing
  useEffect(() => {
    if (!isHost || !isPlaying || isBuffering || !resolvedSrc) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.paused || isSeekingRef.current) return;
      onLocalPlaybackAction('heartbeat', true, video.currentTime);
    }, 10_000);
    return () => clearInterval(timer);
  }, [isHost, isPlaying, isBuffering, resolvedSrc, onLocalPlaybackAction]);

  const handleBufferStart = () => {
    setIsBuffering(true);
    const video = videoRef.current;
    if (!video || video.paused || isSeekingRef.current || emittedBufferWaitRef.current) return;
    if (bufferEmitTimerRef.current !== null) clearTimeout(bufferEmitTimerRef.current);
    bufferEmitTimerRef.current = window.setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused && !isSeekingRef.current) {
        emittedBufferWaitRef.current = true;
        onLocalPlaybackAction('buffer_wait', true, v.currentTime);
      }
    }, 1200);
  };

  const handleBufferEnd = () => {
    setIsBuffering(false);
    if (bufferEmitTimerRef.current !== null) {
      clearTimeout(bufferEmitTimerRef.current);
      bufferEmitTimerRef.current = null;
    }
    if (emittedBufferWaitRef.current) {
      emittedBufferWaitRef.current = false;
      const v = videoRef.current;
      if (v) {
        onLocalPlaybackAction('buffer_ready', !v.paused, v.currentTime);
      }
    }
  };

  const handleTogglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !resolvedSrc) return;
    setAutoplayBlocked(false);
    pausedByPartnerBufferRef.current = false;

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
  }, [onLocalPlaybackAction, resolvedSrc, scheduleControlsHide]);

  const handleSeekBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video || !resolvedSrc) return;
      const next = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + delta));
      video.currentTime = next;
      setCurrentTime(next);
      triggerCenterFeedback(delta > 0 ? `+${delta} ثانیه` : `${delta} ثانیه`);
      onLocalPlaybackAction('seek', !video.paused, next);
      scheduleControlsHide();
    },
    [onLocalPlaybackAction, resolvedSrc, scheduleControlsHide, triggerCenterFeedback],
  );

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

  const handleToggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  const handleCycleFit = () => {
    const nextIndex = (fitIndex + 1) % FIT_MODES.length;
    setFitIndex(nextIndex);
    triggerCenterFeedback(FIT_MODES[nextIndex].notice);
    scheduleControlsHide();
  };

  const handleEnterFullscreen = useCallback(async (lockLandscape: boolean) => {
    const el = containerRef.current;
    if (!el) return;

    if (isNativeFullscreen) {
      if (lockLandscape) {
        try {
          const orientation = screen.orientation as ScreenOrientation & {
            lock?: (mode: string) => Promise<void>;
          };
          await orientation?.lock?.('landscape');
          return;
        } catch {
          // Fall through to exit if orientation lock isn't supported
        }
      }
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
      if (lockLandscape) {
        try {
          const orientation = screen.orientation as ScreenOrientation & {
            lock?: (mode: string) => Promise<void>;
          };
          await orientation?.lock?.('landscape');
        } catch {
          // iOS & desktop browsers ignore orientation lock safely
        }
      }
    } catch {
      setIsTheaterFullscreen(true);
    }
  }, [isNativeFullscreen, isTheaterFullscreen]);

  const handleToggleFullscreen = useCallback(
    () => handleEnterFullscreen(false),
    [handleEnterFullscreen],
  );

  // Desktop keyboard shortcuts (Space/K, Left/Right, F, M, C)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (!resolvedSrc) return;

      switch (e.key) {
        case ' ':
        case 'k':
        case 'K':
          e.preventDefault();
          handleTogglePlay();
          break;
        case 'ArrowRight':
          e.preventDefault();
          handleSeekBy(5);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          handleSeekBy(-5);
          break;
        case 'f':
        case 'F':
          e.preventDefault();
          handleToggleFullscreen();
          break;
        case 'm':
        case 'M':
          e.preventDefault();
          handleToggleMute();
          break;
        case 'c':
        case 'C':
          e.preventDefault();
          onToggleSubtitles();
          triggerCenterFeedback(
            subtitleSettings.enabled ? 'زیرنویس خاموش شد' : 'زیرنویس روشن شد',
          );
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleSeekBy,
    handleToggleFullscreen,
    handleToggleMute,
    handleTogglePlay,
    onToggleSubtitles,
    resolvedSrc,
    subtitleSettings.enabled,
    triggerCenterFeedback,
  ]);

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

  const renderedSubtitleText = useMemo(() => {
    if (!subtitleSettings.enabled) return null;
    if (activeCue?.text) return activeCue.text;
    if (cues.length === 0 && nativeCueText) return nativeCueText;
    return null;
  }, [activeCue, cues.length, nativeCueText, subtitleSettings.enabled]);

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

  const controlsVisible = Boolean(resolvedSrc) && (showControls || !isPlaying);

  const splitChatActive = (isImmersive || isLandscapeViewport) && drawerOpen;

  return (
    <div
      ref={containerRef}
      className={
        isTheaterFullscreen
          ? `fixed inset-0 z-40 bg-black flex ${splitChatActive ? 'flex-col landscape:flex-row' : 'flex-col'} select-none overflow-hidden`
          : isNativeFullscreen
            ? `w-full h-full bg-black flex ${splitChatActive ? 'flex-col landscape:flex-row' : 'flex-col'} select-none overflow-hidden relative`
            : `w-full ${splitChatActive ? 'flex flex-row h-full' : 'aspect-video lg:aspect-auto lg:h-full'} bg-black relative select-none overflow-hidden`
      }
    >
      {/* Dedicated Video Stage (keeps subtitles strictly inside visible movie area!) */}
      <div
        className={`relative bg-black flex items-center justify-center overflow-hidden ${
          splitChatActive
            ? 'w-full aspect-video landscape:aspect-auto landscape:flex-1 landscape:h-full landscape:min-w-0 shrink-0 landscape:shrink'
            : 'w-full h-full flex-1 min-h-0 min-w-0'
        }`}
      >
      {/* Video Element */}
      <video
        ref={videoRef}
        playsInline
        preload="metadata"
        onClick={handleStageTap}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          setIsBuffering(false);
          onVideoReadyChange(true);
        }}
        onTimeUpdate={(e) => {
          if (!isSeekingRef.current) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onWaiting={handleBufferStart}
        onSeeking={() => setIsBuffering(true)}
        onCanPlay={handleBufferEnd}
        onPlaying={() => {
          handleBufferEnd();
          setIsPlaying(true);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => {
          if (bufferEmitTimerRef.current !== null) {
            clearTimeout(bufferEmitTimerRef.current);
            bufferEmitTimerRef.current = null;
          }
          setIsBuffering(false);
          setIsPlaying(false);
        }}
        onError={() => {
          setIsBuffering(false);
          if (resolvedSrc) {
            setVideoError(
              'پخش این فایل ویدیو در مرورگر ممکن نشد (ممکن است فرمت صدا/تصویر پشتیبانی نشود یا لینک منقضی/بسته باشد).',
            );
          }
        }}
        className={`w-full h-full transition-transform duration-200 ${videoTransformClass}`}
      />

      {/* Buffering Spinner */}
      {isBuffering && resolvedSrc && !videoError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="w-12 h-12 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center border border-white/10">
            <Loader2 className="w-6 h-6 text-rose-400 animate-spin" />
          </div>
        </div>
      )}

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
        <div className="absolute inset-0 z-20 bg-black/85 flex flex-col items-center justify-center p-4 text-center gap-3">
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

      {/* Center Action / Seek Feedback */}
      {centerFeedback && (
        <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 px-4 py-2 rounded-full bg-black/75 border border-white/15 text-xs sm:text-sm font-bold text-white">
          {centerFeedback}
        </div>
      )}

      {/* Partner Playback Action Notice */}
      {remoteActionNotice && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full bg-zinc-900/85 border border-white/10 backdrop-blur-md text-[11px] sm:text-xs text-zinc-100 shadow-lg animate-toast-in">
          {remoteActionNotice}
        </div>
      )}

      {/* Embedded Subtitle Extraction Progress */}
      {extractingLabel && (
        <div className="pointer-events-none absolute top-3 right-3 z-20 px-3 py-1.5 rounded-full bg-zinc-900/85 border border-amber-500/30 backdrop-blur-md text-[11px] text-amber-200 flex items-center gap-1.5 shadow-lg">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
          <span>{extractingLabel}</span>
        </div>
      )}

      {/* Immersive Top Title Bar (only in Fullscreen / Landscape when controls visible) */}
      {(isImmersive || isLandscapeViewport) && controlsVisible && (
        <div className="absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/80 to-transparent px-4 py-2.5 flex items-center justify-between gap-3 pointer-events-none">
          <div className="text-xs sm:text-sm font-bold text-white truncate">
            {source?.title || roomTitle}
          </div>
          {isImmersive && (
            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="pointer-events-auto px-2.5 py-1 rounded-lg bg-black/50 border border-white/15 text-[11px] text-zinc-200 hover:bg-black/75"
            >
              بازگشت
            </button>
          )}
        </div>
      )}

      {/* Non-Intrusive Floating Chat Toasts (Only in Fullscreen / Landscape) */}
      {(isImmersive || isLandscapeViewport) && toasts.length > 0 && !drawerOpen && (
        <div className="pointer-events-none absolute top-11 left-3 z-20 flex flex-col items-start gap-1.5 max-w-[260px]">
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

      {/* Custom Persian Softsub Overlay (External SRT/VTT, Extracted MKV, or Native TextTrack) */}
      {renderedSubtitleText && (
        <div
          style={{
            bottom: `${subtitleSettings.bottomOffset + (controlsVisible ? 62 : 0)}px`,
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
                subtitleSettings.bgOpacity < 0.25
                  ? '0 2px 6px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,1)'
                  : 'none',
            }}
            className="max-w-[92%] px-3 py-1 rounded-lg font-medium leading-snug text-center whitespace-pre-line"
          >
            {renderedSubtitleText}
          </div>
        </div>
      )}

      {/* Custom Touch-Friendly Controls Overlay */}
      {resolvedSrc && (
        <div
          className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/65 to-transparent pt-6 sm:pt-10 pb-2 px-2.5 sm:px-3 transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Seek Bar with generous touch padding */}
          <div className="flex items-center gap-2 mb-1" dir="ltr">
            <span className="text-[10px] sm:text-xs font-mono text-zinc-200 min-w-[40px]">
              {formatTime(currentTime)}
            </span>
            <div className="flex-1 py-2 flex items-center">
              <input
                type="range"
                aria-label="موقعیت زمانی فیلم"
                min={0}
                max={duration || 100}
                step={0.5}
                value={Math.min(currentTime, duration || 100)}
                onMouseDown={() => {
                  isSeekingRef.current = true;
                }}
                onTouchStart={() => {
                  isSeekingRef.current = true;
                }}
                onChange={handleRangeChange}
                onMouseUp={handleRangeCommit}
                onTouchEnd={handleRangeCommit}
                className="w-full h-1.5 accent-rose-500 cursor-pointer"
              />
            </div>
            <span className="text-[10px] sm:text-xs font-mono text-zinc-400 min-w-[40px] text-right">
              {formatTime(duration)}
            </span>
          </div>

          {/* Action Buttons Row */}
          <div className="flex items-center justify-between gap-1">
            {/* Right group in RTL: Play/Pause, -10/+10, Mute */}
            <div className="flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="w-9 h-9 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition active:scale-95"
                title={isPlaying ? 'توقف' : 'پخش'}
                aria-label={isPlaying ? 'توقف' : 'پخش'}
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
                className="px-2 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-mono text-white transition"
                title="۱۰ ثانیه عقب"
              >
                -10s
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(10)}
                className="px-2 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-mono text-white transition"
                title="۱۰ ثانیه جلو"
              >
                +10s
              </button>

              <button
                type="button"
                onClick={handleToggleMute}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 flex items-center justify-center transition"
                title={isMuted ? 'وصل صدا' : 'بی‌صدا'}
                aria-label={isMuted ? 'وصل صدا' : 'بی‌صدا'}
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
                aria-label="تغییر منبع فیلم"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">فیلم</span>
              </button>

              <button
                type="button"
                onClick={onOpenSubtitleModal}
                className={`h-8 px-2 rounded-lg text-[11px] flex items-center gap-1 transition ${
                  (cues.length > 0 || selectedNativeTrackIndex !== null) && subtitleSettings.enabled
                    ? 'bg-amber-500/25 text-amber-300 border border-amber-400/30'
                    : 'bg-white/10 hover:bg-white/20 text-zinc-100'
                }`}
                title="تنظیمات زیرنویس"
                aria-label="تنظیمات زیرنویس"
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

              {!isImmersive && (
                <button
                  type="button"
                  onClick={() => handleEnterFullscreen(true)}
                  className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition sm:hidden"
                  title="چرخش افقی و تمام‌صفحه"
                  aria-label="چرخش افقی و تمام‌صفحه"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => handleEnterFullscreen(false)}
                className="h-8 px-2 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center gap-1 transition"
                title={isImmersive ? 'خروج از تمام‌صفحه' : 'بزرگنمایی تمام‌صفحه (AMOLED)'}
                aria-label={isImmersive ? 'خروج از تمام‌صفحه' : 'بزرگنمایی تمام‌صفحه'}
              >
                {isImmersive ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

      {/* Non-Overlapping Split-Screen Chat Panel in Fullscreen / Landscape */}
      {splitChatActive && (
        <aside className="w-full landscape:w-[270px] sm:landscape:w-[300px] md:w-[310px] flex-1 landscape:flex-none landscape:h-full min-h-0 shrink-0 border-t landscape:border-t-0 landscape:border-r border-zinc-900 bg-black flex flex-col">
          <div className="px-3 py-2 bg-black border-b border-zinc-900 flex items-center justify-between shrink-0">
            <span className="text-xs font-bold text-white">چت زنده اتاق</span>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 hover:bg-zinc-800"
            >
              بستن چت
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <ChatPanel
              messages={messages}
              selfId={selfId}
              onSendMessage={onSendChat}
            />
          </div>
        </aside>
      )}
    </div>
  );
});
