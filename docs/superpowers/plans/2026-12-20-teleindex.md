# TeleIndex Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build TeleIndex — a standalone 24/7 Telegram file indexing bot (real-time + historical backfill, Force Join delivery, persistent auto-delete) paired with a professional time-wise web portal and admin dashboard that deploys either All-in-One on Koyeb or Split on Vercel + Koyeb.

**Architecture:** A monorepo with `bot/` (Python 3.11+, FastAPI, Hydrogram/Pyrogram MTProto bot, Motor async MongoDB) and `web/` (React, TypeScript, Vite, Tailwind CSS). `web/` defaults `VITE_API_URL` to `""` (same-origin when served by FastAPI on Koyeb) and supports cross-origin API calls via `VITE_API_URL` when hosted separately on Vercel.

**Tech Stack:** Python 3.11+, FastAPI, Uvicorn, Hydrogram (or Pyrogram), Motor (MongoDB async), Pydantic v2, Pytest, React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, Docker.

**Spec:** `docs/superpowers/specs/2026-12-20-teleindex-design.md`

## Global Constraints

- No Telegram user session (`STRING_SESSION`) is required; all indexing and delivery use `BOT_TOKEN` + `API_ID` + `API_HASH`.
- No server-side file hosting or streaming proxy; only metadata is stored in MongoDB Atlas.
- Public web feed is strictly time-wise (newest-first chronological grouping) with search and category filters — no channel-wise folder tree.
- Auto-delete timers must be persisted in MongoDB (`pending_deletes`) so container restarts do not orphan scheduled deletions.
- `BOT_TOKEN`, `API_ID`, `API_HASH`, `MONGO_URI`, and `ADMIN_API_KEY` must never be exposed to `web/` or Vercel.
- Zero-code-change dual-deploy: `VITE_API_URL || ""` supports both Koyeb All-in-One (same-origin) and Vercel + Koyeb (cross-origin with `ALLOWED_ORIGINS`).

## Review Focus

- **Private channel `Open in Channel` link format:** Private supergroups/channels have `chat_id` like `-1001234567890` and no `username`; link must strip `-100` to `https://t.me/c/1234567890/<msg_id>`, whereas public channels use `https://t.me/<username>/<msg_id>`.
- **Force Join check when user has not joined or bot lacks admin:** `get_chat_member` raises `UserNotParticipant` (not joined) or `ChatAdminRequired`; missing membership must prompt join buttons + Verify button rather than crashing.
- **Hidden or deleted file requested via deep link:** `/start file_<short_id>` for a `hidden: true` or non-existent `short_id` must return a clean "File not found or unavailable" message without leaking metadata.
- **Empty or non-media messages during backfill:** `get_messages` returns service messages, text-only messages, or deleted (`empty=True`) messages; scanner must skip them cleanly without aborting the batch.
- **Backfill `FloodWait` & cancellation:** Telegram `FloodWait(value=X)` during batch scanning must sleep `X + 1` seconds and resume; admin cancellation must stop the task cleanly and mark job `cancelled`.

---

### Task 1: Project Scaffolding, Config & MongoDB Store (`bot/`)

**Files:**
- Create: `.gitignore`
- Create: `bot/requirements.txt`
- Create: `bot/requirements-dev.txt`
- Create: `bot/app/__init__.py`
- Create: `bot/app/config.py`
- Create: `bot/app/models.py`
- Create: `bot/app/db.py`
- Test: `bot/tests/test_db_and_config.py`

**Interfaces:**
- Produces:
  - `Settings` (Pydantic BaseSettings in `bot/app/config.py`) and `get_settings() -> Settings`
  - `FileDoc`, `ChannelDoc`, `GlobalSettingsDoc`, `IndexJobDoc`, `PendingDeleteDoc` (Pydantic models in `bot/app/models.py`)
  - `Database` class in `bot/app/db.py` with:
    - `ensure_indexes() -> None`
    - `upsert_file(doc: dict) -> tuple[str, bool]` (returns `(short_id, created)`)
    - `get_file(short_id: str, include_hidden: bool = False) -> dict | None`
    - `list_files(page: int, limit: int, q: str | None, category: str | None, sort: str, include_hidden: bool = False) -> tuple[list[dict], int]`
    - `increment_clicks(short_id: str) -> None`
    - `update_file(short_id: str, updates: dict) -> dict | None`
    - `delete_file(short_id: str) -> bool`
    - `get_stats() -> dict`
    - `upsert_channel(doc: dict) -> dict`, `list_channels(role: str | None = None) -> list[dict]`, `delete_channel(chat_id: int) -> bool`
    - `get_global_settings() -> dict`, `update_global_settings(updates: dict) -> dict`
    - `create_job(doc: dict) -> dict`, `update_job(job_id: str, updates: dict) -> None`, `get_job(job_id: str) -> dict | None`, `list_jobs(limit: int = 20) -> list[dict]`
    - `add_pending_delete(chat_id: int, message_id: int, delete_at: datetime) -> None`, `pop_due_deletes(now: datetime) -> list[dict]`, `remove_pending_delete(doc_id: Any) -> None`

