// CollabCode MVP server.
// Serves a health endpoint, a Yjs WebSocket endpoint (ws://host:4000/yjs/<roomId>),
// and a WebRTC signaling endpoint (ws://host:4000/rtc/<roomId>).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

const PORT = Number(process.env.PORT) || 4000;
const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const ROOM_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const docs = new Map(); // roomId -> SharedDoc
const rtcRooms = new Map(); // roomId -> Map<peerId, { ws, peerId, name, color }>

class SharedDoc extends Y.Doc {
  constructor(name) {
    super({ gc: true });
    this.name = name;
    this.conns = new Map(); // ws -> Set of awareness client ids it controls
    this.awareness = new awarenessProtocol.Awareness(this);
    this.awareness.setLocalState(null);

    this.awareness.on('update', ({ added, updated, removed }, origin) => {
      const ids = this.conns.get(origin);
      if (ids) {
        added.forEach((id) => ids.add(id));
        removed.forEach((id) => ids.delete(id));
      }
      const changed = added.concat(updated, removed);
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed));
      this.broadcast(encoding.toUint8Array(enc));
    });

    this.on('update', (update, origin) => {
      if (origin !== 'persistence') scheduleSave(this);
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      this.broadcast(encoding.toUint8Array(enc));
    });
  }

  broadcast(message) {
    for (const ws of this.conns.keys()) send(this, ws, message);
  }
}

const saveTimers = new Map();

function docFilePath(name) {
  return path.join(DATA_DIR, `${name}.yjs`);
}

function saveDocNow(doc) {
  const timer = saveTimers.get(doc.name);
  if (timer) {
    clearTimeout(timer);
    saveTimers.delete(doc.name);
  }
  try {
    fs.writeFileSync(docFilePath(doc.name), Y.encodeStateAsUpdate(doc));
  } catch (err) {
    console.error('failed to save room', doc.name, err.message);
  }
}

function scheduleSave(doc) {
  if (saveTimers.has(doc.name)) clearTimeout(saveTimers.get(doc.name));
  saveTimers.set(
    doc.name,
    setTimeout(() => {
      saveTimers.delete(doc.name);
      saveDocNow(doc);
    }, 400)
  );
}

function getDoc(name) {
  let doc = docs.get(name);
  if (!doc) {
    doc = new SharedDoc(name);
    const file = docFilePath(name);
    if (fs.existsSync(file)) {
      try {
        Y.applyUpdate(doc, fs.readFileSync(file), 'persistence');
      } catch (err) {
        console.error('failed to load room', name, err.message);
      }
    }
    docs.set(name, doc);
  }
  return doc;
}

function send(doc, ws, message) {
  if (ws.readyState !== ws.OPEN) return closeConn(doc, ws);
  ws.send(message, (err) => err && closeConn(doc, ws));
}

function closeConn(doc, ws) {
  const ids = doc.conns.get(ws);
  if (!ids) return;
  doc.conns.delete(ws);
  awarenessProtocol.removeAwarenessStates(doc.awareness, [...ids], null);
  if (doc.conns.size === 0) {
    // Last person left: persist state to disk before dropping from memory.
    saveDocNow(doc);
    doc.destroy();
    docs.delete(doc.name);
  }
  ws.close();
}

function handleMessage(doc, ws, data) {
  try {
    const decoder = decoding.createDecoder(new Uint8Array(data));
    const enc = encoding.createEncoder();
    switch (decoding.readVarUint(decoder)) {
      case MSG_SYNC:
        encoding.writeVarUint(enc, MSG_SYNC);
        syncProtocol.readSyncMessage(decoder, enc, doc, ws);
        if (encoding.length(enc) > 1) send(doc, ws, encoding.toUint8Array(enc));
        break;
      case MSG_AWARENESS:
        awarenessProtocol.applyAwarenessUpdate(doc.awareness, decoding.readVarUint8Array(decoder), ws);
        break;
    }
  } catch (err) {
    console.error('bad message', err.message);
  }
}

