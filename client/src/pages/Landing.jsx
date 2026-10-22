import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Logo from '../components/Logo.jsx';

const FEATURES = [
  { title: 'Real-time collaborative editor', body: 'Monaco editor synced with Yjs CRDTs. Live cursors, names and conflict-free simultaneous editing.', live: true },
  { title: 'Python, JavaScript and C++', body: 'Syntax highlighting and a shared language switch for everyone in the room.', live: true },
  { title: 'Audio and video calls', body: 'WebRTC calls with floating participant bubbles, right inside the workspace.' },
  { title: 'Multiplayer AI assistant', body: 'One shared AI sidebar for explanations, bug hunting and refactors, with approval before any change is applied.' },
  { title: 'Session replay and heatmap', body: 'Rebuild every edit in order from recorded events, with play, pause, speed and scrubbing.' },
  { title: 'Collaborative whiteboard', body: 'Sketch ideas next to the code and link drawings to specific lines.' },
  { title: 'Sandboxed code execution', body: 'Run code in short-lived, locked-down Docker containers with time and memory limits.' },
  { title: 'Analytics and reports', body: 'Contribution and activity charts built from recorded edits, with the method explained.' },
];

const ROADMAP = [
  ['Project setup and landing page', 'done'],
  ['Collaborative editor (this demo)', 'done'],
  ['Accounts, dashboard and rooms', 'next'],
  ['Audio and video calling', 'planned'],
  ['Shared AI assistant', 'planned'],
  ['Session recording and replay', 'planned'],
  ['Whiteboard', 'planned'],
  ['Secure code execution', 'planned'],
  ['Analytics, testing and polish', 'planned'],
];

function newRoomId() {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export default function Landing() {
  const navigate = useNavigate();
  const [joinId, setJoinId] = useState('');
  const [error, setError] = useState('');

  function join(e) {
    e.preventDefault();
    const id = joinId.trim().split('/').pop();
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
      setError('Room IDs use letters, numbers, dashes and underscores.');
      return;
    }
    navigate(`/room/${id}`);
  }

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-medium text-amber-300">
          Early MVP
        </span>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="py-16 text-center sm:py-24">
          <h1 className="mx-auto max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-6xl">
            Code together, in real time.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-400">
            CollabCode is a shared coding workspace for technical interviews, pair programming and teaching.
            Open a room, send the link, and edit the same file at the same time.
          </p>

          <div className="mx-auto mt-10 flex max-w-xl flex-col gap-3 sm:flex-row">
            <button
              onClick={() => navigate(`/room/${newRoomId()}`)}
              className="rounded-lg bg-indigo-500 px-5 py-3 font-medium text-white transition hover:bg-indigo-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
            >
              Start a demo room
            </button>
            <form onSubmit={join} className="flex flex-1 gap-2">
              <input
                value={joinId}
                onChange={(e) => { setJoinId(e.target.value); setError(''); }}
                placeholder="Room ID or link"
                aria-label="Room ID or link"
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-4 py-3 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
              />
              <button className="rounded-lg border border-slate-700 px-4 py-3 font-medium hover:bg-slate-800">Join</button>
            </form>
          </div>
          {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}
          <p className="mt-4 text-sm text-slate-500">Tip: open the room in two browser tabs to watch edits sync.</p>
        </section>

        <section className="pb-20">
          <h2 className="text-2xl font-semibold text-white">What CollabCode will do</h2>
          <p className="mt-2 text-slate-400">Features marked “Live” work in this demo. The rest are on the roadmap.</p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${f.live ? 'bg-emerald-400/15 text-emerald-300' : 'bg-slate-700/50 text-slate-400'}`}>
                  {f.live ? 'Live' : 'Planned'}
                </span>
                <h3 className="mt-3 font-medium text-white">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="pb-24">
          <h2 className="text-2xl font-semibold text-white">Roadmap</h2>
          <ol className="mt-6 grid gap-2 sm:grid-cols-3">
            {ROADMAP.map(([name, status], i) => (
              <li key={name} className="flex items-center gap-3 rounded-lg border border-slate-800 px-4 py-3">
                <span className="w-5 text-sm text-slate-500">{i + 1}</span>
                <span className="flex-1 text-sm">{name}</span>
                <StatusDot status={status} />
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t border-slate-800 py-6 text-center text-sm text-slate-500">
        CollabCode MVP · React, Monaco, Yjs and Node.js
      </footer>
    </div>
  );
}

function StatusDot({ status }) {
  const styles = {
    done: 'bg-emerald-400/15 text-emerald-300',
    next: 'bg-indigo-400/15 text-indigo-300',
    planned: 'bg-slate-700/50 text-slate-400',
  };
  const label = { done: 'Done', next: 'Next', planned: 'Planned' };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${styles[status]}`}>{label[status]}</span>;
}
