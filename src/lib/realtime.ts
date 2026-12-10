import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ChatMessage,
  Participant,
  PlaybackPayload,
  Role,
  SubtitlePayload,
  VideoSource,
} from '../types/room';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'local-demo';

export interface RealtimeCallbacks {
  onStatusChange: (status: ConnectionStatus) => void;
  onParticipantsChange: (participants: Participant[]) => void;
  onPlayback: (payload: PlaybackPayload) => void;
  onChat: (message: ChatMessage) => void;
  onSource: (source: VideoSource) => void;
  onSubtitle: (subtitle: SubtitlePayload) => void;
  onSyncRequest: (requesterId: string, requesterName: string) => void;
  onRoomMeta: (roomTitle: string) => void;
}

export interface RoomRealtimeClient {
  mode: 'supabase' | 'local';
  connect: () => Promise<void>;
  disconnect: () => void;
  updatePresence: (patch: Partial<Participant>) => void;
  sendPlayback: (payload: PlaybackPayload) => void;
  sendChat: (message: ChatMessage) => void;
  sendSource: (source: VideoSource) => void;
  sendSubtitle: (subtitle: SubtitlePayload) => void;
  sendSyncRequest: () => void;
  sendRoomMeta: (roomTitle: string) => void;
}

function getSupabaseConfig() {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = getSupabaseConfig();
  return Boolean(url && key);
}

let sharedSupabase: SupabaseClient | null = null;
function getSupabaseClient(): SupabaseClient {
  if (!sharedSupabase) {
    const { url, key } = getSupabaseConfig();
    sharedSupabase = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 20,
        },
      },
    });
  }
  return sharedSupabase;
}

const SUBTITLE_CHUNK_SIZE = 60_000;

