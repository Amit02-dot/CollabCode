import { useEffect, useRef } from 'react';

function VideoTile({ stream, name, color, muted = false, mirror = false, camOff = false }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream || null;
  }, [stream]);

  const hasVideo = Boolean(stream && stream.getVideoTracks().length > 0) && !camOff;

  return (
    <div
      className="relative h-28 w-40 overflow-hidden rounded-xl border-2 bg-slate-900 shadow-lg"
      style={{ borderColor: color || '#475569' }}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        className={`h-full w-full object-cover ${mirror ? '-scale-x-100' : ''} ${hasVideo ? 'block' : 'hidden'}`}
      />
      {!hasVideo && (
        <div className="grid h-full w-full place-items-center bg-slate-900 text-lg font-semibold text-slate-300">
          {(name || '?').slice(0, 2).toUpperCase()}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 to-transparent px-2 py-1 text-xs font-medium text-white truncate">
        {name}
      </div>
    </div>
  );
}

/**
 * Floating video call participant bubbles rendered inside the room workspace.
 */
export default function VideoCallOverlay({
  inCall,
  localStream,
  identity,
  camEnabled,
  micEnabled,
  remotePeers,
  onToggleMic,
  onToggleCam,
  onLeave,
}) {
  if (!inCall) return null;

  return (
    <div className="pointer-events-auto absolute bottom-4 right-4 z-20 flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <VideoTile
          stream={localStream}
          name={`${identity.name} (you)`}
          color={identity.color}
          muted
          mirror
          camOff={!camEnabled}
        />
        {remotePeers.map((peer) => (
          <VideoTile
            key={peer.peerId}
            stream={peer.stream}
            name={peer.name}
            color={peer.color}
          />
        ))}
      </div>

      <div className="flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900/95 px-2.5 py-1.5 shadow-xl backdrop-blur">
        <button
          onClick={onToggleMic}
          className={`rounded-full px-3 py-1 text-xs font-medium transition ${
            micEnabled ? 'bg-slate-800 text-slate-200 hover:bg-slate-700' : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
          }`}
        >
          {micEnabled ? 'Mic on' : 'Mic muted'}
        </button>
        <button
          onClick={onToggleCam}
          className={`rounded-full px-3 py-1 text-xs font-medium transition ${
            camEnabled ? 'bg-slate-800 text-slate-200 hover:bg-slate-700' : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
          }`}
        >
          {camEnabled ? 'Cam on' : 'Cam off'}
        </button>
        <button
          onClick={onLeave}
          className="rounded-full bg-rose-600 px-3 py-1 text-xs font-medium text-white transition hover:bg-rose-500"
        >
          Leave
        </button>
      </div>
    </div>
  );
}
