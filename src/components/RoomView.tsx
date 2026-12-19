import {
  Captions,
  Check,
  Copy,
  Crown,
  Film,
  LogOut,
  MessageSquare,
  RefreshCw,
  Share2,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createRoomRealtimeClient,
  type ConnectionStatus,
  type RoomRealtimeClient,
} from '../lib/realtime';
import {
  extractMkvSubtitlesFromFile,
  extractMkvSubtitlesFromUrl,
  isPersianTrack,
  type ExtractedSubtitleTrack,
} from '../lib/mkvSubtitles';
import {
  loadSubtitleSettings,
  parseSubtitles,
  saveSubtitleSettings,
} from '../lib/subtitles';
import { buildInviteLink, formatTime, generateUserId } from '../lib/utils';
import { APP_VERSION } from '../lib/version';
import type {
  ChatMessage,
  ChatMessageReply,
  EmbeddedTrackInfo,
  Participant,
  PlaybackPayload,
  RoomJoinConfig,
  SubtitleCue,
  SubtitlePayload,
  SubtitleSettings,
  VideoSource,
} from '../types/room';
import { ChatPanel } from './ChatPanel';
import { SourceModal } from './SourceModal';
import { SubtitleModal } from './SubtitleModal';
import { VideoPlayer, type VideoPlayerHandle } from './VideoPlayer';

interface RoomViewProps {
  config: RoomJoinConfig;
  onLeave: () => void;
}

