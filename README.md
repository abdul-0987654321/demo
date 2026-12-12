# Social Posting Studio (IG, FB & TikTok MVP)

A lightweight Node.js (Express) + vanilla HTML/CSS/JS MVP web app for generating Instagram, Facebook, and TikTok captions with OpenAI ChatGPT and publishing or scheduling media posts directly via the Zernio API.

## Features

- **Connected Accounts Bar**: Fetches connected Instagram, Facebook Page, and TikTok accounts from Zernio (`GET /v1/accounts`).
- **Direct-to-Storage Media Upload**: Requests a Zernio presigned URL (`POST /v1/media/presign`) and uploads images (`JPG`, `PNG`) or videos (`MP4`, `MOV`) directly from the browser via `PUT` with a live progress bar—no media files are stored on the Node.js server.
- **ChatGPT AI Caption Generator**: Generates a German or English caption + 8–12 relevant hashtags tailored to your topic/notes and tone (`Friendly`, `Luxury`, `Promotional`) using the OpenAI API (`gpt-4o-mini` by default).
- **Publish Now or Schedule**: Publishes immediately or schedules posts (`Europe/Zurich` default, or selectable timezone) via Zernio (`POST /v1/posts`).
- **Local Post History & Live Status Sync**: Stores post records locally in `posts.json` and syncs live status and published platform URLs from Zernio (`GET /v1/posts/{id}`).

## Prerequisites

- **Node.js** v18+ (tested on v24)
- **OpenAI API Key** (`OPENAI_API_KEY`)
- **Zernio API Key** (`ZERNIO_API_KEY`) with Instagram, Facebook Page, and/or TikTok accounts connected in Zernio

## Quick Start

1. **Install dependencies:**

   ```bash
   npm install
   ```

2. **Configure environment variables:**

   Copy `.env.example` to `.env` and fill in your API keys:

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

   Edit `.env`:

   ```env
   PORT=3000
   OPENAI_API_KEY=sk-proj-...
   ZERNIO_API_KEY=sk_...
   ```

3. **Run the app:**

   ```bash
   npm start
   ```

4. Open **http://localhost:3000** in your browser.

## Project Structure

```text
├── index.js            # Express server & API routes
├── package.json
├── .env.example
├── posts.json          # Auto-created local JSON post history
├── src/
│   ├── openai.js       # OpenAI ChatGPT caption + hashtag generator
│   ├── store.js        # Atomic local JSON storage (posts.json)
│   └── zernio.js       # Zernio v1 API client
└── public/
    ├── index.html      # Single-page dashboard
    ├── styles.css      # Clean responsive styling
    └── app.js          # Direct presigned PUT upload & UI logic
```

## API Routes (Backend)

- `GET /health`, `GET /api/health` — Checks server status and whether API keys are configured.
- `GET /api/accounts` — Proxies Zernio `GET /v1/accounts` (filtered to Instagram, Facebook & TikTok).
- `POST /api/media/presign` — Proxies Zernio `POST /v1/media/presign` and returns `{ uploadUrl, publicUrl }`.
- `POST /api/captions/generate` — Generates caption + 8–12 hashtags via the `openai` SDK.
- `GET /api/posts` — Reads local post history from `posts.json`.
- `POST /api/posts` — Publishes or schedules via Zernio `POST /v1/posts` and saves to `posts.json`.
- `POST /api/posts/:id/sync` — Syncs a single post's status from Zernio `GET /v1/posts/{id}`.
- `POST /api/posts/sync-all` — Syncs all stored posts with Zernio.
