import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoomRealtimeClient } from '../realtime';
import type { ChatMessage, Participant, PlaybackPayload, SubtitlePayload } from '../../types/room';

// Simple deterministic in-memory BroadcastChannel polyfill for jsdom tests
class MockBroadcastChannel {
  static channels = new Map<string, Set<MockBroadcastChannel>>();
  name: string;
  onmessage: ((event: MessageEvent) => void) | null = null;

  constructor(name: string) {
    this.name = name;
    let set = MockBroadcastChannel.channels.get(name);
    if (!set) {
      set = new Set();
      MockBroadcastChannel.channels.set(name, set);
    }
    set.add(this);
  }

  postMessage(data: unknown) {
    const peers = MockBroadcastChannel.channels.get(this.name);
    if (!peers) return;
    for (const peer of peers) {
      if (peer !== this && peer.onmessage) {
        peer.onmessage({ data } as MessageEvent);
      }
    }
  }

  close() {
    MockBroadcastChannel.channels.get(this.name)?.delete(this);
  }
  addEventListener() {}
  removeEventListener() {}
}

describe('Realtime Room Sync (Host <-> Guest)', () => {
  beforeEach(() => {
    MockBroadcastChannel.channels.clear();
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('syncs presence, playback controls, chat messages, and chunked large subtitles', async () => {
    let hostParticipants: Participant[] = [];
    let guestParticipants: Participant[] = [];
    const guestPlaybacks: PlaybackPayload[] = [];
    const hostChats: ChatMessage[] = [];
    const guestSubtitles: SubtitlePayload[] = [];

    const hostClient = createRoomRealtimeClient(
      'ROOM42',
      { id: 'host-1', name: 'امیر', role: 'host' },
      {
        onStatusChange: () => {},
        onParticipantsChange: (list) => {
          hostParticipants = list;
        },
        onPlayback: () => {},
        onChat: (msg) => hostChats.push(msg),
        onSource: () => {},
        onSubtitle: () => {},
        onSyncRequest: () => {},
        onRoomMeta: () => {},
      },
    );

    const guestClient = createRoomRealtimeClient(
      'ROOM42',
      { id: 'guest-2', name: 'رضا', role: 'guest' },
      {
        onStatusChange: () => {},
        onParticipantsChange: (list) => {
          guestParticipants = list;
        },
        onPlayback: (p) => guestPlaybacks.push(p),
        onChat: () => {},
        onSource: () => {},
        onSubtitle: (sub) => guestSubtitles.push(sub),
        onSyncRequest: () => {},
        onRoomMeta: () => {},
      },
    );

    await hostClient.connect();
    await guestClient.connect();

    // Presence lists include both host and guest
    expect(hostParticipants.map((p) => p.name)).toContain('رضا');
    expect(guestParticipants.map((p) => p.name)).toContain('امیر');

    // Host plays at 120s -> Guest receives exact playback action
    hostClient.sendPlayback({
      action: 'play',
      isPlaying: true,
      currentTime: 120,
      sentAt: Date.now(),
      actorId: 'host-1',
      actorName: 'امیر',
    });
    expect(guestPlaybacks).toHaveLength(1);
    expect(guestPlaybacks[0]).toMatchObject({ action: 'play', currentTime: 120, isPlaying: true });

    // Guest sends chat -> Host receives it
    guestClient.sendChat({
      id: 'c-1',
      senderId: 'guest-2',
      senderName: 'رضا',
      senderRole: 'guest',
      text: 'صداش عالیه!',
      timestamp: Date.now(),
      kind: 'chat',
    });
    expect(hostChats).toHaveLength(1);
    expect(hostChats[0].text).toBe('صداش عالیه!');

    // Host sends > 130KB subtitle -> automatically chunked and reassembled on Guest
    const largeSubtitleText = '1\n00:00:01,000 --> 00:00:03,000\nسلام\n\n'.repeat(4000);
    expect(largeSubtitleText.length).toBeGreaterThan(130_000);
    hostClient.sendSubtitle({
      fileName: 'movie-fa.srt',
      rawText: largeSubtitleText,
      updatedAt: 999999,
    });

    expect(guestSubtitles).toHaveLength(1);
    expect(guestSubtitles[0].fileName).toBe('movie-fa.srt');
    expect(guestSubtitles[0].rawText).toBe(largeSubtitleText);

    hostClient.disconnect();
    guestClient.disconnect();
  });
});
