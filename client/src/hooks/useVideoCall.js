import { useCallback, useEffect, useRef, useState } from 'react';

const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

function rtcWsUrl(roomId) {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/rtc/${encodeURIComponent(roomId)}`;
}

/**
 * Manages a WebRTC mesh video/audio call for a collaborative room.
 */
export function useVideoCall(roomId, identity) {
  const [inCall, setInCall] = useState(false);
  const [joining, setJoining] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [localStream, setLocalStream] = useState(null);
  const [remotePeers, setRemotePeers] = useState([]);
  const [error, setError] = useState('');

  const wsRef = useRef(null);
  const localStreamRef = useRef(null);
  const pcsRef = useRef(new Map()); // peerId -> RTCPeerConnection
  const pendingCandidatesRef = useRef(new Map()); // peerId -> RTCIceCandidateInit[]
  const identityRef = useRef(identity);
  identityRef.current = identity;

  const upsertPeer = useCallback((peerId, patch) => {
    setRemotePeers((prev) => {
      const idx = prev.findIndex((p) => p.peerId === peerId);
      if (idx === -1) return [...prev, { peerId, name: 'Guest', color: '#60a5fa', stream: null, ...patch }];
      const next = [...prev];
      next[idx] = { ...next[idx], ...patch };
      return next;
    });
  }, []);

  const removePeer = useCallback((peerId) => {
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      pc.close();
      pcsRef.current.delete(peerId);
    }
    pendingCandidatesRef.current.delete(peerId);
    setRemotePeers((prev) => prev.filter((p) => p.peerId !== peerId));
  }, []);

  const leaveCall = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;

    for (const pc of pcsRef.current.values()) pc.close();
    pcsRef.current.clear();
    pendingCandidatesRef.current.clear();

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }

    setLocalStream(null);
    setRemotePeers([]);
    setInCall(false);
    setJoining(false);
  }, []);

  const createPeerConnection = useCallback((peerId) => {
    const existing = pcsRef.current.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pcsRef.current.set(peerId, pc);

    const stream = localStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    }

    pc.ontrack = (event) => {
      const [remoteStream] = event.streams;
      if (remoteStream) upsertPeer(peerId, { stream: remoteStream });
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'signal', to: peerId, data: { candidate: event.candidate } }));
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        removePeer(peerId);
      }
    };

    return pc;
  }, [removePeer, upsertPeer]);

  const joinCall = useCallback(async () => {
    if (inCall || joining) return;
    setError('');
    setJoining(true);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera/microphone access requires HTTPS or localhost.');
      setJoining(false);
      return;
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch (err) {
      if (err.name === 'NotFoundError' || err.name === 'OverconstrainedError') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
        } catch (audioErr) {
          setError(audioErr.message || 'Could not access microphone.');
          setJoining(false);
          return;
        }
      } else {
        setError(err.name === 'NotAllowedError' ? 'Camera/microphone permission denied.' : err.message || 'Could not start call.');
        setJoining(false);
        return;
      }
    }

    localStreamRef.current = stream;
    setLocalStream(stream);
    setMicEnabled(stream.getAudioTracks().some((t) => t.enabled));
    setCamEnabled(stream.getVideoTracks().some((t) => t.enabled));

    const ws = new WebSocket(rtcWsUrl(roomId));
    wsRef.current = ws;

    ws.onopen = () => {
      setJoining(false);
      setInCall(true);
      ws.send(JSON.stringify({ type: 'join', ...identityRef.current }));
    };

    ws.onerror = () => {
      setError('Could not connect to the video signaling server.');
      leaveCall();
    };

    ws.onclose = () => {
      if (wsRef.current === ws) leaveCall();
    };

    ws.onmessage = async (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'peers') {
        for (const peer of msg.peers) {
          upsertPeer(peer.peerId, { name: peer.name, color: peer.color });
          const pc = createPeerConnection(peer.peerId);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          ws.send(JSON.stringify({ type: 'signal', to: peer.peerId, data: { sdp: pc.localDescription } }));
        }
      } else if (msg.type === 'peer-joined') {
        upsertPeer(msg.peerId, { name: msg.name, color: msg.color });
      } else if (msg.type === 'peer-updated') {
        upsertPeer(msg.peerId, { name: msg.name, color: msg.color });
      } else if (msg.type === 'peer-left') {
        removePeer(msg.peerId);
      } else if (msg.type === 'signal') {
        const pc = createPeerConnection(msg.from);
        const { sdp, candidate } = msg.data || {};
        if (sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          const queued = pendingCandidatesRef.current.get(msg.from) || [];
          pendingCandidatesRef.current.delete(msg.from);
          for (const c of queued) await pc.addIceCandidate(new RTCIceCandidate(c));
          if (sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            ws.send(JSON.stringify({ type: 'signal', to: msg.from, data: { sdp: pc.localDescription } }));
          }
        } else if (candidate) {
          if (pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } else {
            const list = pendingCandidatesRef.current.get(msg.from) || [];
            list.push(candidate);
            pendingCandidatesRef.current.set(msg.from, list);
          }
        }
      }
    };
  }, [createPeerConnection, inCall, joining, leaveCall, removePeer, roomId, upsertPeer]);

  // Sync name/color changes while in a call.
  useEffect(() => {
    if (inCall && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'update-meta', ...identity }));
    }
  }, [inCall, identity]);

  // Clean up on unmount or room change.
  useEffect(() => leaveCall, [roomId, leaveCall]);

  const toggleMic = useCallback(() => {
    const tracks = localStreamRef.current?.getAudioTracks() || [];
    if (tracks.length === 0) return;
    const next = !tracks[0].enabled;
    tracks.forEach((t) => { t.enabled = next; });
    setMicEnabled(next);
  }, []);

  const toggleCam = useCallback(() => {
    const tracks = localStreamRef.current?.getVideoTracks() || [];
    if (tracks.length === 0) return;
    const next = !tracks[0].enabled;
    tracks.forEach((t) => { t.enabled = next; });
    setCamEnabled(next);
  }, []);

  return {
    inCall,
    joining,
    micEnabled,
    camEnabled,
    localStream,
    remotePeers,
    error,
    clearError: () => setError(''),
    joinCall,
    leaveCall,
    toggleMic,
    toggleCam,
  };
}