- [ ] **Step 1: Initialize git & create `.gitignore`, `bot/requirements.txt`, `bot/requirements-dev.txt`**

Create `.gitignore` (ignoring `.env`, `bot/.venv/`, `web/node_modules/`, `web/dist/`, `__pycache__/`, `.pytest_cache/`), `bot/requirements.txt` (`fastapi`, `uvicorn[standard]`, `hydrogram`, `tgcrypto`, `motor`, `pydantic-settings`, `python-dotenv`), and `bot/requirements-dev.txt` (`pytest`, `pytest-asyncio`, `httpx`, `mongomock-motor`).

- [ ] **Step 2: Write failing tests for config & `Database` CRUD + time-wise listing**

```python
import pytest
from datetime import datetime, timezone, timedelta
from mongomock_motor import AsyncMongoMockClient
from app.db import Database

@pytest.mark.asyncio
async def test_upsert_and_list_files_time_wise():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_test"])
    await db.ensure_indexes()

    now = datetime.now(timezone.utc)
    sid1, created1 = await db.upsert_file({
        "chat_id": -1001, "message_id": 10, "file_id": "f1",
        "file_unique_id": "u1", "file_name": "Alpha.mkv",
        "file_size": 1024, "mime_type": "video/x-matroska",
        "category": "video", "caption": "HD movie",
        "message_date": now - timedelta(hours=2),
    })
    sid2, created2 = await db.upsert_file({
        "chat_id": -1001, "message_id": 11, "file_id": "f2",
        "file_unique_id": "u2", "file_name": "Guide.pdf",
        "file_size": 512, "mime_type": "application/pdf",
        "category": "document", "caption": "Python notes",
        "message_date": now,
    })
    assert created1 is True and created2 is True
    assert sid1 != sid2

    items, total = await db.list_files(page=1, limit=10, q=None, category=None, sort="newest")
    assert total == 2
    assert items[0]["short_id"] == sid2

    items_q, total_q = await db.list_files(page=1, limit=10, q="guide", category="document", sort="newest")
    assert total_q == 1
    assert items_q[0]["file_name"] == "Guide.pdf"
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd bot; pytest tests/test_db_and_config.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app'`

- [ ] **Step 4: Implement `bot/app/config.py`, `bot/app/models.py`, and `bot/app/db.py`**

Implement `Settings` (parsing `ADMIN_IDS` and `ALLOWED_ORIGINS` comma-separated strings), Pydantic models, and `Database` with Motor async operations, `secrets.token_urlsafe(6)` short IDs, regex/text fallback search, and `pending_deletes` helpers.

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd bot; pytest tests/test_db_and_config.py -v`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add .gitignore bot/
git commit -m "feat(bot): scaffold project, config, models, and MongoDB store"
```

---

### Task 2: Metadata Extractor & Telegram Link Helpers (`bot/`)

**Files:**
- Create: `bot/app/extractor.py`
- Test: `bot/tests/test_extractor.py`

**Interfaces:**
- Consumes: `Message` object (duck-typed for unit tests)
- Produces:
  - `categorize_file(file_name: str, mime_type: str | None) -> str` (`video|document|archive|audio|image|app|other`)
  - `build_channel_link(chat_id: int, message_id: int, username: str | None) -> str`
  - `parse_telegram_link(link: str) -> tuple[str | int, int] | None` (parses `https://t.me/c/123456/789` -> `(-100123456, 789)` and `https://t.me/mychan/789` -> `("mychan", 789)`)
  - `extract_file_metadata(message: Any) -> dict | None`

