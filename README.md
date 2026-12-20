# TeleIndex

Standalone 24/7 Telegram file indexing bot with a professional, time-wise web portal and admin dashboard.

## Key Features
- **Dual Indexing (No User Session Required):**
  - Real-time auto-indexing of new files posted in configured channels.
  - Historical backfill scan via Bot MTProto `get_messages` batching (`1..last_msg_id`) triggered from `/index` in Telegram or from the Web Admin panel.
- **Time-Wise Web Portal:** Newest-first chronological feed (`Today`, `Yesterday`, `This Week`, `Older`) with instant search, category filters, grid/list toggle, and dark/light themes.
- **Dual File Delivery:**
  - **Get via Bot:** Deep link with mandatory **Force Join** verification and DB-backed **persistent auto-delete**.
  - **Open in Channel:** Direct message link for users already in the channel.
- **Hybrid Dual-Deploy:** Run **All-in-One on Koyeb**, or **Split (Vercel Frontend + Koyeb Bot/API)** with zero code changes.

---

## Option 1: All-in-One on Koyeb (Recommended to Start)

1. Push this repository to GitHub (public or private).
2. In **Koyeb**, create a **Web Service** using **Docker** (it automatically uses the root `Dockerfile`, which builds `web/` and serves it from FastAPI alongside the Bot).
3. Add environment variables from `bot/.env.example`:
   - `BOT_TOKEN`, `API_ID`, `API_HASH`
   - `MONGO_URI` (MongoDB Atlas free M0 tier)
   - `ADMIN_IDS` (comma-separated Telegram user IDs)
   - `ADMIN_API_KEY` (secret for `/admin` web dashboard)
4. Expose port `8000`. Your portal, `/admin`, API, and Telegram Bot all run on your single Koyeb URL.

---

## Option 2: Split Deploy — Vercel (`web/`) + Koyeb (`bot/`)

1. Deploy the backend on **Koyeb** as above (and optionally set `ALLOWED_ORIGINS=https://your-site.vercel.app`).
2. Deploy `web/` to **Vercel** (either via `vercel --prod` from `web/` without linking GitHub, or by importing the repo with Root Directory `web`):
   - Set **1 environment variable**: `VITE_API_URL=https://your-koyeb-app.koyeb.app`

---

## Local Development

### Backend (`bot/`)
```bash
cd bot
python -m venv .venv
# Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env
python -m app.main
```

### Frontend (`web/`)
```bash
cd web
npm install
npm run dev
```
