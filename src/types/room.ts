export type Role = 'host' | 'guest';

export interface Participant {
  id: string;
  name: string;
  role: Role;
  joinedAt: number;
  videoReady: boolean;
}

export type MessageKind = 'chat' | 'emoji' | 'system';

export interface ChatMessageReply {
  id: string;
  senderName: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: Role;
  text: string;
  timestamp: number;
  kind: MessageKind;
  replyTo?: ChatMessageReply;
}

export interface VideoSource {
  mode: 'url' | 'local';
  url?: string;
  fileName?: string;
  title?: string;
  updatedAt: number;
}

export interface SubtitleCue {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface EmbeddedTrackInfo {
  id: string;
  source: 'mkv' | 'native';
  index: number;
  label: string;
  language: string;
}

export interface SubtitlePayload {
  fileName: string;
  rawText: string;
  updatedAt: number;
}

export interface SubtitleSettings {
  enabled: boolean;
  fontSize: number;
  color: string;
  bgOpacity: number;
  bottomOffset: number;
  offsetSeconds: number;
  rtl: boolean;
}

export type VideoFitMode = 'contain' | 'cover' | 'zoom125' | 'zoom150' | 'zoom175';

export interface PlaybackPayload {
  action: 'play' | 'pause' | 'seek' | 'sync_state' | 'heartbeat' | 'buffer_wait' | 'buffer_ready';
  isPlaying: boolean;
  currentTime: number;
  sentAt: number;
  actorId: string;
  actorName: string;
}

export interface RoomJoinConfig {
  roomCode: string;
  roomTitle: string;
  userName: string;
  role: Role;
}