- [ ] **Step 1: Write failing tests for extractor, private/public channel links, and link parser**

```python
from types import SimpleNamespace
from datetime import datetime, timezone
from app.extractor import build_channel_link, parse_telegram_link, extract_file_metadata

def test_channel_links_public_and_private():
    assert build_channel_link(-1001234567890, 42, None) == "https://t.me/c/1234567890/42"
    assert build_channel_link(-1001234567890, 42, "my_channel") == "https://t.me/my_channel/42"

def test_parse_telegram_link():
    assert parse_telegram_link("https://t.me/c/1234567890/99") == (-1001234567890, 99)
    assert parse_telegram_link("https://t.me/public_chan/55") == ("public_chan", 55)
    assert parse_telegram_link("invalid") is None

def test_extract_file_metadata_document():
    msg = SimpleNamespace(
        id=101,
        date=datetime(2026, 12, 20, tzinfo=timezone.utc),
        caption="Course zip",
        chat=SimpleNamespace(id=-100999, title="Vault", username=None),
        document=SimpleNamespace(
            file_id="fid_1", file_unique_id="uniq_1",
            file_name="archive.zip", file_size=2048, mime_type="application/zip"
        ),
        video=None, audio=None, animation=None, photo=None,
    )
    meta = extract_file_metadata(msg)
    assert meta is not None
    assert meta["category"] == "archive"
    assert meta["file_name"] == "archive.zip"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd bot; pytest tests/test_extractor.py -v`
Expected: FAIL with `ModuleNotFoundError`

- [ ] **Step 3: Implement `bot/app/extractor.py`**

Handle `document`, `video`, `audio`, `animation` (and skip empty/non-media messages by returning `None`). Map extensions (`.apk`, `.exe`, `.dmg`, `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.pdf`, `.docx`, `.mkv`, `.mp4`, `.mp3`, etc.) and MIME types cleanly.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd bot; pytest tests/test_extractor.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bot/app/extractor.py bot/tests/test_extractor.py
git commit -m "feat(bot): add media metadata extractor and Telegram link helpers"
```

---

### Task 3: Telegram Bot Handlers — Auto-Indexing, Force Join Delivery & Persistent Auto-Delete (`bot/`)

**Files:**
- Create: `bot/app/auto_delete.py`
- Create: `bot/app/bot_handlers.py`
- Test: `bot/tests/test_bot_delivery.py`

**Interfaces:**
- Consumes: `Database`, `Settings`, `extract_file_metadata`, `parse_telegram_link`
- Produces:
  - `process_due_deletes(client: Any, db: Database) -> int` (single tick, called by `auto_delete_loop`)
  - `handle_file_delivery(client: Any, db: Database, user_id: int, reply_target: Any, short_id: str) -> None`
  - `check_force_join(client: Any, db: Database, user_id: int) -> list[dict]` (returns unjoined channels)
  - `register_handlers(app: Any, db: Database, settings: Settings, backfill_manager: Any) -> None`

- [ ] **Step 1: Write failing tests for Force Join check, hidden/missing file handling, delivery + pending_delete scheduling, and auto-delete tick**

Test with mock Telegram client:
1. Missing or `hidden=True` `short_id` -> sends unavailable message, does not copy media.
2. User not in `force_join` channel (`get_chat_member` raises `UserNotParticipant` or returns `left`/`kicked`) -> sends join buttons + Verify callback.
3. User joined -> copies message to DM, increments `clicks`, inserts `pending_deletes` with `delete_at` ~ `auto_delete_seconds` in the future.
4. `process_due_deletes` -> deletes expired messages and removes DB records; ignores future records.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd bot; pytest tests/test_bot_delivery.py -v`
Expected: FAIL

- [ ] **Step 3: Implement `bot/app/auto_delete.py` and `bot/app/bot_handlers.py`**

Implement `process_due_deletes` + `auto_delete_loop(client, db, interval=15)`, `check_force_join`, `handle_file_delivery`, real-time channel post listener, and admin `/index` command (accepting forwarded message or `t.me/...` link).

- [ ] **Step 4: Run test to verify it passes**

Run: `cd bot; pytest tests/test_bot_delivery.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bot/app/auto_delete.py bot/app/bot_handlers.py bot/tests/test_bot_delivery.py
git commit -m "feat(bot): add Force Join delivery, real-time indexing, and persistent auto-delete"
```

