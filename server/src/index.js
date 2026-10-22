// CollabCode MVP server.
// Serves a health endpoint and a Yjs WebSocket endpoint (ws://host:4000/yjs/<roomId>)
// compatible with the y-websocket browser provider. Documents live in memory only.
import http from 'node:http';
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

const docs = new Map(); // roomId -> SharedDoc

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

    this.on('update', (update) => {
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

function getDoc(name) {
  let doc = docs.get(name);
  if (!doc) {
    doc = new SharedDoc(name);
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
    // Last person left: drop the document from memory.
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

const app = express();
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: docs.size });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const match = pathname.match(/^\/yjs\/(.+)$/);
  const roomId = match && decodeURIComponent(match[1]);
  if (!roomId || !ROOM_ID.test(roomId)) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => setupConnection(ws, roomId));
});

server.listen(PORT, () => {
  console.log(`CollabCode server listening on http://localhost:${PORT}`);
});
