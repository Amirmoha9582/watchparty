import {
  Check,
  Copy,
  Crown,
  LogOut,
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
  loadSubtitleSettings,
  parseSubtitles,
  saveSubtitleSettings,
} from '../lib/subtitles';
import { buildInviteLink, formatTime, generateUserId } from '../lib/utils';
import type {
  ChatMessage,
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

  const [remoteActionNotice, setRemoteActionNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [subtitleModalOpen, setSubtitleModalOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Refs for answering guest sync_request with freshest state
  const sourceRef = useRef<VideoSource | null>(null);
  const subtitleRef = useRef<SubtitlePayload | null>(null);
  const roomTitleRef = useRef(roomTitle);
  const prevParticipantsMapRef = useRef<Map<string, Participant>>(new Map());

  useEffect(() => {
    sourceRef.current = source;
    subtitleRef.current = subtitlePayload;
    roomTitleRef.current = roomTitle;
  }, [source, subtitlePayload, roomTitle]);

  const pushSystemMessage = useCallback(
    (text: string) => {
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
    },
    [],
  );

  const showNotice = useCallback((text: string) => {
    setRemoteActionNotice(text);
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setRemoteActionNotice(null);
    }, 2400);
  }, []);

  // Revoke previous Blob URL on change/unmount
  useEffect(() => {
    return () => {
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

          // Emit join/leave system logs only after initial self entry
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
          // Host (or first peer) responds with full current room snapshot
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
    (action: 'play' | 'pause' | 'seek', isPlaying: boolean, currentTime: number) => {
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

  const handleVideoReadyChange = useCallback((ready: boolean) => {
    clientRef.current?.updatePresence({ videoReady: ready });
  }, []);

  const handleSendChat = useCallback(
    (text: string, kind: 'chat' | 'emoji') => {
      const msg: ChatMessage = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        senderId: selfId,
        senderName: config.userName,
        senderRole: config.role,
        text,
        timestamp: Date.now(),
        kind,
      };
      setMessages((prev) => [...prev, msg]);
      clientRef.current?.sendChat(msg);
    },
    [config.role, config.userName, selfId],
  );

  const handleSelectUrlSource = (url: string, title: string) => {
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
  };

  const handleSelectLocalFile = (file: File) => {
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
  };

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
    <div className="h-dvh w-full bg-zinc-950 text-zinc-100 flex flex-col overflow-hidden">
      {/* Compact Top Header */}
      <header className="shrink-0 pt-safe bg-zinc-900/90 border-b border-zinc-800/90 px-3 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-xs sm:text-sm font-bold text-white truncate max-w-[140px] sm:max-w-[260px]">
                {roomTitle}
              </h1>
              <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/25 text-[10px] font-mono font-bold text-rose-300 shrink-0">
                {config.roomCode}
              </span>
            </div>

            {/* Status line */}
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

        {/* Share & Leave Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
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
      <div className="shrink-0 bg-zinc-950 border-b border-zinc-900 px-3 py-1.5 flex items-center gap-2 overflow-x-auto">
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
      <main className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[1fr_360px]">
        {/* Video Stage */}
        <section className="shrink-0 lg:h-full bg-black border-b lg:border-b-0 lg:border-l border-zinc-800/80">
          <VideoPlayer
            ref={playerRef}
            source={source}
            localObjectUrl={localObjectUrl}
            cues={cues}
            subtitleSettings={subtitleSettings}
            messages={messages}
            selfId={selfId}
            remoteActionNotice={remoteActionNotice}
            onLocalPlaybackAction={handleLocalPlaybackAction}
            onVideoReadyChange={handleVideoReadyChange}
            onOpenSourceModal={() => setSourceModalOpen(true)}
            onOpenSubtitleModal={() => setSubtitleModalOpen(true)}
            onSendChat={handleSendChat}
          />
        </section>

        {/* Chat Section */}
        <section className="flex-1 min-h-0 flex flex-col">
          <ChatPanel
            messages={messages}
            selfId={selfId}
            onSendMessage={handleSendChat}
          />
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
        onLoadSubtitleText={handleLoadSubtitleText}
        onClearSubtitle={handleClearSubtitle}
      />
    </div>
  );
}
