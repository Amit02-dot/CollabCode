# CollabCode (MVP)

A real-time collaborative code editor for technical interviews, pair programming and teaching.
This is an early demo that shows the project has started. It includes:

- **Landing page** with the product pitch, a feature overview and the roadmap.
- **Live shared editor**: open a room, share the link, and edit the same file together.
  - Monaco editor with Python, JavaScript and C++ highlighting
  - Real-time sync with Yjs (conflict-free simultaneous editing)
  - Colored remote cursors with names, and a participant list
  - Shared language switch, copy-invite-link, automatic reconnect

Not built yet (shown as "Planned" on the site): accounts, video calls, AI assistant,
session replay, whiteboard, code execution and analytics.

## Run locally

Requires Node.js 20+.

```bash
# terminal 1: sync server on http://localhost:4000
cd server && npm install && npm run dev

# terminal 2: website on http://localhost:5173
cd client && npm install && npm run dev
```

Open http://localhost:5173, click **Start a demo room**, then open the same room link in a
second tab or browser to see edits sync.

## Structure

```
client/   React + Vite + Tailwind website
  src/pages/Landing.jsx         landing page
  src/pages/Room.jsx            editor workspace
  src/components/CollabEditor.jsx  Monaco + Yjs binding
  src/hooks/useCollabRoom.js    connection, presence, identity
server/   Node.js server
  src/index.js                  health endpoint + Yjs WebSocket relay at /yjs/<roomId>
```

The Vite dev server proxies `/api` and `/yjs` to the server on port 4000.

## Limitations

- Rooms are in memory: code is lost when the last person leaves or the server restarts.
- No login: anyone with a room link can join and edit.
