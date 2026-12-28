import asyncio
import hmac
import logging
import time
from collections import deque
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from app.bot_handlers import _shorten_url, run_broadcast
from app.config import Settings
from app.db import Database
from app.digest import send_daily_digest
from app.extractor import build_channel_link, extract_file_metadata
from app.models import (
    AdultStartVerifyIn,
    AdultVerifyIn,
    BackfillIn,
    BanUserIn,
    BroadcastIn,
    BulkDeleteIn,
    ChannelIn,
    ChannelUpdateIn,
    ConfigImportIn,
    FileUpdateIn,
    PremiumUserIn,
    RedeemCodeCreateIn,
    VerificationGrantIn,
    SettingsUpdateIn,
)
from app.tmdb import clear_tmdb_cache, fetch_tmdb_metadata


class MemoryLogHandler(logging.Handler):
    """Ring-buffer logging handler exposed via /api/admin/logs."""

    def __init__(self, maxlen: int = 200) -> None:
        super().__init__()
        self.records_buf: deque[str] = deque(maxlen=maxlen)

    def emit(self, record: logging.LogRecord) -> None:
        try:
            self.records_buf.append(self.format(record))
        except Exception:
            pass


_LOG_BUFFER = MemoryLogHandler(maxlen=200)
_LOG_BUFFER.setFormatter(
    logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
)


def install_log_buffer() -> None:
    root = logging.getLogger()
    if _LOG_BUFFER not in root.handlers:
        root.addHandler(_LOG_BUFFER)


def _enrich_file(
    doc: dict[str, Any],
    bot_username: str,
    premium_channel_enabled: bool = False,
    show_channel_link: bool = True,
    adult_bot_username: str = "",
) -> dict[str, Any]:
    out = {
        k: v
        for k, v in doc.items()
        if k not in ("file_id", "file_unique_id", "thumb_file_id")
    }
    if not out.get("poster_url") and doc.get("thumb_file_id"):
        out["poster_url"] = f"/api/thumb/{doc['short_id']}"
    active_bot = (
        adult_bot_username.lstrip("@")
        if (doc.get("category") == "adult" and adult_bot_username.strip())
        else bot_username.lstrip("@")
    )
    is_direct_link = doc.get("category") == "direct_link"
    out["bot_link"] = (
        f"https://t.me/{active_bot}?start=file_{doc['short_id']}"
        if (active_bot and not is_direct_link)
        else ""
    )
    out["show_channel_link"] = show_channel_link
    out["channel_link"] = (
        ""
        if (not show_channel_link or premium_channel_enabled)
        else build_channel_link(
            doc["chat_id"], doc["message_id"], doc.get("channel_username")
        )
    )
    return out