export function RoomView({ config, onLeave }: RoomViewProps) {
  const selfId = useMemo(() => generateUserId(), []);
  const playerRef = useRef<VideoPlayerHandle>(null);
  const clientRef = useRef<RoomRealtimeClient | null>(null);

  const [roomTitle, setRoomTitle] = useState(config.roomTitle);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [participants, setParticipants] = useState<Participant[]>(() => [
    {
      id: selfId,
      name: config.userName,
      role: config.role,
      joinedAt: Date.now(),
      videoReady: false,
    },
  ]);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [source, setSource] = useState<VideoSource | null>(null);
  const [localObjectUrl, setLocalObjectUrl] = useState<string | null>(null);

  const [subtitlePayload, setSubtitlePayload] = useState<SubtitlePayload | null>(null);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [subtitleSettings, setSubtitleSettings] = useState<SubtitleSettings>(() =>
    loadSubtitleSettings(),
  );

  const [mkvTracks, setMkvTracks] = useState<ExtractedSubtitleTrack[]>([]);
  const [nativeTracks, setNativeTracks] = useState<EmbeddedTrackInfo[]>([]);
  const [activeEmbeddedId, setActiveEmbeddedId] = useState<string | null>(null);
  const [selectedNativeTrackIndex, setSelectedNativeTrackIndex] = useState<number | null>(null);
  const [extractingLabel, setExtractingLabel] = useState<string | null>(null);
  const extractAbortRef = useRef<AbortController | null>(null);

  const [remoteActionNotice, setRemoteActionNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [subtitleModalOpen, setSubtitleModalOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const sourceRef = useRef<VideoSource | null>(null);
  const subtitleRef = useRef<SubtitlePayload | null>(null);
  const roomTitleRef = useRef(roomTitle);
  const prevParticipantsMapRef = useRef<Map<string, Participant>>(new Map());

  useEffect(() => {
    sourceRef.current = source;
    subtitleRef.current = subtitlePayload;
    roomTitleRef.current = roomTitle;
  }, [source, subtitlePayload, roomTitle]);

  const pushSystemMessage = useCallback((text: string) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: 'system',
        senderName: 'سیستم',
        senderRole: 'host',
        text,
        timestamp: Date.now(),
        kind: 'system',
      },
    ]);
  }, []);

  const showNotice = useCallback((text: string) => {
    setRemoteActionNotice(text);
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setRemoteActionNotice(null);
    }, 2400);
  }, []);

  // Revoke previous Blob URL & abort pending MKV extraction on change/unmount
  useEffect(() => {
    return () => {
      extractAbortRef.current?.abort();
      if (localObjectUrl) {
        URL.revokeObjectURL(localObjectUrl);
      }
    };
  }, [localObjectUrl]);

  // Connect to realtime room
  useEffect(() => {
    const client = createRoomRealtimeClient(
      config.roomCode,
      { id: selfId, name: config.userName, role: config.role },
      {
        onStatusChange: (nextStatus) => setStatus(nextStatus),
        onParticipantsChange: (list) => {
          const prevMap = prevParticipantsMapRef.current;
          const nextMap = new Map(list.map((p) => [p.id, p]));

          if (prevMap.size > 0) {
            for (const p of list) {
              if (p.id !== selfId && !prevMap.has(p.id)) {
                pushSystemMessage(`${p.name} وارد اتاق شد`);
              }
            }
            for (const [oldId, oldP] of prevMap.entries()) {
              if (oldId !== selfId && !nextMap.has(oldId)) {
                pushSystemMessage(`${oldP.name} از اتاق خارج شد`);
              }
            }
          }

          prevParticipantsMapRef.current = nextMap;
          setParticipants(list);
        },
        onPlayback: (payload) => {
          playerRef.current?.applyRemotePlayback(payload);
          if (payload.action === 'play') {
            showNotice(`${payload.actorName} پخش را شروع کرد`);
          } else if (payload.action === 'pause') {
            showNotice(`${payload.actorName} فیلم را متوقف کرد`);
          } else if (payload.action === 'seek') {
            showNotice(`${payload.actorName} رفت به ${formatTime(payload.currentTime)}`);
          } else if (payload.action === 'sync_state') {
            showNotice(`همگام‌سازی با ${payload.actorName} انجام شد`);
          } else if (payload.action === 'buffer_wait') {
            showNotice(`اینترنت ${payload.actorName} ضعیف است — منتظر بارگذاری...`);
          } else if (payload.action === 'buffer_ready') {
            showNotice(`اتصال ${payload.actorName} وصل شد — ادامه پخش`);
          }
        },
        onChat: (msg) => {
          setMessages((prev) => [...prev, msg]);
        },
        onSource: (incomingSource) => {
          setSource(incomingSource);
          if (incomingSource.title) {
            setRoomTitle(incomingSource.title);
          }
          if (incomingSource.mode === 'url') {
            pushSystemMessage('منبع فیلم در اتاق به‌روزرسانی شد');
          } else {
            pushSystemMessage(
              `فایل محلی «${incomingSource.fileName || 'ویدیو'}» برای همگام‌سازی انتخاب شد`,
            );
          }
        },
        onSubtitle: (incomingSub) => {
          setSubtitlePayload(incomingSub);
          setCues(parseSubtitles(incomingSub.rawText));
          pushSystemMessage(`زیرنویس «${incomingSub.fileName}» بارگذاری شد`);
        },
        onSyncRequest: () => {
          if (config.role !== 'host') return;
          const rt = clientRef.current;
          if (!rt) return;

          if (roomTitleRef.current) {
            rt.sendRoomMeta(roomTitleRef.current);
          }
          if (sourceRef.current) {
            rt.sendSource(sourceRef.current);
          }
          if (subtitleRef.current) {
            rt.sendSubtitle(subtitleRef.current);
          }
          const snap = playerRef.current?.getPlaybackSnapshot();
          if (snap) {
            rt.sendPlayback({
              action: 'sync_state',
              isPlaying: snap.isPlaying,
              currentTime: snap.currentTime,
              sentAt: Date.now(),
              actorId: selfId,
              actorName: config.userName,
            });
          }
        },
        onRoomMeta: (title) => {
          if (title) setRoomTitle(title);
        },
      },
    );

    clientRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      clientRef.current = null;
    };
  }, [config.roomCode, config.role, config.userName, pushSystemMessage, selfId, showNotice]);

  const handleLocalPlaybackAction = useCallback(
    (
      action: 'play' | 'pause' | 'seek' | 'heartbeat' | 'buffer_wait' | 'buffer_ready',
      isPlaying: boolean,
      currentTime: number,
    ) => {
      const payload: PlaybackPayload = {
        action,
        isPlaying,
        currentTime,
        sentAt: Date.now(),
        actorId: selfId,
        actorName: config.userName,
      };
      clientRef.current?.sendPlayback(payload);
    },
    [config.userName, selfId],
  );

  const handleManualResync = () => {
    const rt = clientRef.current;
    if (!rt) return;
    if (config.role === 'host') {
      const snap = playerRef.current?.getPlaybackSnapshot();
      if (snap) {
        rt.sendPlayback({
          action: 'sync_state',
          isPlaying: snap.isPlaying,
          currentTime: snap.currentTime,
          sentAt: Date.now(),
          actorId: selfId,
          actorName: config.userName,
        });
        showNotice('زمان پخش برای مهمان ارسال شد');
      }
    } else {
      rt.sendSyncRequest();
      showNotice('درخواست همگام‌سازی ارسال شد');
    }
  };

  const handleVideoReadyChange = useCallback((ready: boolean) => {
    clientRef.current?.updatePresence({ videoReady: ready });
  }, []);

  const handleSendChat = useCallback(
    (text: string, kind: 'chat' | 'emoji', replyTo?: ChatMessageReply) => {
      const msg: ChatMessage = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        senderId: selfId,
        senderName: config.userName,
        senderRole: config.role,
        text,
        timestamp: Date.now(),
        kind,
        ...(replyTo ? { replyTo } : {}),
      };
      setMessages((prev) => [...prev, msg]);
      clientRef.current?.sendChat(msg);
    },
    [config.role, config.userName, selfId],
  );

  const applyExtractedMkvTracks = useCallback(
    (tracks: ExtractedSubtitleTrack[]) => {
      setMkvTracks(tracks);
      if (tracks.length === 0) {
        pushSystemMessage(
          'در این فایل زیرنویس متنی داخلی پیدا نشد (اگر زیرنویس تصویری PGS باشد، فایل .srt را جداگانه وارد کنید).',
        );
        return;
      }

      // Tracks are sorted with Persian first
      const first = tracks[0];
      const label = first.name || (first.language !== 'und' ? first.language : `مسیر ${first.trackNumber}`);
      const trackId = `mkv-${first.trackNumber}`;
      const payload: SubtitlePayload = {
        fileName: `${label} (داخلی)`,
        rawText: first.rawSrt,
        updatedAt: Date.now(),
      };

      setActiveEmbeddedId(trackId);
      setSelectedNativeTrackIndex(null);
      setSubtitlePayload(payload);
      setCues(first.cues);
      setSubtitleSettings((prev) => {
        const next = { ...prev, enabled: true };
        saveSubtitleSettings(next);
        return next;
      });
      clientRef.current?.sendSubtitle(payload);
      pushSystemMessage(`زیرنویس داخلی «${label}» (${first.cues.length} خط) خودکار استخراج و فعال شد`);
    },
    [pushSystemMessage],
  );

  const handleSelectUrlSource = (url: string, title: string) => {
    extractAbortRef.current?.abort();
    setExtractingLabel(null);
    setMkvTracks([]);
    setActiveEmbeddedId(null);
    setSelectedNativeTrackIndex(null);

    const nextSource: VideoSource = {
      mode: 'url',
      url,
      title: title || undefined,
      updatedAt: Date.now(),
    };
    setLocalObjectUrl(null);
    setSource(nextSource);
    if (title) setRoomTitle(title);
    clientRef.current?.sendSource(nextSource);
    pushSystemMessage('فیلم جدید برای هر دو نفر تنظیم شد');
    if (!url.toLowerCase().includes('.m3u8')) {
      pushSystemMessage('اگر فیلم زیرنویس داخلی دارد، از بخش «زیرنویس ← استخراج خودکار» فعالش کنید.');
    }
  };

  const handleSelectLocalFile = (file: File) => {
    extractAbortRef.current?.abort();
    setExtractingLabel(null);
    setMkvTracks([]);
    setActiveEmbeddedId(null);
    setSelectedNativeTrackIndex(null);

    const objectUrl = URL.createObjectURL(file);
    setLocalObjectUrl(objectUrl);
    const nextSource: VideoSource = {
      mode: 'local',
      fileName: file.name,
      title: file.name.replace(/\.[^/.]+$/, ''),
      updatedAt: Date.now(),
    };
    setSource(nextSource);
    clientRef.current?.sendSource(nextSource);
    pushSystemMessage(`فایل «${file.name}» بارگذاری شد`);

    const lower = file.name.toLowerCase();
    if (lower.endsWith('.mkv') || file.type.includes('matroska')) {
      setExtractingLabel('استخراج زیرنویس داخلی...');
      extractMkvSubtitlesFromFile(file, (pct) => {
        setExtractingLabel(`استخراج زیرنویس داخلی... ${pct}%`);
      })
        .then((tracks) => {
          setExtractingLabel(null);
          applyExtractedMkvTracks(tracks);
        })
        .catch(() => {
          setExtractingLabel(null);
        });
    }
  };

  const handleExtractRemoteMkv = async () => {
    if (!source?.url) return;
    extractAbortRef.current?.abort();
    const controller = new AbortController();
    extractAbortRef.current = controller;
    setExtractingLabel('دریافت و استخراج زیرنویس...');
    try {
      const tracks = await extractMkvSubtitlesFromUrl(
        source.url,
        (pct) => setExtractingLabel(`استخراج زیرنویس... ${pct}%`),
        controller.signal,
        (partialTracks) => {
          if (partialTracks.length === 0) return;
          const first = partialTracks[0];
          const label =
            first.name || (first.language !== 'und' ? first.language : `مسیر ${first.trackNumber}`);
          setMkvTracks(partialTracks);
          setActiveEmbeddedId(`mkv-${first.trackNumber}`);
          setSelectedNativeTrackIndex(null);
          setCues(first.cues);
          setSubtitlePayload({
            fileName: `${label} (در حال بارگذاری...)`,
            rawText: first.rawSrt,
            updatedAt: Date.now(),
          });
          setSubtitleSettings((prev) => (prev.enabled ? prev : { ...prev, enabled: true }));
        },
      );
      setExtractingLabel(null);
      applyExtractedMkvTracks(tracks);
    } catch (err) {
      if (controller.signal.aborted) return;
      setExtractingLabel(null);
      console.error('MKV extraction error:', err);
      pushSystemMessage('استخراج کامل زیرنویس از لینک MKV قطع شد؛ دوباره امتحان کنید یا فایل .srt بدهید.');
    }
  };

  const handleNativeTracksChange = useCallback(
    (tracks: EmbeddedTrackInfo[]) => {
      setNativeTracks(tracks);
      if (tracks.length === 0) {
        setSelectedNativeTrackIndex(null);
        return;
      }

      // Only auto-select native embedded track if no external/MKV cues are already loaded
      if (cues.length === 0) {
        const preferred = tracks.find((t) => isPersianTrack(t)) || tracks[0];
        setSelectedNativeTrackIndex(preferred.index);
        setActiveEmbeddedId(preferred.id);
      }
    },
    [cues.length],
  );

  const handleSelectEmbeddedTrack = (track: EmbeddedTrackInfo | null) => {
    if (!track) {
      setActiveEmbeddedId(null);
      setSelectedNativeTrackIndex(null);
      if (subtitlePayload?.fileName.includes('(داخلی)')) {
        setSubtitlePayload(null);
        setCues([]);
      }
      return;
    }

    setActiveEmbeddedId(track.id);
    setSubtitleSettings((prev) => {
      const next = { ...prev, enabled: true };
      saveSubtitleSettings(next);
      return next;
    });

    if (track.source === 'native') {
      setCues([]);
      setSubtitlePayload(null);
      setSelectedNativeTrackIndex(track.index);
      return;
    }

    // MKV extracted track
    const found = mkvTracks.find((t) => `mkv-${t.trackNumber}` === track.id);
    if (found) {
      setSelectedNativeTrackIndex(null);
      const payload: SubtitlePayload = {
        fileName: `${track.label} (داخلی)`,
        rawText: found.rawSrt,
        updatedAt: Date.now(),
      };
      setSubtitlePayload(payload);
      setCues(found.cues);
      clientRef.current?.sendSubtitle(payload);
    }
  };

  const combinedEmbeddedTracks = useMemo<EmbeddedTrackInfo[]>(() => {
    if (mkvTracks.length > 0) {
      return mkvTracks.map((t) => ({
        id: `mkv-${t.trackNumber}`,
        source: 'mkv',
        index: t.trackNumber,
        label: t.name || `مسیر ${t.trackNumber}`,
        language: t.language,
      }));
    }
    return nativeTracks;
  }, [mkvTracks, nativeTracks]);

  const handleLoadSubtitleText = (fileName: string, rawText: string) => {
    const parsed = parseSubtitles(rawText);
    const payload: SubtitlePayload = {
      fileName,
      rawText,
      updatedAt: Date.now(),
    };
    setSubtitlePayload(payload);
    setCues(parsed);
    setSubtitleSettings((prev) => {
      const next = { ...prev, enabled: true };
      saveSubtitleSettings(next);
      return next;
    });
    clientRef.current?.sendSubtitle(payload);
    pushSystemMessage(`زیرنویس «${fileName}» (${parsed.length} خط) فعال شد`);
  };

  const handleUpdateSubtitleSettings = (next: SubtitleSettings) => {
    setSubtitleSettings(next);
    saveSubtitleSettings(next);
  };

  const handleToggleSubtitles = useCallback(() => {
    setSubtitleSettings((prev) => {
      const next = { ...prev, enabled: !prev.enabled };
      saveSubtitleSettings(next);
      return next;
    });
  }, []);

  const handleClearSubtitle = () => {
    setSubtitlePayload(null);
    setCues([]);
  };

  const handleShareOrCopy = async () => {
    const link = buildInviteLink(config.roomCode, roomTitle);
    if (navigator.share) {
      try {
        await navigator.share({
          title: roomTitle || 'سینما با هم',
          text: `بیا فیلم رو با هم ببینیم! کد اتاق: ${config.roomCode}`,
          url: link,
        });
        return;
      } catch {
        // User cancelled or share unsupported -> fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="fixed inset-0 bg-black text-zinc-100 flex flex-col overflow-hidden">
      {/* Compact Top Header */}
      <header className="shrink-0 pt-safe bg-black border-b border-zinc-900 px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-xs sm:text-sm font-bold text-white truncate max-w-[130px] sm:max-w-[280px]">
                {roomTitle}
              </h1>
              <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/25 text-[10px] font-mono font-bold text-rose-300 shrink-0">
                {config.roomCode}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[9px] font-mono text-zinc-400 shrink-0">
                {APP_VERSION}
              </span>
            </div>

            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-zinc-400">
              {status === 'connected' ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <Wifi className="w-3 h-3" />
                  آنلاین
                </span>
              ) : status === 'local-demo' ? (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <Wifi className="w-3 h-3" />
                  تست محلی (بین تب‌ها)
                </span>
              ) : status === 'connecting' ? (
                <span className="text-zinc-400">در حال اتصال...</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-rose-400">
                  <WifiOff className="w-3 h-3" />
                  قطع ارتباط
                </span>
              )}
              <span>•</span>
              <span>{participants.length} نفر در اتاق</span>
            </div>
          </div>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleManualResync}
            className="h-8 px-2 sm:px-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:scale-95 text-[11px] font-medium text-zinc-200 flex items-center gap-1 transition"
            title="همگام‌سازی مجدد زمان پخش"
          >
            <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">سینک</span>
          </button>

          <button
            type="button"
            onClick={handleShareOrCopy}
            className="h-8 px-2.5 sm:px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:scale-95 text-[11px] font-semibold text-zinc-100 flex items-center gap-1.5 transition"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>کپی شد</span>
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5 sm:hidden" />
                <Copy className="w-3.5 h-3.5 hidden sm:block" />
                <span>دعوت</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onLeave}
            className="h-8 px-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/25 text-[11px] font-semibold text-rose-300 flex items-center gap-1 transition"
            title="خروج از اتاق"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">خروج</span>
          </button>
        </div>
      </header>

      {/* Participants Presence Strip */}
      <div className="shrink-0 bg-black border-b border-zinc-900 px-3 sm:px-4 py-1.5 flex items-center gap-2 overflow-x-auto">
        {participants.map((p) => {
          const isMe = p.id === selfId;
          return (
            <div
              key={p.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] shrink-0"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
              {p.role === 'host' ? (
                <Crown className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <User className="w-3.5 h-3.5 text-sky-400" />
              )}
              <span className="font-medium text-zinc-100">
                {p.name}
                {isMe ? ' (شما)' : ''}
              </span>
              <span className="text-[10px] text-zinc-500">
                {p.role === 'host' ? 'میزبان' : 'مهمان'}
              </span>
              {p.videoReady && (
                <span className="text-[10px] text-emerald-400" title="فیلم آماده پخش">
                  ✓
                </span>
              )}
            </div>
          );
        })}

        {participants.length < 2 && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-900/40 border border-dashed border-zinc-800 text-[11px] text-zinc-500 shrink-0">
            <span className="w-2 h-2 rounded-full bg-zinc-600" />
            در انتظار پیوستن نفر دوم...
          </div>
        )}
      </div>

      {/* Main Content Area: Portrait = Video Top + Chat Bottom | Desktop = Side by Side */}
      <main className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[1fr_370px] xl:grid-cols-[1fr_400px]">
        {/* Video Stage + Desktop Theater Footer */}
        <section className="shrink-0 lg:h-full lg:min-h-0 flex flex-col bg-black border-b lg:border-b-0 lg:border-l border-zinc-800/80">
          <div className="w-full lg:flex-1 lg:min-h-0">
            <VideoPlayer
              ref={playerRef}
              roomTitle={roomTitle}
              isHost={config.role === 'host'}
              source={source}
              localObjectUrl={localObjectUrl}
              cues={cues}
              subtitleSettings={subtitleSettings}
              selectedNativeTrackIndex={selectedNativeTrackIndex}
              extractingLabel={extractingLabel}
              messages={messages}
              selfId={selfId}
              remoteActionNotice={remoteActionNotice}
              onLocalPlaybackAction={handleLocalPlaybackAction}
              onVideoReadyChange={handleVideoReadyChange}
              onNativeTracksChange={handleNativeTracksChange}
              onOpenSourceModal={() => setSourceModalOpen(true)}
              onOpenSubtitleModal={() => setSubtitleModalOpen(true)}
              onToggleSubtitles={handleToggleSubtitles}
              onSendChat={handleSendChat}
            />
          </div>

          {/* Desktop Theater Quick Info & Action Bar */}
          <div className="hidden lg:flex items-center justify-between gap-3 px-4 py-2.5 bg-black border-t border-zinc-900 text-xs">
            <div className="flex items-center gap-2 min-w-0 text-zinc-300">
              <Film className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="font-medium truncate">
                {source?.title || source?.fileName || 'فیلمی انتخاب نشده'}
              </span>
              {subtitlePayload && (
                <span className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300 shrink-0">
                  زیرنویس: {subtitlePayload.fileName}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSourceModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-medium transition"
              >
                انتخاب / تغییر فیلم
              </button>
              <button
                type="button"
                onClick={() => setSubtitleModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-medium flex items-center gap-1.5 transition"
              >
                <Captions className="w-4 h-4 text-amber-400" />
                تنظیمات زیرنویس
              </button>
            </div>
          </div>
        </section>

        {/* Chat Section */}
        <section className="flex-1 min-h-0 flex flex-col">
          <div className="hidden lg:flex items-center justify-between px-3.5 py-2.5 bg-black border-b border-zinc-900 shrink-0">
            <div className="flex items-center gap-2 text-xs font-bold text-zinc-200">
              <MessageSquare className="w-4 h-4 text-rose-400" />
              چت زنده اتاق
            </div>
            <span className="text-[11px] text-zinc-500">
              میانبرها: Space پخش • ←/→ پرش • F تمام‌صفحه
            </span>
          </div>
          <div className="flex-1 min-h-0">
            <ChatPanel
              messages={messages}
              selfId={selfId}
              onSendMessage={handleSendChat}
            />
          </div>
        </section>
      </main>

      {/* Modals */}
      <SourceModal
        isOpen={sourceModalOpen}
        onClose={() => setSourceModalOpen(false)}
        currentSource={source}
        onSelectUrl={handleSelectUrlSource}
        onSelectLocalFile={handleSelectLocalFile}
      />

      <SubtitleModal
        isOpen={subtitleModalOpen}
        onClose={() => setSubtitleModalOpen(false)}
        settings={subtitleSettings}
        onUpdateSettings={handleUpdateSubtitleSettings}
        activeSubtitleName={subtitlePayload?.fileName || null}
        cueCount={cues.length}
        embeddedTracks={combinedEmbeddedTracks}
        activeEmbeddedId={activeEmbeddedId}
        extractingLabel={extractingLabel}
        canExtractRemoteMkv={Boolean(
          source?.mode === 'url' &&
            source.url &&
            !source.url.toLowerCase().includes('.m3u8'),
        )}
        onSelectEmbeddedTrack={handleSelectEmbeddedTrack}
        onExtractRemoteMkv={handleExtractRemoteMkv}
        onLoadSubtitleText={handleLoadSubtitleText}
        onClearSubtitle={handleClearSubtitle}
      />
    </div>
  );
}
