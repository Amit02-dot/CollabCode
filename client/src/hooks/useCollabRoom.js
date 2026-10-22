import { useEffect, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';

const COLORS = ['#f87171', '#fb923c', '#facc15', '#4ade80', '#2dd4bf', '#60a5fa', '#a78bfa', '#f472b6'];
const ADJECTIVES = ['Swift', 'Clever', 'Brave', 'Calm', 'Bright', 'Quiet', 'Lucky', 'Bold'];
const ANIMALS = ['Otter', 'Falcon', 'Panda', 'Fox', 'Koala', 'Lynx', 'Heron', 'Gecko'];

function pick(list) {
  return list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];
}

// The display name is remembered per browser so a refresh keeps the same identity.
export function loadIdentity() {
  try {
    const saved = JSON.parse(localStorage.getItem('cc-identity'));
    if (saved?.name && saved?.color) return saved;
  } catch { /* storage unavailable */ }
  const identity = { name: `${pick(ADJECTIVES)} ${pick(ANIMALS)}`, color: pick(COLORS) };
  saveIdentity(identity);
  return identity;
}

export function saveIdentity(identity) {
  try { localStorage.setItem('cc-identity', JSON.stringify(identity)); } catch { /* ignore */ }
}

function wsBaseUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/yjs`;
}

// Connects to a shared Yjs document for the room and tracks who is present.
export function useCollabRoom(roomId, identity) {
  const [room, setRoom] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [synced, setSynced] = useState(false);
  const [participants, setParticipants] = useState([]);

  useEffect(() => {
    const doc = new Y.Doc();
    const provider = new WebsocketProvider(wsBaseUrl(), roomId, doc);
    const { awareness } = provider;

    const onStatus = ({ status }) => setStatus(status);
    const onSync = (isSynced) => setSynced(isSynced);
    const onAwareness = () => {
      const list = [];
      awareness.getStates().forEach((state, clientId) => {
        if (state.user) list.push({ clientId, ...state.user, isSelf: clientId === doc.clientID });
      });
      setParticipants(list);
    };

    provider.on('status', onStatus);
    provider.on('sync', onSync);
    awareness.on('change', onAwareness);
    setRoom({ doc, provider, awareness });

    return () => {
      awareness.off('change', onAwareness);
      provider.off('status', onStatus);
      provider.off('sync', onSync);
      provider.destroy();
      doc.destroy();
      setRoom(null);
      setSynced(false);
    };
  }, [roomId]);

  useEffect(() => {
    room?.awareness.setLocalStateField('user', identity);
  }, [room, identity]);

  return { room, status, synced, participants };
}