function setupConnection(ws, roomId) {
  ws.binaryType = 'arraybuffer';
  const doc = getDoc(roomId);
  doc.conns.set(ws, new Set());
  ws.on('message', (data) => handleMessage(doc, ws, data));
  ws.on('close', () => closeConn(doc, ws));

  // Keep-alive so dead connections get cleaned up.
  let alive = true;
  ws.on('pong', () => { alive = true; });
  const ping = setInterval(() => {
    if (!alive || !doc.conns.has(ws)) { clearInterval(ping); return closeConn(doc, ws); }
    alive = false;
    ws.ping();
  }, 30000);

  // Start the sync handshake and send current presence.
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, MSG_SYNC);
  syncProtocol.writeSyncStep1(enc, doc);
  send(doc, ws, encoding.toUint8Array(enc));
  const states = doc.awareness.getStates();
  if (states.size > 0) {
    const aw = encoding.createEncoder();
    encoding.writeVarUint(aw, MSG_AWARENESS);
    encoding.writeVarUint8Array(aw, awarenessProtocol.encodeAwarenessUpdate(doc.awareness, [...states.keys()]));
    send(doc, ws, encoding.toUint8Array(aw));
  }
}

function setupRtcConnection(ws, roomId) {
  const peerId = crypto.randomUUID();
  let room = rtcRooms.get(roomId);
  if (!room) {
    room = new Map();
    rtcRooms.set(roomId, room);
  }

  const sendJson = (targetWs, payload) => {
    if (targetWs.readyState === targetWs.OPEN) {
      targetWs.send(JSON.stringify(payload));
    }
  };

  const broadcastExcept = (excludeId, payload) => {
    const raw = JSON.stringify(payload);
    for (const [id, peer] of room.entries()) {
      if (id !== excludeId && peer.ws.readyState === peer.ws.OPEN) {
        peer.ws.send(raw);
      }
    }
  };

  const cleanup = () => {
    if (!room.has(peerId)) return;
    room.delete(peerId);
    broadcastExcept(peerId, { type: 'peer-left', peerId });
    if (room.size === 0) rtcRooms.delete(roomId);
  };

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join') {
      const existingPeers = [...room.values()].map(({ peerId: id, name, color }) => ({ peerId: id, name, color }));
      const name = typeof msg.name === 'string' ? msg.name.slice(0, 32) : 'Guest';
      const color = typeof msg.color === 'string' ? msg.color : '#60a5fa';
      room.set(peerId, { ws, peerId, name, color });
      sendJson(ws, { type: 'peers', selfId: peerId, peers: existingPeers });
      broadcastExcept(peerId, { type: 'peer-joined', peerId, name, color });
    } else if (msg.type === 'signal' && typeof msg.to === 'string') {
      const target = room.get(msg.to);
      if (target) sendJson(target.ws, { type: 'signal', from: peerId, data: msg.data });
    } else if (msg.type === 'update-meta') {
      const self = room.get(peerId);
      if (!self) return;
      if (typeof msg.name === 'string') self.name = msg.name.slice(0, 32);
      if (typeof msg.color === 'string') self.color = msg.color;
      broadcastExcept(peerId, { type: 'peer-updated', peerId, name: self.name, color: self.color });
    }
  });

  ws.on('close', cleanup);

  let alive = true;
  ws.on('pong', () => { alive = true; });
  const ping = setInterval(() => {
    if (!alive || ws.readyState !== ws.OPEN) {
      clearInterval(ping);
      cleanup();
      ws.close();
      return;
    }
    alive = false;
    ws.ping();
  }, 30000);
}

const app = express();
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: docs.size });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const match = pathname.match(/^\/(yjs|rtc)\/(.+)$/);
  const channel = match && match[1];
  const roomId = match && decodeURIComponent(match[2]);
  if (!roomId || !ROOM_ID.test(roomId)) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    if (channel === 'rtc') setupRtcConnection(ws, roomId);
    else setupConnection(ws, roomId);
  });
});

server.listen(PORT, () => {
  console.log(`CollabCode server listening on http://localhost:${PORT}`);
});