def create_api_app(
    db: Database,
    settings: Settings,
    backfill_manager: Any,
    bot_username: str = "",
    adult_bot_username: str = "",
    static_dir: Path | None = None,
    tg_client: Any = None,
    adult_tg_client: Any = None,
) -> FastAPI:
    """Create FastAPI app with public portal APIs, admin APIs, and optional SPA serving."""
    app = FastAPI(title="TeleIndex API", version="1.0.0")
    _ttl_cache: dict[str, tuple[float, Any]] = {}

    def _cache_get(key: str) -> Any:
        entry = _ttl_cache.get(key)
        if entry and entry[0] > time.monotonic():
            return entry[1]
        return None

    def _cache_set(key: str, value: Any, ttl: float = 30.0) -> Any:
        _ttl_cache[key] = (time.monotonic() + ttl, value)
        return value

    def _cache_clear() -> None:
        _ttl_cache.clear()

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins_list,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    async def require_admin(
        x_admin_key: str | None = Header(default=None, alias="X-Admin-Key")
    ) -> None:
        configured = settings.ADMIN_API_KEY.strip()
        if not configured or configured == "change-me-admin-key":
            raise HTTPException(
                status_code=503, detail="Admin API key is not configured on server"
            )
        if not x_admin_key or not hmac.compare_digest(
            x_admin_key.encode("utf-8"), configured.encode("utf-8")
        ):
            raise HTTPException(status_code=401, detail="Invalid admin key")

    @app.api_route("/api/health", methods=["GET", "HEAD"])
    async def health() -> dict[str, Any]:
        return {"status": "ok", "bot_username": bot_username}

    @app.api_route("/api/public-config", methods=["GET", "HEAD"])
    async def public_config() -> dict[str, Any]:
        cached = _cache_get("public_config")
        if cached is not None:
            return cached
        gs = await db.get_global_settings()
        return _cache_set(
            "public_config",
            {
                "site_title": gs.get("site_title", "TeleIndex"),
                "site_subtitle": gs.get(
                    "site_subtitle", "Fast, searchable Telegram file archive"
                ),
                "auto_delete_seconds": gs.get("auto_delete_seconds", 300),
                "bot_username": bot_username,
                "welcome_message": gs.get("welcome_message", ""),
                "web_url": gs.get("web_url") or settings.WEB_URL,
                "request_group_url": gs.get("request_group_url") or "https://t.me/aksearch",
                "premium_channel_enabled": bool(gs.get("premium_channel_enabled", False)),
                "premium_url": gs.get("premium_url") or "",
                "has_tmdb_key": bool((gs.get("tmdb_api_key") or settings.TMDB_API_KEY or "").strip()),
                "clean_words": gs.get("clean_words") or "",
                "hidden_categories": gs.get("hidden_categories") or [],
                "max_direct_mb": settings.MAX_DIRECT_MB,
                "max_stream_mb": settings.MAX_STREAM_MB,
                "stream_enabled": bool(gs.get("stream_enabled", False)),
                "maintenance_mode": bool(gs.get("maintenance_mode", False)),
                "maintenance_message": gs.get("maintenance_message") or "",
                "ad_banner_enabled": bool(gs.get("ad_banner_enabled", False)),
                "ad_banner_text": gs.get("ad_banner_text") or "",
                "ad_banner_image_url": gs.get("ad_banner_image_url") or "",
                "ad_banner_link": gs.get("ad_banner_link") or "",
                "popup_ad_enabled": bool(gs.get("popup_ad_enabled", False)),
                "popup_ad_title": gs.get("popup_ad_title") or "",
                "popup_ad_text": gs.get("popup_ad_text") or "",
                "popup_ad_image_url": gs.get("popup_ad_image_url") or "",
                "popup_ad_link": gs.get("popup_ad_link") or "",
                "adult_verifier_enabled": bool(gs.get("adult_verifier_enabled", False)),
                "adult_unlock_hours": int(gs.get("adult_unlock_hours", 12)),
                "full_season_enabled": bool(gs.get("full_season_enabled", True)),
                "full_season_vip_only": bool(gs.get("full_season_vip_only", False)),
            },
        )

    @app.post("/api/ad-click")
    async def track_ad_click() -> dict[str, bool]:
        await db.increment_ad_clicks()
        return {"ok": True}

    @app.post("/api/adult/start-verify")
    async def adult_start_verify(payload: AdultStartVerifyIn) -> dict[str, str]:
        gs = await db.get_global_settings()
        token = await db.create_adult_token(ttl_minutes=15)
        base_ret = payload.return_url.strip()
        sep = "&" if "?" in base_ret else "?"
        target_url = f"{base_ret}{sep}adult_unlock={token}"
        if gs.get("shortener_url") and gs.get("shortener_api_key"):
            short_url = await _shorten_url(
                gs["shortener_url"], gs["shortener_api_key"], target_url
            )
            if short_url:
                return {"url": short_url}
        return {"url": target_url}

    @app.post("/api/adult/verify")
    async def adult_verify(payload: AdultVerifyIn) -> dict[str, Any]:
        gs = await db.get_global_settings()
        hours = int(gs.get("adult_unlock_hours", 12))
        if payload.pin is not None:
            expected = (gs.get("adult_backup_pin") or "").strip()
            if expected and hmac.compare_digest(payload.pin.strip(), expected):
                return {"unlocked": True, "hours": hours}
            raise HTTPException(status_code=403, detail="Invalid PIN")
        if payload.token:
            ok = await db.consume_adult_token(payload.token)
            if ok:
                return {"unlocked": True, "hours": hours}
            raise HTTPException(status_code=400, detail="Invalid or expired verification token")
        raise HTTPException(status_code=400, detail="Token or PIN required")

    @app.get("/api/premium-status")
    async def premium_status(user_id: int = Query(...)) -> dict[str, Any]:
        doc = await db.get_premium_user(user_id)
        if not doc:
            return {"is_premium": False, "expires_at": None}
        return {"is_premium": True, "expires_at": doc["expires_at"]}

    @app.get("/api/trending")
    async def get_trending(
        limit: int = Query(default=12, ge=1, le=30),
        user_id: int | None = Query(default=None),
    ) -> list[dict[str, Any]]:
        gs = await db.get_global_settings()
        prem = bool(gs.get("premium_channel_enabled", False))
        if prem and user_id is not None and await db.is_premium_user(user_id):
            prem = False
        cache_key = f"trending:{limit}:{int(prem)}"
        cached = _cache_get(cache_key)
        if cached is not None:
            return cached
        channels = await db.list_channels()
        ch_map = {ch["chat_id"]: ch for ch in channels}
        hidden_home = [
            ch["chat_id"] for ch in channels if not ch.get("show_on_homepage", True)
        ]
        hidden_cats = gs.get("hidden_categories") or None
        pinned = await db.get_pinned_files(
            limit=limit,
            exclude_chat_ids=hidden_home or None,
            exclude_categories=hidden_cats,
        )
        items = await db.get_trending_files(
            limit=limit,
            exclude_chat_ids=hidden_home or None,
            exclude_categories=hidden_cats,
        )
        seen_ids: set[str] = set()
        combined: list[dict[str, Any]] = []
        for it in [*pinned, *items]:
            sid = it.get("short_id") or ""
            if sid and sid not in seen_ids:
                seen_ids.add(sid)
                combined.append(it)
            if len(combined) >= limit:
                break
        return _cache_set(
            cache_key,
            [
                _enrich_file(
                    item,
                    bot_username,
                    prem,
                    bool(ch_map.get(item["chat_id"], {}).get("show_channel_link", True)),
                    adult_bot_username=adult_bot_username,
                )
                for item in combined
            ],
        )

    @app.get("/api/files")
    async def list_files(
        page: int = Query(default=1, ge=1),
        limit: int = Query(default=24, ge=1, le=100),
        q: str | None = Query(default=None),
        category: str | None = Query(default=None),
        sort: str = Query(default="newest", pattern="^(newest|oldest|largest)$"),
        user_id: int | None = Query(default=None),
    ) -> dict[str, Any]:
        gs = await db.get_global_settings()
        prem = bool(gs.get("premium_channel_enabled", False))
        if prem and user_id is not None and await db.is_premium_user(user_id):
            prem = False
        channels = await db.list_channels()
        ch_map = {ch["chat_id"]: ch for ch in channels}
        is_homepage = not (q and q.strip()) and (not category or category == "all")
        if is_homepage:
            excluded = [
                ch["chat_id"] for ch in channels if not ch.get("show_on_homepage", True)
            ]
        elif q and q.strip() and category != "adult":
            excluded = [
                ch["chat_id"] for ch in channels if not ch.get("show_in_search", True)
            ]
        else:
            excluded = []
        items, total = await db.list_files(
            page=page,
            limit=limit,
            q=q,
            category=category,
            sort=sort,
            exclude_chat_ids=excluded or None,
            exclude_categories=gs.get("hidden_categories") or None,
        )
        return {
            "items": [
                _enrich_file(
                    item,
                    bot_username,
                    prem,
                    bool(ch_map.get(item["chat_id"], {}).get("show_channel_link", True)),
                    adult_bot_username=adult_bot_username,
                )
                for item in items
            ],
            "total": total,
            "page": page,
            "limit": limit,
        }

    @app.get("/api/files/{short_id}")
    async def get_file(
        short_id: str,
        user_id: int | None = Query(default=None),
    ) -> dict[str, Any]:
        doc = await db.get_file(short_id, include_hidden=False)
        if not doc:
            raise HTTPException(status_code=404, detail="File not found")
        gs = await db.get_global_settings()
        prem = bool(gs.get("premium_channel_enabled", False))
        if prem and user_id is not None and await db.is_premium_user(user_id):
            prem = False
        channels = await db.list_channels()
        ch_map = {ch["chat_id"]: ch for ch in channels}
        show_link = bool(ch_map.get(doc["chat_id"], {}).get("show_channel_link", True))
        return _enrich_file(
            doc,
            bot_username,
            prem,
            show_link,
            adult_bot_username=adult_bot_username,
        )

    @app.get("/api/download/{short_id}")
    async def direct_download_file(short_id: str) -> StreamingResponse:
        doc = await db.get_file(short_id, include_hidden=False)
        if not doc or not doc.get("file_id"):
            raise HTTPException(status_code=404, detail="File not found")
        client_to_use = (
            adult_tg_client
            if (doc.get("category") == "adult" and adult_tg_client is not None)
            else tg_client
        )
        if client_to_use is None:
            raise HTTPException(status_code=503, detail="Bot client unavailable")
        max_bytes = settings.MAX_DIRECT_MB * 1024 * 1024
        size = int(doc.get("file_size") or 0)
        if size <= 0 or size > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"Direct browser download is only available for files up to {settings.MAX_DIRECT_MB} MB",
            )
        await db.increment_clicks(short_id)
        safe_name = (doc.get("file_name") or "file").replace('"', "_")
        headers = {
            "Content-Disposition": f'attachment; filename="{safe_name}"',
            "Content-Length": str(size),
        }
        return StreamingResponse(
            client_to_use.stream_media(doc["file_id"]),
            media_type=doc.get("mime_type") or "application/octet-stream",
            headers=headers,
        )

    @app.get("/api/thumb/{short_id}")
    async def get_file_thumbnail(short_id: str) -> Response:
        doc = await db.get_file(short_id, include_hidden=False)
        thumb_id = doc.get("thumb_file_id") if doc else None
        if not thumb_id:
            raise HTTPException(status_code=404, detail="Thumbnail not found")
        clients = (
            [c for c in (adult_tg_client, tg_client) if c is not None]
            if doc.get("category") == "adult"
            else [c for c in (tg_client, adult_tg_client) if c is not None]
        )
        if not clients:
            raise HTTPException(status_code=503, detail="Bot client unavailable")
        async def _try_fetch_thumb(cli: Any, fid: str) -> bytes | None:
            try:
                bio = await cli.download_media(fid, in_memory=True)
                if bio is not None:
                    data = bio.getvalue() if hasattr(bio, "getvalue") else bytes(bio)
                    if data:
                        return data
            except Exception:
                pass
            try:
                chunks = [chunk async for chunk in cli.stream_media(fid)]
                data = b"".join(chunks)
                if data:
                    return data
            except Exception:
                pass
            return None

        for cli in clients:
            data = await _try_fetch_thumb(cli, thumb_id)
            if data:
                return Response(
                    content=data,
                    media_type="image/jpeg",
                    headers={"Cache-Control": "public, max-age=86400"},
                )
            # Refresh expired file_reference from origin channel message
            if doc.get("chat_id") and doc.get("message_id"):
                try:
                    origin_msg = await cli.get_messages(doc["chat_id"], doc["message_id"])
                    fresh_meta = extract_file_metadata(origin_msg) if origin_msg else None
                    fresh_thumb = fresh_meta.get("thumb_file_id") if fresh_meta else None
                    if fresh_thumb:
                        await db.update_file(short_id, {"thumb_file_id": fresh_thumb})
                        data = await _try_fetch_thumb(cli, fresh_thumb)
                        if data:
                            return Response(
                                content=data,
                                media_type="image/jpeg",
                                headers={"Cache-Control": "public, max-age=86400"},
                            )
                except Exception:
                    continue
        raise HTTPException(status_code=404, detail="Thumbnail unavailable")

    @app.get("/api/stream/{short_id}")
    async def stream_file(short_id: str, request: Request) -> StreamingResponse:
        gs = await db.get_global_settings()
        if not gs.get("stream_enabled", False):
            raise HTTPException(
                status_code=403, detail="In-browser streaming is currently disabled"
            )
        if tg_client is None:
            raise HTTPException(status_code=503, detail="Bot client unavailable")
        doc = await db.get_file(short_id, include_hidden=False)
        if not doc or not doc.get("file_id"):
            raise HTTPException(status_code=404, detail="File not found")
        max_bytes = settings.MAX_STREAM_MB * 1024 * 1024
        size = int(doc.get("file_size") or 0)
        if size <= 0 or size > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"In-browser streaming is only available for files up to {settings.MAX_STREAM_MB} MB",
            )

        range_header = request.headers.get("range")
        start = 0
        end = size - 1
        status_code = 200
        if range_header and range_header.startswith("bytes="):
            spec = range_header[6:].split(",", 1)[0].strip()
            parts = spec.split("-", 1)
            try:
                if parts[0]:
                    start = int(parts[0])
                    end = int(parts[1]) if len(parts) > 1 and parts[1] else size - 1
                elif len(parts) > 1 and parts[1]:
                    suffix = int(parts[1])
                    start = max(0, size - suffix)
                    end = size - 1
            except ValueError:
                raise HTTPException(status_code=416, detail="Invalid Range header")
            if start < 0 or start >= size or end < start:
                raise HTTPException(status_code=416, detail="Range Not Satisfiable")
            end = min(end, size - 1)
            status_code = 206

        length = end - start + 1
        chunk_bytes = 1024 * 1024
        start_chunk = start // chunk_bytes
        skip_first = start % chunk_bytes

        async def _byte_range_gen():
            remaining = length
            first = True
            stream_kwargs = {"offset": start_chunk} if start_chunk > 0 else {}
            async for chunk in tg_client.stream_media(doc["file_id"], **stream_kwargs):
                data = chunk[skip_first:] if first else chunk
                first = False
                if not data:
                    continue
                if len(data) > remaining:
                    yield data[:remaining]
                    break
                yield data
                remaining -= len(data)
                if remaining <= 0:
                    break

        headers = {
            "Accept-Ranges": "bytes",
            "Content-Length": str(length),
        }
        if status_code == 206:
            headers["Content-Range"] = f"bytes {start}-{end}/{size}"
        return StreamingResponse(
            _byte_range_gen(),
            status_code=status_code,
            media_type=doc.get("mime_type") or "video/mp4",
            headers=headers,
        )

    @app.get("/api/stats")
    async def get_stats() -> dict[str, Any]:
        cached = _cache_get("stats")
        if cached is not None:
            return cached
        return _cache_set("stats", await db.get_stats())

    # --- Admin Routes ---

    @app.get("/api/admin/channels", dependencies=[Depends(require_admin)])
    async def admin_list_channels() -> list[dict[str, Any]]:
        return await db.list_channels()

    @app.post("/api/admin/channels", dependencies=[Depends(require_admin)])
    async def admin_add_channel(payload: ChannelIn) -> dict[str, Any]:
        return await db.upsert_channel(payload.model_dump())

    @app.patch("/api/admin/channels/{chat_id}", dependencies=[Depends(require_admin)])
    async def admin_update_channel(
        chat_id: int, payload: ChannelUpdateIn
    ) -> dict[str, Any]:
        updated = await db.update_channel(chat_id, payload.model_dump())
        if not updated:
            raise HTTPException(status_code=404, detail="Channel not found")
        _cache_clear()
        return updated

    @app.delete("/api/admin/channels/{chat_id}", dependencies=[Depends(require_admin)])
    async def admin_delete_channel(chat_id: int) -> dict[str, bool]:
        deleted = await db.delete_channel(chat_id)
        _cache_clear()
        return {"deleted": deleted}

    @app.post("/api/admin/backfill", dependencies=[Depends(require_admin)])
    async def admin_start_backfill(payload: BackfillIn) -> dict[str, str]:
        if backfill_manager is None:
            raise HTTPException(status_code=503, detail="Bot client unavailable")
        job_id = await backfill_manager.start_job(
            chat_id=payload.chat_id,
            end_msg_id=payload.end_msg_id,
            start_msg_id=payload.start_msg_id,
        )
        return {"job_id": job_id}

    @app.get("/api/admin/jobs", dependencies=[Depends(require_admin)])
    async def admin_list_jobs() -> list[dict[str, Any]]:
        return await db.list_jobs()

    @app.post("/api/admin/jobs/{job_id}/cancel", dependencies=[Depends(require_admin)])
    async def admin_cancel_job(job_id: str) -> dict[str, bool]:
        if backfill_manager is None:
            raise HTTPException(status_code=503, detail="Bot client unavailable")
        cancelled = await backfill_manager.cancel_job(job_id)
        return {"cancelled": cancelled}

    @app.post("/api/admin/jobs/{job_id}/pause", dependencies=[Depends(require_admin)])
    async def admin_pause_job(job_id: str) -> dict[str, bool]:
        if backfill_manager is None:
            raise HTTPException(status_code=503, detail="Bot client unavailable")
        return {"paused": await backfill_manager.pause_job(job_id)}

    @app.post("/api/admin/jobs/{job_id}/resume", dependencies=[Depends(require_admin)])
    async def admin_resume_job(job_id: str) -> dict[str, bool]:
        if backfill_manager is None:
            raise HTTPException(status_code=503, detail="Bot client unavailable")
        return {"resumed": await backfill_manager.resume_job(job_id)}

    @app.get("/api/admin/settings", dependencies=[Depends(require_admin)])
    async def admin_get_settings() -> dict[str, Any]:
        return await db.get_global_settings()

    @app.patch("/api/admin/settings", dependencies=[Depends(require_admin)])
    async def admin_update_settings(payload: SettingsUpdateIn) -> dict[str, Any]:
        _cache_clear()
        return await db.update_global_settings(payload.model_dump())

    @app.get("/api/admin/premium", dependencies=[Depends(require_admin)])
    async def admin_list_premium() -> list[dict[str, Any]]:
        return await db.list_premium_users()

    @app.post("/api/admin/premium", dependencies=[Depends(require_admin)])
    async def admin_add_premium(payload: PremiumUserIn) -> dict[str, Any]:
        return await db.add_premium_user(payload.user_id, payload.days, payload.note)

    @app.delete("/api/admin/premium/{user_id}", dependencies=[Depends(require_admin)])
    async def admin_remove_premium(user_id: int) -> dict[str, bool]:
        return {"removed": await db.remove_premium_user(user_id)}

    @app.get("/api/admin/redeem-codes", dependencies=[Depends(require_admin)])
    async def admin_list_redeem_codes() -> list[dict[str, Any]]:
        return await db.list_redeem_codes()

    @app.post("/api/admin/redeem-codes", dependencies=[Depends(require_admin)])
    async def admin_create_redeem_codes(payload: RedeemCodeCreateIn) -> list[dict[str, Any]]:
        return await db.create_redeem_codes(
            days=payload.days, count=payload.count, note=payload.note
        )

    @app.delete("/api/admin/redeem-codes/{code}", dependencies=[Depends(require_admin)])
    async def admin_delete_redeem_code(code: str) -> dict[str, bool]:
        return {"deleted": await db.delete_redeem_code(code)}

    @app.get("/api/admin/bans", dependencies=[Depends(require_admin)])
    async def admin_list_bans() -> list[dict[str, Any]]:
        return await db.list_banned_users()

    @app.post("/api/admin/bans", dependencies=[Depends(require_admin)])
    async def admin_ban_user(payload: BanUserIn) -> dict[str, Any]:
        return await db.ban_user(payload.user_id, payload.reason)

    @app.delete("/api/admin/bans/{user_id}", dependencies=[Depends(require_admin)])
    async def admin_unban_user(user_id: int) -> dict[str, bool]:
        return {"unbanned": await db.unban_user(user_id)}

    sync_state: dict[str, Any] = {"running": False, "updated": 0, "checked": 0}

    @app.get("/api/admin/tmdb-sync", dependencies=[Depends(require_admin)])
    async def admin_tmdb_sync_status() -> dict[str, Any]:
        return sync_state

    @app.post("/api/admin/tmdb-sync", dependencies=[Depends(require_admin)])
    async def admin_start_tmdb_sync(force: bool = Query(default=False)) -> dict[str, Any]:
        gs = await db.get_global_settings()
        tmdb_key = (gs.get("tmdb_api_key") or settings.TMDB_API_KEY or "").strip()
        if not tmdb_key:
            raise HTTPException(status_code=400, detail="TMDB API key is not configured")
        if sync_state["running"]:
            return {"started": False, **sync_state}

        clear_tmdb_cache()

        async def _run_sync() -> None:
            sync_state["running"] = True
            sync_state["updated"] = 0
            sync_state["checked"] = 0
            try:
                extra_words = [
                    w.strip() for w in (gs.get("clean_words") or "").split(",") if w.strip()
                ]
                query_filter: dict[str, Any] = {"category": {"$ne": "adult"}}
                if not force:
                    query_filter["poster_url"] = {"$in": [None, ""]}

                for col in db.file_collections:
                    cursor = col.find(query_filter, {"short_id": 1, "file_name": 1})
                    async for doc in cursor:
                        sync_state["checked"] += 1
                        meta = await fetch_tmdb_metadata(
                            doc["file_name"], tmdb_key, extra_words=extra_words
                        )
                        if meta and meta.get("poster_url"):
                            await db.update_file(doc["short_id"], meta)
                            sync_state["updated"] += 1
                        await asyncio.sleep(0.05)
            finally:
                sync_state["running"] = False

        asyncio.create_task(_run_sync())
        return {"started": True}

    @app.post("/api/admin/digest", dependencies=[Depends(require_admin)])
    async def admin_send_digest(chat_id: int | None = Query(default=None)) -> dict[str, Any]:
        ok, count, msg = await send_daily_digest(
            tg_client, db, settings, chat_id_override=chat_id
        )
        if not ok:
            raise HTTPException(status_code=400, detail=msg)
        return {"sent": True, "count": count, "message": msg}

    @app.get("/api/admin/logs", dependencies=[Depends(require_admin)])
    async def admin_get_logs() -> dict[str, list[str]]:
        return {"lines": list(_LOG_BUFFER.records_buf)}

    @app.get("/api/admin/users", dependencies=[Depends(require_admin)])
    async def admin_list_users(
        page: int = Query(default=1, ge=1),
        limit: int = Query(default=50, ge=1, le=200),
        q: str | None = Query(default=None),
    ) -> dict[str, Any]:
        items, total = await db.list_bot_users(page=page, limit=limit, q=q)
        return {"items": items, "total": total, "page": page, "limit": limit}

    @app.get("/api/admin/overview", dependencies=[Depends(require_admin)])
    async def admin_get_overview() -> dict[str, Any]:
        stats = await db.get_stats()
        user_stats = await db.get_user_stats()
        gs = await db.get_global_settings()
        channels = await db.list_channels()
        jobs = await db.list_jobs(limit=10)
        ver_counts = await db.count_bot_verifications()
        return {
            "total_files": stats["total_files"],
            "total_size": stats["total_size"],
            "bot_users": user_stats["total"],
            "user_stats": user_stats,
            "premium_users": len(await db.list_premium_users()),
            "pending_deletes": await db.count_pending_deletes(),
            "active_channels": len(channels),
            "pending_requests": await db.count_missing_requests(),
            "verifications": ver_counts,
            "maintenance_mode": bool(gs.get("maintenance_mode", False)),
            "backfill_running": any(j.get("status") == "running" for j in jobs),
            "bot_username": bot_username,
            "databases": await db.get_db_storage_stats(),
        }

    @app.get("/api/admin/requests", dependencies=[Depends(require_admin)])
    async def admin_list_requests() -> dict[str, Any]:
        return {"items": await db.list_missing_requests()}

    @app.post("/api/admin/requests/done", dependencies=[Depends(require_admin)])
    async def admin_mark_request_done(
        query_lower: str = Query(...), done: bool = Query(default=True)
    ) -> dict[str, Any]:
        doc = await db.mark_missing_request_done(query_lower, done=done)
        if not doc:
            raise HTTPException(status_code=404, detail="Request not found")
        notified = 0
        if done and tg_client is not None:
            title = doc.get("query") or query_lower
            for uid in doc.get("requester_ids") or []:
                try:
                    await tg_client.send_message(
                        int(uid),
                        f"✅ **Good News!**\n\nYour requested title **{title}** is now available! "
                        "Search on the bot or portal to download it.",
                    )
                    notified += 1
                except Exception:
                    pass
        return {"ok": True, "notified": notified}

    @app.delete("/api/admin/requests", dependencies=[Depends(require_admin)])
    async def admin_delete_request(query_lower: str = Query(...)) -> dict[str, bool]:
        ok = await db.delete_missing_request(query_lower)
        if not ok:
            raise HTTPException(status_code=404, detail="Request not found")
        return {"ok": True}

    @app.get("/api/admin/verifications", dependencies=[Depends(require_admin)])
    async def admin_list_verifications() -> dict[str, Any]:
        gs = await db.get_global_settings()
        return {
            "main": await db.list_bot_verifications("main"),
            "adult": await db.list_bot_verifications("adult"),
            "shortener_stats": gs.get("main_shortener_stats") or {},
        }

    @app.post("/api/admin/verifications/grant", dependencies=[Depends(require_admin)])
    async def admin_grant_verification(payload: VerificationGrantIn) -> dict[str, Any]:
        if payload.bot_kind == "adult":
            exp = await db.set_adult_bot_verified(payload.user_id, hours=payload.hours)
        else:
            exp = await db.set_main_bot_verified(payload.user_id, hours=payload.hours)
        return {"ok": True, "user_id": payload.user_id, "bot_kind": payload.bot_kind, "expires_at": exp}

    @app.delete("/api/admin/verifications/{bot_kind}/{user_id}", dependencies=[Depends(require_admin)])
    async def admin_revoke_verification(bot_kind: str, user_id: int) -> dict[str, bool]:
        if bot_kind not in ("main", "adult"):
            raise HTTPException(status_code=400, detail="Invalid bot_kind")
        ok = await db.revoke_bot_verification(bot_kind, user_id)
        if not ok:
            raise HTTPException(status_code=404, detail="Verification not found")
        return {"ok": True}

    @app.get("/api/admin/export-config", dependencies=[Depends(require_admin)])
    async def admin_export_config() -> dict[str, Any]:
        return await db.export_config()

    @app.post("/api/admin/import-config", dependencies=[Depends(require_admin)])
    async def admin_import_config(payload: ConfigImportIn) -> dict[str, int]:
        return await db.import_config(payload.model_dump(exclude_none=True))

    broadcast_state: dict[str, Any] = {
        "running": False,
        "total": 0,
        "sent": 0,
        "failed": 0,
        "removed": 0,
    }

    @app.get("/api/admin/broadcast/status", dependencies=[Depends(require_admin)])
    async def admin_broadcast_status() -> dict[str, Any]:
        return dict(broadcast_state)

    @app.post("/api/admin/broadcast", dependencies=[Depends(require_admin)])
    async def admin_start_broadcast(payload: BroadcastIn) -> dict[str, Any]:
        if tg_client is None:
            raise HTTPException(status_code=503, detail="Bot client unavailable")
        if broadcast_state["running"]:
            raise HTTPException(status_code=409, detail="Broadcast already running")

        async def _run() -> None:
            broadcast_state.update(
                {"running": True, "total": 0, "sent": 0, "failed": 0, "removed": 0}
            )
            try:
                await run_broadcast(
                    tg_client, db, text=payload.message, state=broadcast_state
                )
            finally:
                broadcast_state["running"] = False

        asyncio.create_task(_run())
        return {"started": True}

    @app.get("/api/admin/duplicates", dependencies=[Depends(require_admin)])
    async def admin_scan_duplicates(
        mode: str = Query(default="exact", pattern="^(exact|name_size)$"),
        keep: str = Query(default="newest", pattern="^(newest|oldest|most_clicked)$"),
        limit: int = Query(default=100, ge=1, le=500),
    ) -> dict[str, Any]:
        return await db.scan_duplicates(mode=mode, keep=keep, limit=limit)

    @app.post("/api/admin/duplicates/clean", dependencies=[Depends(require_admin)])
    async def admin_clean_all_duplicates(
        mode: str = Query(default="exact", pattern="^(exact|name_size)$"),
        keep: str = Query(default="newest", pattern="^(newest|oldest|most_clicked)$"),
    ) -> dict[str, int]:
        _cache_clear()
        return await db.clean_all_duplicates(mode=mode, keep=keep)

    @app.post("/api/admin/files/bulk-delete", dependencies=[Depends(require_admin)])
    async def admin_bulk_delete_by_ids(payload: BulkDeleteIn) -> dict[str, int]:
        _cache_clear()
        deleted = await db.delete_files_by_ids(payload.short_ids)
        return {"deleted": deleted}

    @app.delete("/api/admin/files", dependencies=[Depends(require_admin)])
    async def admin_bulk_delete_files(
        chat_id: int | None = Query(default=None),
        q: str | None = Query(default=None),
        confirm: str | None = Query(default=None),
    ) -> dict[str, int]:
        _cache_clear()
        if q and q.strip():
            deleted = await db.delete_files_by_query(q.strip(), chat_id=chat_id)
            return {"deleted": deleted}
        if chat_id is not None:
            deleted = await db.delete_files_by_channel(chat_id)
            return {"deleted": deleted}
        if confirm != "DELETE_ALL":
            raise HTTPException(
                status_code=400,
                detail="Pass confirm=DELETE_ALL, chat_id, or q to bulk delete files",
            )
        deleted = await db.delete_all_files()
        return {"deleted": deleted}

    @app.get("/api/admin/files", dependencies=[Depends(require_admin)])
    async def admin_list_files(
        page: int = Query(default=1, ge=1),
        limit: int = Query(default=24, ge=1, le=100),
        q: str | None = Query(default=None),
        chat_id: int | None = Query(default=None),
        category: str | None = Query(default=None),
        only_pinned: bool = Query(default=False),
        only_hidden: bool = Query(default=False),
        missing_poster: bool = Query(default=False),
    ) -> dict[str, Any]:
        items, total = await db.list_files(
            page=page,
            limit=limit,
            q=q,
            category=category,
            include_hidden=True,
            chat_id=chat_id,
            only_pinned=only_pinned,
            only_hidden=only_hidden,
            missing_poster=missing_poster,
        )
        return {
            "items": [_enrich_file(item, bot_username) for item in items],
            "total": total,
            "page": page,
            "limit": limit,
        }

    @app.patch("/api/admin/files/{short_id}", dependencies=[Depends(require_admin)])
    async def admin_update_file(short_id: str, payload: FileUpdateIn) -> dict[str, Any]:
        updated = await db.update_file(short_id, payload.model_dump())
        if not updated:
            raise HTTPException(status_code=404, detail="File not found")
        return _enrich_file(updated, bot_username)

    @app.delete("/api/admin/files/{short_id}", dependencies=[Depends(require_admin)])
    async def admin_delete_file(short_id: str) -> dict[str, bool]:
        deleted = await db.delete_file(short_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="File not found")
        return {"deleted": True}

    # Optional SPA static hosting (Koyeb All-in-One mode)
    if static_dir and static_dir.is_dir():
        assets_dir = static_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        index_file = static_dir / "index.html"

        @app.get("/{full_path:path}")
        async def spa_fallback(full_path: str) -> FileResponse:
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not found")
            base_dir = static_dir.resolve()
            candidate = (static_dir / full_path).resolve()
            if (
                full_path
                and candidate.is_file()
                and candidate.is_relative_to(base_dir)
            ):
                return FileResponse(candidate)
            if not index_file.is_file():
                raise HTTPException(status_code=404, detail="Frontend bundle missing")
            return FileResponse(index_file)

    return app
