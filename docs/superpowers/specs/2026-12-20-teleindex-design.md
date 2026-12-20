# TeleIndex — Design Document

**Date:** 2026-12-20  
**Status:** Draft (Pending Builder Check & User Approval)  
**Target Directory:** `C:\Users\amit\.gemini\antigravity\scratch\teleindex`

---

## 1. Intent & Why

Build a standalone, brand-new Telegram file indexing system (**TeleIndex**) that separates and upgrades the indexing concept from the Hydra Forward Bot into a dedicated 24/7 background service with a clean, professional, website-like frontend.

Instead of browsing messy chat history or relying on bot commands alone, visitors get a fast, modern, searchable web portal organized **time-wise** (newest drops first). Clicking any file lets them either **Get via Bot** (with mandatory Force Join verification and automatic message deletion after a configurable timer) or **Open in Channel** directly if they are already a member.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Dual Indexing (No User Session Required):**
  - **Real-time Auto-Indexing:** Automatically indexes new files posted in configured Telegram channels/groups as soon as they arrive.
  - **On-Demand Historical Backfill:** Admin can trigger a scan of old channel messages (by forwarding the latest message or providing a message link/ID) using Telegram Bot MTProto `get_messages` batching from `1` to `last_msg_id` — zero `STRING_SESSION` / user account required.
- **Time-Wise Professional Web Portal:**
  - Chronological newest-first feed (grouped/labeled by recency such as Today, Yesterday, This Week, Older) with instant search, file-type filters (Video, Document, Archive, Audio, App/APK, Other), size/metadata display, and a polished, responsive UI.
- **Dual File Delivery Flow:**
  - **Get via Bot:** Deep link (`https://t.me/<bot_username>?start=file_<short_id>`) opens the bot, enforces **Force Join** across configured channels, sends the file to the user's DM, and **auto-deletes** it after a configurable duration.
  - **Open in Channel:** Direct Telegram link (`https://t.me/<username>/<msg_id>` or `https://t.me/c/<internal_id>/<msg_id>`) for users already in the channel.
- **Dual-Deploy Flexibility (Zero Code Changes):**
  - Works **All-in-One on Koyeb** (FastAPI serves both the API and the built React frontend from the same origin) **OR Split** (**Vercel** hosts `web/` + **Koyeb** hosts `bot/` + API).
- **Admin Control:**
  - Manage source channels, Force Join channels, auto-delete timer, trigger/monitor historical backfill scans, and hide/delete indexed items.

### Non-Goals
- **No Server-Side File Hosting or Streaming Proxy:** Files remain stored on Telegram; the server only stores and serves metadata.
- **No User Session (`STRING_SESSION`):** Indexing uses `BOT_TOKEN` + `API_ID` + `API_HASH` with the bot added as an admin to target channels.
- **No Channel-Wise Folder Tree in Public UI:** The public portal is strictly time-wise + search/type-filter driven.

### Anti-Goals
- Losing scheduled auto-delete timers when the Koyeb container restarts.
- Exposing `BOT_TOKEN`, `API_ID`, `API_HASH`, `MONGO_URI`, or admin secrets to the frontend or Vercel.
- Building a clunky, table-only, or "raw bot dump" UI instead of a professional web product.

---

## 3. Constraints

- **Hosting:** Koyeb free/starter persistent container runs 24/7 for the Python bot + FastAPI server; Vercel (optional) serves static React/Vite assets via CDN without requiring GitHub OAuth connection (can deploy via `vercel` CLI or public repo import).
- **Database:** MongoDB Atlas (free M0 tier) for persistent file metadata, channels, settings, backfill job state, and pending auto-delete schedules.
- **Telegram Bot API / MTProto Limits:** Bots cannot call `get_chat_history`, so historical backfill must iterate message IDs (`1..last_msg_id`) in batches of up to 200 via MTProto `get_messages`, respecting `FloodWait` delays. Bot must be an admin in source channels and Force Join channels.

---

## 4. Approaches Considered & Chosen

### Approaches Considered
1. **Split Monorepo (Vercel Frontend + Koyeb Bot/API):** Ultra-fast CDN frontend on Vercel, 24/7 worker on Koyeb, secrets isolated on Koyeb. Trade-off: two deployments.
2. **All-in-One Service on Koyeb:** Single Docker container running FastAPI + Bot + static frontend. Trade-off: single deployment, web and bot share container resources.
3. **Serverless-Only (Vercel/Netlify Only) — Rejected:** Serverless functions time out on long historical scans and cannot reliably run persistent background auto-delete loops.

### Chosen Approach: Hybrid Dual-Deploy Monorepo
We combine Approaches 1 and 2 into a single monorepo (`bot/` + `web/`):
- `web/` reads `import.meta.env.VITE_API_URL || ""`.
- **On Koyeb Alone:** Multi-stage `Dockerfile` builds `web/` into `web/dist` and copies it into the Python container; FastAPI serves `web/dist` at `/` and API routes at `/api/*` (same-origin, `VITE_API_URL` empty).
- **On Vercel + Koyeb:** Deploy `web/` to Vercel with `VITE_API_URL=https://<your-app>.koyeb.app`. FastAPI enables CORS via `ALLOWED_ORIGINS` env var so Vercel talks to Koyeb seamlessly.

---

## 5. System Architecture & Key Flows