---

### Task 4: Historical Backfill Scanner (`bot/`)

**Files:**
- Create: `bot/app/backfill.py`
- Test: `bot/tests/test_backfill.py`

**Interfaces:**
- Consumes: `Database`, `extract_file_metadata`
- Produces:
  - `BackfillManager(client: Any, db: Database)` with:
    - `start_job(chat_id: int, end_msg_id: int, start_msg_id: int = 1) -> str` (returns `job_id`)
    - `cancel_job(job_id: str) -> bool`

- [ ] **Step 1: Write failing tests for batch scanning, empty/non-media skipping, FloodWait retry, and cancellation**

Mock `client.get_messages(chat_id, ids)` returning mix of media messages, text-only messages, and `empty=True` messages. Verify `indexed_count`, `skipped_count`, and final job status `"completed"`, plus `"cancelled"` when cancelled mid-scan.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd bot; pytest tests/test_backfill.py -v`
Expected: FAIL

- [ ] **Step 3: Implement `bot/app/backfill.py`**

Batch message IDs in chunks of 200, catch `FloodWait` and sleep `e.value + 1`, handle `asyncio.CancelledError` cleanly, and persist progress to `index_jobs` after each batch.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd bot; pytest tests/test_backfill.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bot/app/backfill.py bot/tests/test_backfill.py
git commit -m "feat(bot): add historical backfill scanner with FloodWait handling"
```

---

### Task 5: FastAPI Backend, Admin Routes & Static Serving (`bot/`)

**Files:**
- Create: `bot/app/api.py`
- Create: `bot/app/main.py`
- Test: `bot/tests/test_api.py`

**Interfaces:**
- Consumes: `Database`, `Settings`, `BackfillManager`, `build_channel_link`
- Produces:
  - `create_api_app(db: Database, settings: Settings, backfill_manager: BackfillManager | None, bot_username: str, static_dir: Path | None = None) -> FastAPI`
  - `bot/app/main.py` entrypoint starting Hydrogram client, `auto_delete_loop`, and Uvicorn server.

- [ ] **Step 1: Write failing tests for public & admin API endpoints**

Test with `httpx.AsyncClient` + `ASGITransport`:
1. `GET /api/health` returns `{"status": "ok"}`.
2. `GET /api/files` returns paginated time-wise list excluding `hidden: true`, with `bot_link` and `channel_link` fields computed.
3. `GET /api/admin/channels` without `X-Admin-Key` returns `401`.
4. `POST /api/admin/channels`, `PATCH /api/admin/settings`, `PATCH /api/admin/files/{short_id}` with valid `X-Admin-Key` succeed.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd bot; pytest tests/test_api.py -v`
Expected: FAIL

- [ ] **Step 3: Implement `bot/app/api.py` and `bot/app/main.py`**

Implement all public and admin routes, `CORSMiddleware` using `settings.allowed_origins_list`, and optional SPA static file serving when `static_dir` (`web/dist`) exists.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd bot; pytest tests/test_api.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add bot/app/api.py bot/app/main.py bot/tests/test_api.py
git commit -m "feat(bot): add FastAPI public/admin API and unified entrypoint"
```

---

### Task 6: Web Frontend — Public Time-Wise Portal (`web/`)

**Files:**
- Create: `web/package.json`
- Create: `web/tsconfig.json`
- Create: `web/vite.config.ts`
- Create: `web/tailwind.config.js`
- Create: `web/postcss.config.js`
- Create: `web/index.html`
- Create: `web/src/types.ts`
- Create: `web/src/api/client.ts`
- Create: `web/src/utils/timeGroup.ts`
- Create: `web/src/utils/format.ts`
- Create: `web/src/components/FileCard.tsx`
- Create: `web/src/components/FileModal.tsx`
- Create: `web/src/pages/HomePage.tsx`
- Create: `web/src/App.tsx`
- Create: `web/src/main.tsx`
- Create: `web/src/index.css`

**Interfaces:**
- Consumes: `/api/public-config`, `/api/files`, `/api/stats` (via `VITE_API_URL || ""`)
- Produces: Responsive, dark/light-capable public file portal with time-wise grouping (`Today`, `Yesterday`, `This Week`, `Older`), search, category pills, grid/list toggle, and detail modal with **Get via Bot** + **Open in Channel**.

