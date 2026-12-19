# Abdul Dev — Automated Social Media Posting & Dashboard

Standalone Node.js (ESM) + Express app that runs 100% automatically on a daily UTC schedule (2 posts/day), generating 5-slide `1080x1350` PNG carousels (or posting pre-split MP4 demo clips), publishing to Facebook Page & Instagram via **Zernio**, and sending daily HTML reports via **Resend**.

## Features

- **Zero-Approval Automation**: Runs automatically via `node-cron` (`CRON_SLOT_1`, `CRON_SLOT_2` in UTC) with mutex overlap protection.
- **28-Topic Continuous Rotation**: Tracks `nextTopicIndex` and `cycleNumber` in `data/state.json` and rotates continuously without repeating angles.
- **Pure Node.js Slide Renderer**: Generates crisp `1080x1350` PNGs using `sharp` + SVG templates (`#04342C` / `#E1F5EE` / `#9FE1CB`) with zero headless browser overhead.
- **Clip Days + Safe Fallback**: Topics `5`, `12`, `19`, `26` publish `clips/clip-1.mp4` .. `clip-4.mp4` (or automatically fall back to a 5-slide carousel if a clip file is missing).
- **Facebook-First + Instagram Ready**: Publishes to Facebook Page when `ZERNIO_FB_ACCOUNT_ID` is set, and automatically includes Instagram once `ZERNIO_IG_ACCOUNT_ID` is added.
- **Public Comment Auto-Reply (`npm run setup-comments`)**: Sets up keyword-triggered public `commentReply` automations in Zernio (no private DMs).
- **Resend Daily Email Reports**: Sends HTML run summaries (status, live post links, errors, next UTC/PKT schedule) to `NOTIFICATION_EMAIL`.
- **Keep-Alive**: Built-in `/health` self-ping every 4.5 minutes + `.github/workflows/keepalive.yml` every 10 minutes.

## Local Setup & Testing

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Create `.env` from `.env.example`:**
   ```bash
   cp .env.example .env
   ```
   Fill in `OPENAI_API_KEY`, `ZERNIO_API_KEY`, `ZERNIO_FB_ACCOUNT_ID`, `RESEND_API_KEY`, etc.

3. **Run a local dry-run test (generates 5 PNGs in `media/`):**
   ```bash
   # With OPENAI_API_KEY configured:
   npm run generate:test

   # Or offline with mock copy (no OpenAI key needed):
   npm run generate:test -- --mock
   ```

4. **Start the server & open dashboard:**
   ```bash
   npm start
   ```
   Visit `http://localhost:3000` and `http://localhost:3000/health`.

5. **Optional — Split demo videos & set up public comment replies:**
   ```bash
   npm run split-clips
   npm run setup-comments
   ```

## Render Deployment

1. Connect this GitHub repository to **Render** as a **Web Service** (or use `render.yaml` Blueprint).
2. Build Command: `npm install` · Start Command: `npm start` · Health Check Path: `/health`.
3. Add environment variables in Render Dashboard (`APP_BASE_URL`, `OPENAI_API_KEY`, `ZERNIO_API_KEY`, `ZERNIO_PROFILE_ID`, `ZERNIO_FB_ACCOUNT_ID`, `ZERNIO_IG_ACCOUNT_ID`, `RESEND_API_KEY`, `ADMIN_TOKEN`).
4. Keep `DRY_RUN=true` for initial verification, then set `DRY_RUN=false` to go live.
5. In GitHub repo **Settings → Secrets and variables → Actions**, add `RENDER_HEALTH_URL` (e.g. `https://your-app.onrender.com/health`) to enable `.github/workflows/keepalive.yml`.
