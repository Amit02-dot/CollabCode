import { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import CollabEditor, { LANGUAGES } from '../components/CollabEditor.jsx';
import VideoCallOverlay from '../components/VideoCallOverlay.jsx';
import { useCollabRoom, loadIdentity, saveIdentity } from '../hooks/useCollabRoom.js';
import { useVideoCall } from '../hooks/useVideoCall.js';

const VALID_ID = /^[a-zA-Z0-9_-]{1,64}$/;

export default function Room() {
  const { roomId } = useParams();
  if (!VALID_ID.test(roomId)) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        <div>
          <p className="text-lg text-white">That room ID isn’t valid.</p>
          <Link to="/" className="mt-4 inline-block text-indigo-300 hover:underline">Back to home</Link>
        </div>
      </div>
    );
  }
  return <Workspace roomId={roomId} />;
}

function Workspace({ roomId }) {
  const [identity, setIdentity] = useState(loadIdentity);
  const { room, status, synced, participants } = useCollabRoom(roomId, identity);
  const call = useVideoCall(roomId, identity);
  const [language, setLanguage] = useState('python');
  const [copied, setCopied] = useState(false);

  // Language is shared: it lives in the Yjs doc so everyone switches together.
  useEffect(() => {
    if (!room) return;
    const meta = room.doc.getMap('meta');
    const update = () => setLanguage(meta.get('language') || 'python');
    update();
    meta.observe(update);
    return () => meta.unobserve(update);
  }, [room]);

  // Fill an empty room with starter code once the first sync with the server is done.
  useEffect(() => {
    if (!room || !synced) return;
    const meta = room.doc.getMap('meta');
    const text = room.doc.getText('code');
    if (!meta.get('seeded') && text.length === 0) {
      room.doc.transact(() => {
        meta.set('seeded', true);
        meta.set('language', 'python');
        text.insert(0, LANGUAGES.python.starter);
      });
    }
  }, [room, synced]);

  function changeLanguage(next) {
    const meta = room.doc.getMap('meta');
    const text = room.doc.getText('code');
    const current = meta.get('language') || 'python';
    room.doc.transact(() => {
      meta.set('language', next);
      // Swap in starter code only if the file is still the untouched starter.
      if (text.toString() === LANGUAGES[current].starter) {
        text.delete(0, text.length);
        text.insert(0, LANGUAGES[next].starter);
      }
    });
  }

  function rename() {
    const name = window.prompt('Your display name', identity.name)?.trim();
    if (name) {
      const next = { ...identity, name: name.slice(0, 32) };
      saveIdentity(next);
      setIdentity(next);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt('Copy this link', window.location.href);
    }
  }

  const cursorCss = useMemo(
    () =>
      participants
        .filter((p) => !p.isSelf)
        .map(
          (p) => `
.yRemoteSelection-${p.clientId} { background-color: ${p.color}; }
.yRemoteSelectionHead-${p.clientId} { border-color: ${p.color}; }
.yRemoteSelectionHead-${p.clientId}::after {
  content: ${JSON.stringify(p.name)}; position: absolute; top: -1.3em; left: -2px;
  background: ${p.color}; color: #0f172a; font: 600 11px/1.4 ui-sans-serif, system-ui;
  padding: 0 4px; border-radius: 3px 3px 3px 0; white-space: nowrap; pointer-events: none;
}`
        )
        .join('\n'),
    [participants]
  );

  const online = status === 'connected';

  return (
    <div className="flex h-screen flex-col">
      <style>{cursorCss}</style>
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-4 py-3">
        <Logo />
        <div className="flex items-center gap-2 rounded-md bg-slate-900 px-3 py-1.5 font-mono text-sm text-slate-300">
          {roomId}
        </div>
        <button onClick={copyLink} className="rounded-md border border-slate-700 px-3 py-1.5 text-sm hover:bg-slate-800">
          {copied ? 'Link copied' : 'Copy invite link'}
        </button>
        <span className={`flex items-center gap-2 text-sm ${online ? 'text-emerald-300' : 'text-amber-300'}`}>
          <span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'}`} />
          {online ? 'Connected' : status === 'connecting' ? 'Connecting…' : 'Offline, reconnecting…'}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {call.inCall ? (
            <button
              onClick={call.leaveCall}
              className="rounded-md bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-500"
            >
              Leave call ({call.remotePeers.length + 1})
            </button>
          ) : (
            <button
              onClick={call.joinCall}
              disabled={call.joining}
              className="rounded-md bg-indigo-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-60"
            >
              {call.joining ? 'Starting call…' : 'Join video'}
            </button>
          )}
          <label htmlFor="lang" className="text-sm text-slate-400">Language</label>
          <select
            id="lang"
            value={language}
            onChange={(e) => changeLanguage(e.target.value)}
            disabled={!room}
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm"
          >
            {Object.entries(LANGUAGES).map(([id, l]) => (
              <option key={id} value={id}>{l.label}</option>
            ))}
          </select>
        </div>
      </header>

      {call.error && (
        <div className="flex items-center justify-between border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-300">
          <span>{call.error}</span>
          <button onClick={call.clearError} className="text-xs underline hover:text-rose-200">Dismiss</button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <main className="relative min-h-[50vh] flex-1">
          {!synced && (
            <div className="absolute inset-0 z-10 grid place-items-center bg-slate-950/80 text-sm text-slate-400">
              Loading shared document…
            </div>
          )}
          <CollabEditor room={room} language={language} />
          <VideoCallOverlay
            inCall={call.inCall}
            localStream={call.localStream}
            identity={identity}
            camEnabled={call.camEnabled}
            micEnabled={call.micEnabled}
            remotePeers={call.remotePeers}
            onToggleMic={call.toggleMic}
            onToggleCam={call.toggleCam}
            onLeave={call.leaveCall}
          />
        </main>

        <aside className="w-full border-t border-slate-800 p-4 md:w-64 md:border-l md:border-t-0">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            In this room ({participants.length})
          </h2>
          <ul className="mt-3 space-y-2">
            {participants.map((p) => (
              <li key={p.clientId} className="flex items-center gap-2 text-sm">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
                <span className="truncate">{p.name}</span>
                {p.isSelf && (
                  <button onClick={rename} className="ml-auto text-xs text-indigo-300 hover:underline">
                    you · rename
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-6 text-xs leading-relaxed text-slate-500">
            Share the invite link and edit together. This demo keeps code in memory only: it’s cleared when everyone leaves.
          </p>
        </aside>
      </div>
    </div>
  );
}
