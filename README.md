# CollabCode — Complete Beginner Guide, Workflow & Line-by-Line Code Explanation

This guide explains how **CollabCode** works from scratch, how the **backend** and **frontend** talk to each other (for both **real-time code editing** and **WebRTC video calls**), and what every line of code in every file does.

---

## 1. Big Picture: How CollabCode Works

CollabCode has two parts running at the same time:

1. **Frontend (`client/`, port `5173`)**: A React + Vite web app that renders the landing page, room workspace, Monaco code editor (VS Code's editor engine), and floating WebRTC video bubbles.
2. **Backend (`server/`, port `4000`)**: A Node.js + Express + WebSocket server that serves:
   - `GET /api/health` — health check endpoint
   - `ws://.../yjs/<roomId>` — **Yjs** binary relay for conflict-free collaborative code editing & cursor presence
   - `ws://.../rtc/<roomId>` — **WebRTC** JSON signaling relay so browsers can discover each other and start peer-to-peer video/audio calls

### Why Yjs for Code + WebRTC for Video?
- **Yjs (CRDT)** keeps the shared text document (`code`) and metadata (`meta`) in sync without conflicts even when multiple users type simultaneously.
- **WebRTC** sends live camera & microphone streams directly **peer-to-peer** between browsers once they exchange connection details (SDP offers/answers and ICE candidates) through the `/rtc/<roomId>` signaling server.

---

## 2. End-to-End Workflows

### A. Collaborative Code Editing Workflow (`/yjs/<roomId>`)

```mermaid
sequenceDiagram
    participant U1 as User 1 Browser (:5173)
    participant Vite as Vite Dev Proxy (:5173)
    participant Srv as Node Server (:4000)
    participant U2 as User 2 Browser

    U1->>Vite: Open http://localhost:5173 & click "Start a demo room"
    U1->>Vite: WebSocket connect ws://localhost:5173/yjs/<roomId>
    Vite->>Srv: Proxy WS upgrade to ws://localhost:4000/yjs/<roomId>
    Srv->>Srv: Validate roomId & create/fetch SharedDoc in memory
    Srv->>U1: Send SyncStep1 + existing Awareness states
    U1->>Srv: Reply SyncStep2 + local user identity (name, color)
    U1->>U1: First sync done -> seed Python starter code if empty

    U2->>Srv: Join same /room/<roomId> via WS
    Srv->>U2: Send current document + User 1 awareness
    U1->>Srv: Type in Monaco -> Yjs binary MSG_SYNC update
    Srv->>U2: Broadcast MSG_SYNC update -> U2 Monaco updates
    U2->>Srv: Move cursor -> Yjs binary MSG_AWARENESS update
    Srv->>U1: Broadcast MSG_AWARENESS -> U1 sees U2 cursor & name
```

### B. WebRTC Video Call Workflow (`/rtc/<roomId>`)

```mermaid
sequenceDiagram
    participant U1 as User 1 (Already in call)
    participant Srv as Node Signaling Server (/rtc/<roomId>)
    participant U2 as User 2 (Clicks "Join video")

    U2->>U2: getUserMedia() -> get local camera & mic stream
    U2->>Srv: Connect ws://.../rtc/<roomId> & send {type: "join", name, color}
    Srv->>U2: Reply {type: "peers", selfId, peers: [U1]}
    Srv->>U1: Broadcast {type: "peer-joined", peerId: U2, name, color}
    U2->>U2: Create RTCPeerConnection for U1 + add local tracks
    U2->>Srv: Send {type: "signal", to: U1, data: {sdp: offer}}
    Srv->>U1: Forward {type: "signal", from: U2, data: {sdp: offer}}
    U1->>U1: setRemoteDescription(offer) + createAnswer()
    U1->>Srv: Send {type: "signal", to: U2, data: {sdp: answer}}
    Srv->>U2: Forward {type: "signal", from: U1, data: {sdp: answer}}
    U1-->>U2: Exchange ICE candidates via {type: "signal", data: {candidate}}
    U1<<-->>U2: Direct P2P WebRTC audio/video streams (ontrack)
```

---

## 3. Backend Code — Line-by-Line Explanation

File: [server/src/index.js](file:///c:/Users/Amit/Downloads/collabcode/server/src/index.js) (275 lines)

### Imports & Constants (Lines 1–25)
- **Lines 1–3**: File header comments describing the 3 endpoints (`/api/health`, `/yjs/<roomId>`, `/rtc/<roomId>`).
- **Lines 4–8**: Built-in Node modules: `crypto` (unique `peerId`s), `fs`, `path`, `fileURLToPath` (for saving/loading `.yjs` room snapshots on disk), and `http` (shared HTTP + WebSocket port `4000`).
- **Lines 9–15**: `express`, `WebSocketServer` (`ws`), `Y` (`yjs`), `syncProtocol`/`awarenessProtocol` (`y-protocols`), and `encoding`/`decoding` (`lib0`).
- **Lines 17–22**: `PORT` (`4000`), `MSG_SYNC = 0`, `MSG_AWARENESS = 1`, `ROOM_ID` regex, and `DATA_DIR` (`server/data/`, created automatically with `fs.mkdirSync`).
- **Lines 24–25**: `docs` (`Map<roomId, SharedDoc>`) and `rtcRooms` (`Map<roomId, Map<peerId, ...>>`).

### `SharedDoc` Class (Lines 27–60)
- **Lines 27–33**: Extends `Y.Doc` with `{ gc: true }`, stores `this.name`, `this.conns` (`ws -> Set<clientId>`), and creates `Awareness` with server local state `null`.
- **Lines 35–46**: `this.awareness.on('update', ...)` — Tracks awareness IDs per socket, encodes `added`/`updated`/`removed` states with `MSG_AWARENESS` (`1`), and broadcasts to all sockets in the room.
- **Lines 48–54**: `this.on('update', (update, origin) => ...)` — Calls `scheduleSave(this)` (unless `origin === 'persistence'`), encodes the binary update with `MSG_SYNC` (`0`), and broadcasts to everyone in the room.
- **Lines 57–59**: `broadcast(message)` — Sends `message` to every socket in `this.conns`.

### Disk Persistence & Yjs Connection Helpers (Lines 62–175)
- **Lines 62–90**: `saveTimers`, `docFilePath(name)` (`server/data/<roomId>.yjs`), `saveDocNow(doc)` (writes `Y.encodeStateAsUpdate(doc)` to disk), and `scheduleSave(doc)` (debounces disk writes by 400ms).
- **Lines 92–107**: `getDoc(name)` — Returns existing `SharedDoc` or creates a new one; if `server/data/<name>.yjs` exists, loads it via `Y.applyUpdate(doc, ..., 'persistence')` so refreshing a tab or restarting the server preserves code and language.
- **Lines 109–112**: `send(doc, ws, message)` — Sends a message if `ws` is open; otherwise cleans up via `closeConn`.
- **Lines 114–126**: `closeConn(doc, ws)` — Removes `ws` from `doc.conns`, clears its awareness states, and if `doc.conns.size === 0` (last user left), calls `saveDocNow(doc)` before destroying `doc` and deleting it from `docs`.
- **Lines 128–145**: `handleMessage(doc, ws, data)` — Reads `MSG_SYNC` or `MSG_AWARENESS` from the binary `Uint8Array` and applies it to `doc` or `doc.awareness`.
- **Lines 147–175**: `setupConnection(ws, roomId)` — Sets `ws.binaryType = 'arraybuffer'`, attaches `message`/`close` handlers, runs a 30s ping/pong keep-alive, and sends initial `SyncStep1` + existing `awareness` states.

### WebRTC Signaling Handler `setupRtcConnection` (Lines 177–248)
- **Line 178**: Generates `peerId = crypto.randomUUID()`.
- **Lines 179–183**: Gets or creates the `room` Map in `rtcRooms`.
- **Lines 185–205**: `sendJson`, `broadcastExcept`, and `cleanup` (removes `peerId`, broadcasts `peer-left`, deletes empty room).
- **Lines 207–232**: `ws.on('message', ...)` handles `join` (`peers` + `peer-joined`), `signal` (forwards SDP offers/answers and ICE candidates), and `update-meta` (`peer-updated`).
- **Lines 234–247**: Cleans up on `close` and runs a 30s ping/pong heartbeat.

### HTTP Server, Upgrade Routing & Startup (Lines 250–275)
- **Lines 250–256**: Express `GET /api/health` and `WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 })`.
- **Lines 258–271**: `server.on('upgrade', ...)` routes `/rtc/<roomId>` to `setupRtcConnection` and `/yjs/<roomId>` to `setupConnection`.
- **Lines 273–275**: Starts listening on `PORT` (`4000`).

---

## 4. Frontend Code — Line-by-Line Explanation

### 4.1 `client/index.html` (Lines 1–13)
File: [client/index.html](file:///c:/Users/Amit/Downloads/collabcode/client/index.html)
- **Lines 1–8**: Standard HTML `<head>` with UTF-8, viewport, description, and `<title>CollabCode</title>`.
- **Line 10**: `<div id="root"></div>` — Mount point for React.
- **Line 11**: Loads `/src/main.jsx` as an ES module.

### 4.2 `client/vite.config.js` (Lines 1–15)
File: [client/vite.config.js](file:///c:/Users/Amit/Downloads/collabcode/client/vite.config.js)
- **Lines 1–6**: Enables React and Tailwind CSS v4 Vite plugins.
- **Lines 7–14**: Runs Vite on port `5173` and proxies `/api`, `/yjs` (WebSocket), and `/rtc` (WebSocket) to `localhost:4000`.

### 4.3 `client/src/styles/index.css` (Lines 1–18)
File: [client/src/styles/index.css](file:///c:/Users/Amit/Downloads/collabcode/client/src/styles/index.css)
- **Line 1**: Imports Tailwind CSS.
- **Lines 3–4**: Sets dark color-scheme, `bg-slate-950`, `text-slate-200`, and sans-serif font.
- **Lines 7–8**: Styles remote cursor bars (`.yRemoteSelectionHead`) and selection highlights (`.yRemoteSelection`) drawn by `y-monaco`.
- **Lines 11–18**: Styles reserved for line-level locking (`.cc-locked-line`, `.cc-locked-glyph`).

### 4.4 `client/src/main.jsx` (Lines 1–20)
File: [client/src/main.jsx](file:///c:/Users/Amit/Downloads/collabcode/client/src/main.jsx)
- **Lines 1–6**: Imports React, Router, `Landing`, `index.css`, and lazy-loads `Room.jsx` so Monaco isn't downloaded until someone opens a room.
- **Lines 8–19**: Renders routes inside `BrowserRouter` and `Suspense`: `/` → `Landing`, `/room/:roomId` → `Room`, `*` → `Landing`.

### 4.5 `client/src/components/Logo.jsx` (Lines 1–10)
File: [client/src/components/Logo.jsx](file:///c:/Users/Amit/Downloads/collabcode/client/src/components/Logo.jsx)
- **Lines 3–10**: Clickable `<Link to="/">` showing the indigo `</>` icon and `"CollabCode"`.

### 4.6 `client/src/pages/Landing.jsx` (Lines 1–135)
File: [client/src/pages/Landing.jsx](file:///c:/Users/Amit/Downloads/collabcode/client/src/pages/Landing.jsx)
- **Lines 5–26**: `FEATURES` and `ROADMAP` arrays rendered on the landing page.
- **Lines 28–32**: `newRoomId()` — Generates a random 8-char room ID using `crypto.getRandomValues`.
- **Lines 34–47**: `Landing` component — Handles **Start a demo room** (navigates to `/room/<newRoomId>`) and the **Join** form (extracts room ID from input or pasted URL, validates with regex, navigates to `/room/<id>`).
- **Lines 49–124**: Renders header, hero, feature grid, roadmap list, and footer.
- **Lines 127–135**: `StatusDot` pill component (`Done`, `Next`, `Planned`).

### 4.7 `client/src/hooks/useCollabRoom.js` (Lines 1–76)
File: [client/src/hooks/useCollabRoom.js](file:///c:/Users/Amit/Downloads/collabcode/client/src/hooks/useCollabRoom.js)
- **Lines 5–26**: Random identity generator (`COLORS`, `ADJECTIVES`, `ANIMALS`) + `loadIdentity()` / `saveIdentity()` using `localStorage` (`'cc-identity'`).
- **Lines 28–31**: `wsBaseUrl()` — Returns `ws://<host>/yjs` (or `wss://` on HTTPS).
- **Lines 34–76**: `useCollabRoom(roomId, identity)`:
  - Creates a `Y.Doc` and `WebsocketProvider(wsBaseUrl(), roomId, doc)`.
  - Listens for `status`, `sync`, and `awareness` `change` events to track `status`, `synced`, and `participants`.
  - Updates `room.awareness.setLocalStateField('user', identity)` whenever `identity` changes.
  - Cleans up provider and doc on unmount or `roomId` change.

### 4.8 `client/src/hooks/useVideoCall.js` (Lines 1–241)
File: [client/src/hooks/useVideoCall.js](file:///c:/Users/Amit/Downloads/collabcode/client/src/hooks/useVideoCall.js)
- **Lines 3–8**: Configures Google's public STUN server (`ICE_SERVERS`) and builds the `/rtc/<roomId>` WebSocket URL (`rtcWsUrl`).
- **Lines 13–27**: State & refs:
  - State: `inCall`, `joining`, `micEnabled`, `camEnabled`, `localStream`, `remotePeers`, `error`.
  - Refs: `wsRef` (signaling socket), `localStreamRef`, `pcsRef` (`Map<peerId, RTCPeerConnection>`), `pendingCandidatesRef` (queues ICE candidates that arrive before `setRemoteDescription` completes), `identityRef`.
- **Lines 29–47**: `upsertPeer` updates/adds a peer in `remotePeers`; `removePeer` closes that peer's `RTCPeerConnection`, clears queued candidates, and removes them from `remotePeers`.
- **Lines 49–66**: `leaveCall` closes the signaling WebSocket, closes all `RTCPeerConnection`s, stops all local camera/mic tracks, and resets state.
- **Lines 68–98**: `createPeerConnection(peerId)`:
  - Creates an `RTCPeerConnection({ iceServers: ICE_SERVERS })`.
  - Attaches all local audio/video tracks (`pc.addTrack`).
  - `pc.ontrack`: saves incoming remote `MediaStream` into `remotePeers`.
  - `pc.onicecandidate`: sends discovered ICE network candidates to `peerId` via the signaling WebSocket.
  - `pc.onconnectionstatechange`: cleans up the peer if the connection fails or closes.
- **Lines 100–199**: `joinCall()`:
  - **Lines 105–128**: Requests `getUserMedia({ video: true, audio: true })`. If no camera is found (`NotFoundError`/`OverconstrainedError`), falls back to audio-only (`{ video: false, audio: true }`). Shows clear errors if permission is denied or `mediaDevices` is unavailable.
  - **Lines 130–142**: Saves `localStream`, opens WebSocket to `/rtc/<roomId>`, and sends `{ type: 'join', ...identity }` on `open`.
  - **Lines 153–198**: Handles signaling messages:
    - `peers`: For each peer already in the call, creates an `RTCPeerConnection`, creates an SDP `offer`, and sends it to them.
    - `peer-joined` / `peer-updated`: Adds/updates peer metadata.
    - `peer-left`: Calls `removePeer`.
    - `signal`: Applies incoming SDP (`offer` or `answer`), flushes any queued ICE candidates, and if it was an `offer`, creates & sends back an `answer`. If it's an ICE `candidate`, adds it (or queues it if `remoteDescription` isn't set yet).
- **Lines 202–209**: Broadcasts `update-meta` if the user renames themselves during a call, and runs `leaveCall` on unmount or room change.
- **Lines 211–225**: `toggleMic` and `toggleCam` flip `track.enabled` on local audio/video tracks.
- **Lines 227–240**: Returns call state and controls to `Room.jsx`.

### 4.9 `client/src/components/VideoCallOverlay.jsx` (Lines 1–101)
File: [client/src/components/VideoCallOverlay.jsx](file:///c:/Users/Amit/Downloads/collabcode/client/src/components/VideoCallOverlay.jsx)
- **Lines 3–36**: `VideoTile` component — Attaches a `MediaStream` to a `<video>` element's `srcObject`, mirrors local video (`-scale-x-100`), shows initials when video is off or audio-only, and displays the participant's name and colored border.
- **Lines 41–101**: `VideoCallOverlay` component — When `inCall` is true, renders a floating bottom-right overlay with the local `VideoTile`, all `remotePeers` `VideoTile`s, and a pill toolbar with **Mic on/muted**, **Cam on/off**, and **Leave** buttons.

### 4.10 `client/src/components/CollabEditor.jsx` (Lines 1–54)
File: [client/src/components/CollabEditor.jsx](file:///c:/Users/Amit/Downloads/collabcode/client/src/components/CollabEditor.jsx)
- **Lines 7–11**: Configures Monaco web workers (`tsWorker` for JS/TS, `editorWorker` for others).
- **Lines 13–17**: `LANGUAGES` — Python, JavaScript, and C++ labels + Two Sum starter code.
- **Lines 20–54**: Creates the Monaco editor once per `room`, binds it to `room.doc.getText('code')` and `room.awareness` via `MonacoBinding`, and updates syntax highlighting when `language` changes.

### 4.11 `client/src/pages/Room.jsx` (Lines 1–209)
File: [client/src/pages/Room.jsx](file:///c:/Users/Amit/Downloads/collabcode/client/src/pages/Room.jsx)
- **Lines 11–24**: `Room()` validates `:roomId` from the URL and renders `<Workspace roomId={roomId} />`.
- **Lines 26–31**: Initializes `identity`, `useCollabRoom(roomId, identity)`, `useVideoCall(roomId, identity)`, `language`, and `copied`.
- **Lines 34–55**: Syncs shared `language` via `room.doc.getMap('meta')` and seeds Python starter code once `synced` is true if the room is empty.
- **Lines 57–88**: `changeLanguage`, `rename`, and `copyLink` handlers.
- **Lines 90–106**: Generates dynamic CSS (`cursorCss`) for each remote user's cursor bar, selection highlight, and name tag.
- **Lines 110–155**: Header with `Logo`, `roomId`, **Copy invite link**, connection status indicator, **Join video** / **Leave call** button, and **Language** selector.
- **Lines 157–162**: Dismissible error banner if `call.error` is set (e.g., camera/mic permission denied).
- **Lines 164–183**: Main workspace containing the loading overlay, `<CollabEditor />`, and `<VideoCallOverlay />`.
- **Lines 185–205**: Sidebar listing all room participants and a `you · rename` button.