export function createRoomRealtimeClient(
  roomCode: string,
  self: { id: string; name: string; role: Role },
  callbacks: RealtimeCallbacks,
): RoomRealtimeClient {
  let presenceState: Participant = {
    id: self.id,
    name: self.name,
    role: self.role,
    joinedAt: Date.now(),
    videoReady: false,
  };

  // Buffer for chunked subtitles
  const incomingChunks = new Map<
    string,
    { fileName: string; updatedAt: number; total: number; parts: string[] }
  >();

  function handleSubtitleChunk(chunk: {
    transferId: string;
    fileName: string;
    updatedAt: number;
    index: number;
    total: number;
    data: string;
  }) {
    if (chunk.total === 1) {
      callbacks.onSubtitle({
        fileName: chunk.fileName,
        rawText: chunk.data,
        updatedAt: chunk.updatedAt,
      });
      return;
    }

    let entry = incomingChunks.get(chunk.transferId);
    if (!entry) {
      entry = {
        fileName: chunk.fileName,
        updatedAt: chunk.updatedAt,
        total: chunk.total,
        parts: new Array<string>(chunk.total),
      };
      incomingChunks.set(chunk.transferId, entry);
    }
    entry.parts[chunk.index] = chunk.data;

    const complete = entry.parts.filter((p) => typeof p === 'string').length === entry.total;
    if (complete) {
      incomingChunks.delete(chunk.transferId);
      callbacks.onSubtitle({
        fileName: entry.fileName,
        rawText: entry.parts.join(''),
        updatedAt: entry.updatedAt,
      });
    }
  }

  function broadcastSubtitleWithChunking(
    subtitle: SubtitlePayload,
    emitChunk: (chunk: {
      transferId: string;
      fileName: string;
      updatedAt: number;
      index: number;
      total: number;
      data: string;
    }) => void,
  ) {
    const text = subtitle.rawText;
    const total = Math.max(1, Math.ceil(text.length / SUBTITLE_CHUNK_SIZE));
    const transferId = `${self.id}-${subtitle.updatedAt}`;
    for (let i = 0; i < total; i++) {
      const slice = text.slice(i * SUBTITLE_CHUNK_SIZE, (i + 1) * SUBTITLE_CHUNK_SIZE);
      emitChunk({
        transferId,
        fileName: subtitle.fileName,
        updatedAt: subtitle.updatedAt,
        index: i,
        total,
        data: slice,
      });
    }
  }

  // ==========================================================
  // MODE 1: Supabase Realtime (Online across any devices)
  // ==========================================================
  if (isSupabaseConfigured()) {
    const supabase = getSupabaseClient();
    let channel: RealtimeChannel | null = null;

    const syncPresenceFromChannel = () => {
      if (!channel) return;
      const state = channel.presenceState<Participant>();
      const list: Participant[] = [];
      for (const key of Object.keys(state)) {
        const entries = state[key];
        if (entries && entries.length > 0) {
          // Pick latest entry for this user
          list.push(entries[entries.length - 1]);
        }
      }
      list.sort((a, b) => {
        if (a.role !== b.role) return a.role === 'host' ? -1 : 1;
        return a.joinedAt - b.joinedAt;
      });
      callbacks.onParticipantsChange(list);
    };

    const emit = (event: string, payload: unknown) => {
      if (!channel) return;
      channel.send({
        type: 'broadcast',
        event,
        payload,
      });
    };

    return {
      mode: 'supabase',
      async connect() {
        callbacks.onStatusChange('connecting');
        channel = supabase.channel(`cinema-room:${roomCode}`, {
          config: {
            broadcast: { self: false },
            presence: { key: self.id },
          },
        });

        channel
          .on('presence', { event: 'sync' }, syncPresenceFromChannel)
          .on('presence', { event: 'join' }, syncPresenceFromChannel)
          .on('presence', { event: 'leave' }, syncPresenceFromChannel)
          .on('broadcast', { event: 'playback' }, ({ payload }) => {
            callbacks.onPlayback(payload as PlaybackPayload);
          })
          .on('broadcast', { event: 'chat' }, ({ payload }) => {
            callbacks.onChat(payload as ChatMessage);
          })
          .on('broadcast', { event: 'source' }, ({ payload }) => {
            callbacks.onSource(payload as VideoSource);
          })
          .on('broadcast', { event: 'subtitle_chunk' }, ({ payload }) => {
            handleSubtitleChunk(payload);
          })
          .on('broadcast', { event: 'sync_request' }, ({ payload }) => {
            const data = payload as { requesterId: string; requesterName: string };
            callbacks.onSyncRequest(data.requesterId, data.requesterName);
          })
          .on('broadcast', { event: 'room_meta' }, ({ payload }) => {
            const data = payload as { roomTitle: string };
            callbacks.onRoomMeta(data.roomTitle);
          });

        channel.subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await channel?.track(presenceState);
            callbacks.onStatusChange('connected');
            if (self.role === 'guest') {
              emit('sync_request', { requesterId: self.id, requesterName: self.name });
            }
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            callbacks.onStatusChange('disconnected');
          }
        });
      },
      disconnect() {
        if (channel) {
          channel.untrack();
          supabase.removeChannel(channel);
          channel = null;
        }
      },
      updatePresence(patch) {
        presenceState = { ...presenceState, ...patch };
        channel?.track(presenceState);
      },
      sendPlayback(payload) {
        emit('playback', payload);
      },
      sendChat(message) {
        emit('chat', message);
      },
      sendSource(source) {
        emit('source', source);
      },
      sendSubtitle(subtitle) {
        broadcastSubtitleWithChunking(subtitle, (chunk) => emit('subtitle_chunk', chunk));
      },
      sendSyncRequest() {
        emit('sync_request', { requesterId: self.id, requesterName: self.name });
      },
      sendRoomMeta(roomTitle) {
        emit('room_meta', { roomTitle });
      },
    };
  }

  // ==========================================================
  // MODE 2: Local BroadcastChannel Fallback (Same-Browser Testing)
  // ==========================================================
  let bc: BroadcastChannel | null = null;
  let heartbeatTimer: number | null = null;
  const peers = new Map<string, { participant: Participant; lastSeen: number }>();

  const emitPresenceList = () => {
    const now = Date.now();
    for (const [id, entry] of peers.entries()) {
      if (now - entry.lastSeen > 6000) {
        peers.delete(id);
      }
    }
    const list: Participant[] = [
      presenceState,
      ...Array.from(peers.values()).map((p) => p.participant),
    ];
    list.sort((a, b) => {
      if (a.role !== b.role) return a.role === 'host' ? -1 : 1;
      return a.joinedAt - b.joinedAt;
    });
    callbacks.onParticipantsChange(list);
  };

  const post = (type: string, payload: unknown) => {
    bc?.postMessage({ senderId: self.id, type, payload });
  };

  const handleBeforeUnload = () => {
    post('presence_leave', { id: self.id });
  };

  return {
    mode: 'local',
    async connect() {
      bc = new BroadcastChannel(`cinema-sync-local:${roomCode}`);
      bc.onmessage = (event) => {
        const msg = event.data as { senderId: string; type: string; payload: unknown };
        if (!msg || msg.senderId === self.id) return;

        switch (msg.type) {
          case 'presence_ping': {
            const p = msg.payload as Participant;
            const isNewPeer = !peers.has(p.id);
            peers.set(p.id, { participant: p, lastSeen: Date.now() });
            emitPresenceList();
            if (isNewPeer) {
              post('presence_ping', presenceState);
            }
            break;
          }
          case 'presence_leave': {
            const { id } = msg.payload as { id: string };
            peers.delete(id);
            emitPresenceList();
            break;
          }
          case 'playback':
            callbacks.onPlayback(msg.payload as PlaybackPayload);
            break;
          case 'chat':
            callbacks.onChat(msg.payload as ChatMessage);
            break;
          case 'source':
            callbacks.onSource(msg.payload as VideoSource);
            break;
          case 'subtitle_chunk':
            handleSubtitleChunk(msg.payload as Parameters<typeof handleSubtitleChunk>[0]);
            break;
          case 'sync_request': {
            const data = msg.payload as { requesterId: string; requesterName: string };
            callbacks.onSyncRequest(data.requesterId, data.requesterName);
            break;
          }
          case 'room_meta': {
            const data = msg.payload as { roomTitle: string };
            callbacks.onRoomMeta(data.roomTitle);
            break;
          }
        }
      };

      window.addEventListener('beforeunload', handleBeforeUnload);
      callbacks.onStatusChange('local-demo');
      post('presence_ping', presenceState);
      emitPresenceList();

      if (self.role === 'guest') {
        post('sync_request', { requesterId: self.id, requesterName: self.name });
      }

      heartbeatTimer = window.setInterval(() => {
        post('presence_ping', presenceState);
        emitPresenceList();
      }, 2000);
    },
    disconnect() {
      if (heartbeatTimer !== null) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      window.removeEventListener('beforeunload', handleBeforeUnload);
      post('presence_leave', { id: self.id });
      bc?.close();
      bc = null;
    },
    updatePresence(patch) {
      presenceState = { ...presenceState, ...patch };
      post('presence_ping', presenceState);
      emitPresenceList();
    },
    sendPlayback(payload) {
      post('playback', payload);
    },
    sendChat(message) {
      post('chat', message);
    },
    sendSource(source) {
      post('source', source);
    },
    sendSubtitle(subtitle) {
      broadcastSubtitleWithChunking(subtitle, (chunk) => post('subtitle_chunk', chunk));
    },
    sendSyncRequest() {
      post('sync_request', { requesterId: self.id, requesterName: self.name });
    },
    sendRoomMeta(roomTitle) {
      post('room_meta', { roomTitle });
    },
  };
}
