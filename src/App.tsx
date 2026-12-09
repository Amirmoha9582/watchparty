import { useMemo, useState } from 'react';
import { Lobby } from './components/Lobby';
import { RoomView } from './components/RoomView';
import type { RoomJoinConfig } from './types/room';

const USERNAME_KEY = 'cinema-sync:username:v1';

export function App() {
  const initialQuery = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      roomCode: params.get('room') || '',
      roomTitle: params.get('title') || '',
    };
  }, []);

  const savedName = useMemo(() => {
    try {
      return localStorage.getItem(USERNAME_KEY) || '';
    } catch {
      return '';
    }
  }, []);

  const [session, setSession] = useState<RoomJoinConfig | null>(null);

  const handleJoin = (config: RoomJoinConfig) => {
    try {
      localStorage.setItem(USERNAME_KEY, config.userName);
    } catch {
      // Ignore private browsing storage error
    }

    // Update URL cleanly so refreshing or sharing keeps the room code
    const url = new URL(window.location.href);
    url.searchParams.set('room', config.roomCode);
    if (config.roomTitle) {
      url.searchParams.set('title', config.roomTitle);
    }
    window.history.replaceState({}, '', url.toString());

    setSession(config);
  };

  const handleLeave = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    url.searchParams.delete('title');
    window.history.replaceState({}, '', url.toString());
    setSession(null);
  };

  if (!session) {
    return (
      <Lobby
        initialRoomCode={initialQuery.roomCode}
        initialRoomTitle={initialQuery.roomTitle}
        initialUserName={savedName}
        onJoin={handleJoin}
      />
    );
  }

  return <RoomView config={session} onLeave={handleLeave} />;
}

export default App;
