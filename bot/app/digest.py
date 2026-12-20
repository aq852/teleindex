import asyncio
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from hydrogram.types import InlineKeyboardButton, InlineKeyboardMarkup

from app.config import Settings
from app.db import Database

logger = logging.getLogger(__name__)

_QUALITY_RE = re.compile(r"\b(2160p|4k|1080p|720p|540p|480p|360p)\b", re.I)


def _format_size(size: int) -> str:
    if size <= 0:
        return ""
    units = ("B", "KB", "MB", "GB", "TB")
    val = float(size)
    for unit in units:
        if val < 1024 or unit == units[-1]:
            return f"{val:.1f} {unit}" if unit != "B" else f"{int(val)} B"
        val /= 1024
    return ""


def _short_title(file_name: str) -> str:
    base = re.sub(r"\.[a-z0-9]{2,5}$", "", file_name, flags=re.I)
    base = re.sub(r"[._]+", " ", base).strip()
    return base[:55] + ("..." if len(base) > 55 else "")


async def send_daily_digest(
    client: Any,
    db: Database,
    settings: Settings,
    chat_id_override: int | None = None,
) -> tuple[bool, int, str]:
    """Post a summary of files indexed in the last 24h to the configured digest channel/group."""
    if client is None:
        return False, 0, "Telegram client unavailable"

    gs = await db.get_global_settings()
    target_chat = chat_id_override or gs.get("digest_chat_id")
    if not target_chat:
        return False, 0, "Digest channel/group ID is not configured"

    channels = await db.list_channels()
    hidden_home = [
        ch["chat_id"] for ch in channels if not ch.get("show_on_homepage", True)
    ]
    items = await db.get_recent_files_for_digest(
        hours=24, limit=50, exclude_chat_ids=hidden_home or None
    )
    if not items:
        return False, 0, "No new files indexed in the last 24 hours"

    seen_titles: set[str] = set()
    lines: list[str] = []
    for item in items:
        title = _short_title(item.get("tmdb_title") or item.get("file_name") or "File")
        norm = title.lower()
        if norm in seen_titles:
            continue
        seen_titles.add(norm)
        q_match = _QUALITY_RE.search(item.get("file_name") or "")
        q = q_match.group(1).upper() if q_match else ""
        size_str = _format_size(int(item.get("file_size") or 0))
        meta_parts = [p for p in (q, size_str) if p]
        suffix = f" — `{' • '.join(meta_parts)}`" if meta_parts else ""
        lines.append(f"• **{title}**{suffix}")
        if len(lines) >= 12:
            break

    site_title = gs.get("site_title") or "TeleIndex"
    text = (
        f"🔥 **{site_title} — Today's New Additions**\n"
        f"_{len(items)} new file(s) indexed in the last 24h_\n\n"
        + "\n".join(lines)
    )

    web_url = (gs.get("web_url") or settings.WEB_URL or "").strip().rstrip("/")
    markup = (
        InlineKeyboardMarkup(
            [[InlineKeyboardButton("🔍 Browse All on Website", url=web_url)]]
        )
        if web_url
        else None
    )

    await client.send_message(int(target_chat), text, reply_markup=markup)
    await db.update_global_settings({"last_digest_at": datetime.now(timezone.utc)})
    return True, len(lines), f"Posted {len(lines)} title(s) to {target_chat}"


async def daily_digest_loop(
    client: Any, db: Database, settings: Settings, check_interval: int = 3600
) -> None:
    """Periodically check if 24h have elapsed since last digest and post if enabled."""
    while True:
        try:
            gs = await db.get_global_settings()
            if gs.get("digest_enabled") and gs.get("digest_chat_id"):
                last_at = gs.get("last_digest_at")
                due = True
                if isinstance(last_at, datetime):
                    if last_at.tzinfo is None:
                        last_at = last_at.replace(tzinfo=timezone.utc)
                    due = (datetime.now(timezone.utc) - last_at) >= timedelta(hours=24)
                if due:
                    ok, count, msg = await send_daily_digest(client, db, settings)
                    logger.info("Auto digest run: ok=%s count=%s (%s)", ok, count, msg)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Auto digest loop error: %s", exc)
        await asyncio.sleep(check_interval)
