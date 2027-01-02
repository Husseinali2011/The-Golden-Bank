# The Golden Bank — Politics & War Alliance Banking

Full-stack alliance banking platform for Politics & War featuring a shared banking engine, 3-side role architecture (Main Alliance, Offshore Holder, Members), automatic transaction hashtags, strict tax/deposit separation, auto-approved withdrawals within leader-configured limits, Locutus-compatible bank notes, admin spending analytics, queued syncing after banking actions, and a 5-minute periodic sync.

## Key Features

- **Main Alliance & Offshore Holder Architecture**: Track deposits, taxes, and member balances in the main alliance while managing reserves with an offshore holder.
- **Strict Tax Separation**: Taxes (`taxrecs`) are allocated 100% to the non-withdrawable alliance treasury and never credited to withdrawable member deposits.
- **Auto-Approved Withdrawals**: Member withdrawals from deposit balances within leader-set cash and per-resource limits approve automatically.
- **Member Grant Requests**: Members can request cash or resources from the alliance treasury for their own verified nation; grant requests reserve treasury funds and go through staff approval without using member deposits.
- **Separate Transfer Workflows**: Members use dedicated withdrawal and grant-request pages; authorized banking staff use a separate transfer page to send cash or resources to nations and alliances.
- **Locutus-Compatible Bank Notes**: Deposit/withdrawal notes follow `[Prefix] #tag | REF | Nation (#ID) | Detail` with bankrec reference normalization.
- **Queued Syncing**: Successful banking/game actions queue a coalesced full sync; periodic sync also runs every 5 minutes. Live trade prices, alliance holdings, members, transactions, taxes, offshore balances, and connected Firebase snapshots are refreshed.
- **Security & Admin Email Gate**:
  - 7-day `HttpOnly` cookie sessions with CSRF same-origin protection and AES-256-GCM server vault for API keys.
  - Owner (`#640402`) and Admin accounts must enter their registered email address every time they log in (no email code sent) and can change it anytime in **Profile / Preferences**.
- **Firebase Integration**: Configured for `thegoldenbank-80064` (Firestore default database + Analytics).

## Quick Start (Local)

```bash
npm install
cp .env.example .env
# Add PNW_API_KEY, SESSION_SECRET, ENCRYPTION_KEY, and optional settings in .env
npm run dev
```

App runs on `http://localhost:3000`.

## GitHub & Production Hosting

> **Why GitHub Pages shows a blank page:** This is a full-stack app with a Node.js/Express backend (`server.ts`) that handles Politics & War API calls, login sessions, encrypted API keys, and 5-minute auto-sync. GitHub Pages only serves static files—it does not run `npm run build` or `server.ts`. Host this GitHub repository on a Node.js host (**Render** using the included `render.yaml`, **Railway**, **Fly.io**, or **AI Studio Publish**) instead of GitHub Pages.

1. Push this repository to GitHub (`.env*` and `data/` are excluded via `.gitignore`).
2. Deploy the Express app to a Node host (Render, Railway, Fly.io, Cloud Run, VPS, etc.). GitHub Pages only serves static files and cannot handle the app's `/api/*` requests; using it without a separately hosted backend causes API errors such as HTTP 405.
3. Configure environment variables on your backend host:
   - `NODE_ENV=production`
   - `PORT=3000` (or host-assigned port)
   - `PNW_API_KEY` (Politics & War v3 API key)
   - `PNW_ALLIANCE_ID` (optional default alliance ID)
   - `SESSION_SECRET` (strong random string, 16+ chars)
   - `ENCRYPTION_KEY` (strong random string, 16+ chars)
   - `CORS_ORIGINS` (only when the frontend is on a different origin; comma-separated exact origins, e.g. `https://example.github.io`)
   - `DATA_DIR` (persistent disk mount path)
   The server will not start without a persistent main API key in `PNW_API_KEY` or the encrypted vault on persistent storage.
4. Build command:
   ```bash
   npm run build
   ```
5. Start command:
   ```bash
   npm start
   ```
6. If serving the frontend separately (including GitHub Pages), set `VITE_API_BASE_URL` to the backend origin at frontend build time, and add the frontend's exact origin to backend `CORS_ORIGINS`. Leave `VITE_API_BASE_URL` unset when the frontend and backend share an origin.
7. Firebase setup: in the **thegoldenbank-80064** Firebase Console, enable **Firestore (`(default)`)**, **Google Sign-In**, and publish `firestore.rules` (see `firebase-blueprint.json` for schema). Firestore intentionally denies unauthenticated requests; connect a verified Google account in the app rather than opening the rules.
8. Persistent storage: attach a disk to the backend (for Render, a mount path such as `/var/data`) and set `DATA_DIR` to that exact path. The bank store, encrypted API-key vault, and runtime session key are all stored there. Without a persistent disk, data and the saved main key can be lost on redeploy. Firestore is an optional cloud snapshot/backup, not the primary application database. The current app does not use Prisma or `DATABASE_URL`; `prisma/schema.prisma` is a future database blueprint only.

### GitHub Pages frontend

Deploy the backend first and keep all Politics & War keys and session/encryption secrets in the backend host's secret settings. GitHub Pages cannot run the Express API.

1. Set `CORS_ORIGINS=https://husseinali2011.github.io` on the backend and redeploy it.
2. In the repository's local `.env`, set only the public backend URL for the frontend:
   ```bash
   VITE_API_BASE_URL=https://YOUR-BACKEND.onrender.com
   ```
3. From the repository root, publish the frontend:
   ```bash
   npm install
   npm run deploy
   ```
4. In GitHub **Settings → Pages**, select the `gh-pages` branch and `/ (root)`. Verify the API at `https://YOUR-BACKEND.onrender.com/api/health` and the site at `https://husseinali2011.github.io/The-Golden-Bank/`.

## Commands

- `npm run dev` — Start Express + Vite dev server on port 3000.
- `npm run build` — Build production frontend bundle (`dist/`).
- `npm run deploy` — Publish the static frontend to GitHub Pages; this does not host the Express API. Configure a separate backend with `VITE_API_BASE_URL` and `CORS_ORIGINS`.
- `npm start` — Run production Express server (serves `dist/` when `NODE_ENV=production`).
- `npm test` — Run all unit tests.
- `npm run lint` — TypeScript type check (`tsc --noEmit`).