### Repository Structure
- `bot/` — Python 3.11+ service (FastAPI + Hydrogram/Pyrogram + Motor async MongoDB driver)
- `web/` — React + TypeScript + Vite + Tailwind CSS frontend
- `Dockerfile` — Multi-stage build for All-in-One Koyeb deployment (also runs Bot + API when frontend is on Vercel)

### Telegram Bot (`bot/`)
1. **Real-Time Listener:** Listens to `channel_post` / `message` updates in chats registered as `index_source` (and optionally direct forwards from admins). Extracts metadata (`document`, `video`, `audio`, `animation`, `photo` if enabled) and upserts into `files`.
2. **Historical Backfill Scanner:**
   - Triggered via Bot command (`/index` + forwarded last message or `t.me/...` link) or Admin Web UI (providing `chat_id` + `end_msg_id`).
   - Runs as a background `asyncio.Task` tracked in `index_jobs`. Fetches messages in batches of 200 (`start_id` to `end_id`), handles `FloodWait`, skips non-media/deleted messages, deduplicates, and updates progress in DB.
3. **Delivery & Force Join (`/start file_<short_id>`):**
   - Looks up `short_id` in `files` (rejects if missing or `hidden: true`).
   - Checks `get_chat_member` across all channels marked `force_join` or `both`.
   - If user is not a member of any required channel, replies with inline join buttons + a **"Verify & Get File"** callback button (`verify_<short_id>`).
   - Once verified, copies/sends the media to the user's DM with a footer noting the auto-delete timer, increments `clicks`, and inserts a record into `pending_deletes` (`chat_id`, `message_id`, `delete_at`).
4. **Persistent Auto-Delete Worker:**
   - Background `asyncio` loop running every 15 seconds: queries `pending_deletes` where `delete_at <= utcnow()`, deletes the Telegram messages (ignoring already-deleted/forbidden errors), and removes the DB records. Survives restarts cleanly.

### Backend API (`bot/` — FastAPI)
- `GET /api/health` — Service & bot status.
- `GET /api/public-config` — Site title, subtitle, `bot_username` (used to construct `t.me/<bot>?start=file_<short_id>` links dynamically).
- `GET /api/files` — Paginated time-wise feed (`page`, `limit`, `q` search, `category`, `sort=newest|oldest|largest`).
- `GET /api/files/{short_id}` — Single file details.
- `GET /api/stats` — Total files, total size, category counts, recent 24h count.
- **Admin Endpoints** (protected by `X-Admin-Key` header matching `ADMIN_API_KEY` env var):
  - `GET /api/admin/channels`, `POST /api/admin/channels`, `DELETE /api/admin/channels/{chat_id}`
  - `POST /api/admin/backfill` (start scan), `GET /api/admin/jobs` (live scan progress), `POST /api/admin/jobs/{job_id}/cancel`
  - `PATCH /api/admin/settings` (update `auto_delete_seconds`, `site_title`, `site_subtitle`)
  - `PATCH /api/admin/files/{short_id}` (toggle `hidden` or edit `file_name`), `DELETE /api/admin/files/{short_id}`

### Web Frontend (`web/`)
- **Public Portal (`/`):**
  - Clean header with brand name, live stats badge (total indexed files), and theme toggle (Dark/Light).
  - Sticky search bar + category filter pills (`All`, `Video`, `Document`, `Archive`, `Audio`, `App`, `Other`).
  - Time-wise grouped feed (Today, Yesterday, This Week, Older) with Grid/List view toggle.
  - Clicking a file opens a sleek detail modal/drawer showing file name, size, type badge, caption, indexed timestamp, and two primary action buttons:
    - **Get via Bot** (primary CTA -> opens `t.me/<bot>?start=file_<short_id>`)
    - **Open in Channel** (secondary CTA -> opens channel message link)
- **Admin Panel (`/admin`):**
  - Passkey/API-key login screen (stored in `sessionStorage`).
  - Tabs for **Channels & Force Join**, **Backfill Scanner** (start & monitor progress), **Settings** (auto-delete timer, site title), and **Manage Files** (hide/delete/rename).

---

## 6. Data Model (MongoDB)

- **`files`**: `short_id` (unique), `chat_id`, `message_id`, `channel_title`, `channel_username`, `file_id`, `file_unique_id`, `file_name`, `file_size`, `mime_type`, `category`, `caption`, `message_date` (UTC), `indexed_at` (UTC), `hidden` (bool), `clicks` (int). Compound unique index on `(chat_id, message_id)`, descending index on `message_date`, text index on `(file_name, caption)`.
- **`channels`**: `chat_id` (unique), `title`, `username`, `invite_link`, `role` (`index_source` | `force_join` | `both`), `added_at`.
- **`settings`**: `_id: "global"`, `auto_delete_seconds` (int, default `300`), `site_title`, `site_subtitle`.
- **`index_jobs`**: `job_id`, `chat_id`, `start_msg_id`, `end_msg_id`, `current_msg_id`, `indexed_count`, `skipped_count`, `status`, `started_at`, `updated_at`, `error`.
- **`pending_deletes`**: `chat_id`, `message_id`, `delete_at` (indexed).

---

## 7. Builder Calls & Open Details Left to Builder

- **Builder's Call:** Exact visual design tokens (colors, typography, spacing), pagination size (recommended: 24 items per page), exact FloodWait backoff strategy, and MongoDB connection pooling / retry settings.
- **Setup Docs:** Include a clear `README.md` with step-by-step env vars and deployment instructions for both **Only Koyeb** and **Vercel + Koyeb**.
