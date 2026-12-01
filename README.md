# Identiko Cyber IQ

 Trivia demo built with Next.js, TypeScript and Tailwind CSS.

## Run

Use Node.js 22.18+ (tested with Node 24).

```sh
npm install
npm run dev
```

Open http://localhost:3000. On Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm`.

Enter a name, answer five scenarios with 30 seconds each, review your score and explanations, scan the local QR code to take your results on your phone, then restart.

## Saving, Sync & Sharing

- **Compact local logs**: Each completed round writes a compact `SessionRecord` (~170 bytes, including the participant's name) under its own `localStorage` key (`identiko-cyber-iq-session:v1:<id>`) plus a small index key (`identiko-cyber-iq-sessions:index:v1`) and requests browser persistent storage via `navigator.storage.persist()`.
- **Offline-first background sync**: Completed sessions post idempotently by `id` to `POST /api/sessions`. Failed or offline posts stay queued in `identiko-cyber-iq-sync-queue:v1` and retry automatically when the network returns or from `/staff`. On Vercel, configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or Vercel KV `KV_REST_API_URL` / `KV_REST_API_TOKEN`) to persist synced sessions in Upstash Redis.
- **Staff backup (`/staff`)**: View local session counts, persistent storage and sync status, search by booth code or name, retry pending syncs, and export all records as JSON or CSV at the end of each event day.
- **Stateless QR sharing (`/r#<base64url>`)**: The results screen generates a local SVG QR code (no CDN calls) encoding the compact session record into the URL fragment. Fragments are never sent to a server, and the page renders the participant's name, score, learning tips, and review from the link alone.

## Verify

```sh
npm test
npm run lint
npm run build
npm run test:browser
```

Unit tests cover scoring, deadline transitions, duplicate submission, compact session persistence, offline sync retries, fragment round-trips, and exports. Browser tests use installed Microsoft Edge, start the production build on port 3100, and cover keyboard use, timer expiry, restart, QR/stateless `/r` rendering, `/staff` backup/export, idempotent `/api/sessions`, and mobile/desktop overflow. Run the build before browser tests.