- [ ] **Step 1: Scaffold `web/` with Vite + React + TypeScript + Tailwind + Lucide**

Create `package.json`, TypeScript/Vite/Tailwind configs, and install dependencies (`npm install`).

- [ ] **Step 2: Implement `types.ts`, `api/client.ts`, `utils/timeGroup.ts`, `utils/format.ts`**

`API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "")`. `groupFilesByTime` groups ISO timestamps into `Today`, `Yesterday`, `This Week`, `Older`. `formatBytes` formats B/KB/MB/GB cleanly.

- [ ] **Step 3: Implement `FileCard.tsx`, `FileModal.tsx`, `HomePage.tsx`, `App.tsx`**

Build a polished dark-first (with light toggle) UI: top navbar with brand & stats badge, sticky search + category filter bar + sort/view toggle, time-grouped sections, and file detail modal with **Get via Bot** (`target="_blank"`) and **Open in Channel** (`target="_blank"`).

- [ ] **Step 4: Verify production build succeeds**

Run: `cd web; npm run build`
Expected: PASS with `dist/` generated and zero TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add web/
git commit -m "feat(web): add professional time-wise file portal UI"
```

---

### Task 7: Web Frontend — Admin Panel (`/admin`) (`web/`)

**Files:**
- Create: `web/src/pages/AdminPage.tsx`
- Create: `web/src/components/admin/ChannelsTab.tsx`
- Create: `web/src/components/admin/BackfillTab.tsx`
- Create: `web/src/components/admin/SettingsTab.tsx`
- Create: `web/src/components/admin/FilesTab.tsx`
- Modify: `web/src/App.tsx` (add `/admin` route / hash or path routing)

**Interfaces:**
- Consumes: `/api/admin/*` endpoints with `X-Admin-Key` header stored in `sessionStorage`.

- [ ] **Step 1: Implement Admin API methods in `web/src/api/client.ts`**

Add `adminFetchChannels`, `adminAddChannel`, `adminDeleteChannel`, `adminStartBackfill`, `adminListJobs`, `adminCancelJob`, `adminUpdateSettings`, `adminUpdateFile`, `adminDeleteFile`.

- [ ] **Step 2: Implement `AdminPage.tsx` and the 4 admin tabs**

Provide passkey login screen, channel management (`index_source` / `force_join` / `both`), backfill trigger + auto-refreshing progress bars, settings editor (`auto_delete_seconds`, `site_title`, `site_subtitle`), and file moderation (hide/unhide/rename/delete).

- [ ] **Step 3: Verify production build succeeds**

Run: `cd web; npm run build`
Expected: PASS with zero TypeScript errors.

- [ ] **Step 4: Commit**

```bash
git add web/
git commit -m "feat(web): add admin dashboard for channels, backfill, settings, and files"
```

---

### Task 8: Dual-Deploy Packaging & Documentation

**Files:**
- Create: `Dockerfile`
- Create: `.dockerignore`
- Create: `web/vercel.json`
- Create: `bot/.env.example`
- Create: `web/.env.example`
- Create: `README.md`

- [ ] **Step 1: Create multi-stage `Dockerfile` and `.dockerignore`**

Stage 1 (`node:20-alpine`): builds `web/` into `/app/web/dist`.
Stage 2 (`python:3.11-slim`): installs `bot/requirements.txt`, copies `bot/` and `/app/web/dist`, runs `python -m app.main` exposing `$PORT` (default `8000`).

- [ ] **Step 2: Create `web/vercel.json`, `.env.example` files, and `README.md`**

`web/vercel.json` configures SPA rewrite `/(.*) -> /index.html`. `README.md` documents local dev, **Only Koyeb** deployment, and **Vercel + Koyeb** deployment.

- [ ] **Step 3: Run full backend test suite + frontend build to verify everything passes**

Run: `cd bot; pytest -v` and `cd web; npm run build`
Expected: All tests PASS and `web/dist` builds cleanly.

- [ ] **Step 4: Commit**

```bash
git add Dockerfile .dockerignore web/vercel.json bot/.env.example web/.env.example README.md
git commit -m "chore: add dual-deploy Dockerfile, Vercel config, and setup docs"
```
