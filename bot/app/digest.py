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
    base = re.sub(r"[._\[\]*`]+", " ", base)
    base = re.sub(r"\s+", " ", base).strip()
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
        hours=24, limit=30, exclude_chat_ids=hidden_home or None
    )
    ent_count, adult_count = await db.get_recent_digest_counts(
        hours=24, exclude_chat_ids=hidden_home or None
    )
    if ent_count == 0 and adult_count == 0:
        return False, 0, "No new files indexed in the last 24 hours"

    web_url = (gs.get("web_url") or settings.WEB_URL or "").strip().rstrip("/")
    clickable = bool(gs.get("digest_clickable_links", False)) and bool(web_url)

    seen_titles: set[str] = set()
    lines: list[str] = []
    poster_url: str | None = None
    for item in items:
        if not poster_url and isinstance(item.get("poster_url"), str) and item["poster_url"].startswith("http"):
            poster_url = item["poster_url"]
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
        title_md = f"[{title}]({web_url}/file/{item['short_id']})" if clickable else f"**{title}**"
        lines.append(f"• {title_md}{suffix}")
        if len(lines) >= 3:
            break

    site_title = gs.get("site_title") or "TeleIndex"
    summary_lines = [f"🎬 **{ent_count}** file(s) added in Movies / Series"]
    if adult_count > 0:
        summary_lines.append(f"🔞 **{adult_count}** file(s) added in 18+")

    body_lines = "\n".join(lines) if lines else ""
    text = (
        f"🔥 **{site_title} — Today's Update**\n\n"
        + (f"{body_lines}\n\n" if body_lines else "")
        + "\n".join(summary_lines)
    )

    buttons: list[InlineKeyboardButton] = []
    if web_url:
        buttons.append(InlineKeyboardButton("🔍 Browse Website", url=web_url))
    if gs.get("digest_show_request_btn") and gs.get("request_group_url"):
        buttons.append(InlineKeyboardButton("📝 Request Movie", url=gs["request_group_url"]))
    markup = InlineKeyboardMarkup([buttons]) if buttons else None

    if gs.get("digest_delete_previous") and gs.get("last_digest_msg_id"):
        try:
            await client.delete_messages(int(target_chat), int(gs["last_digest_msg_id"]))
        except Exception:
            pass

    sent = None
    if gs.get("digest_use_poster") and poster_url:
        try:
            sent = await client.send_photo(
                int(target_chat), photo=poster_url, caption=text, reply_markup=markup
            )
        except Exception:
            sent = None
    if sent is None:
        try:
            sent = await client.send_message(int(target_chat), text, reply_markup=markup)
        except Exception as exc:
            logger.warning("Digest markdown send failed (%s), retrying plain text", exc)
            try:
                plain = re.sub(r"[*_`]", "", text)
                sent = await client.send_message(
                    int(target_chat), plain, parse_mode=None, reply_markup=markup
                )
            except Exception as exc2:
                logger.warning("Digest send failed completely: %s", exc2)
                return False, 0, f"Failed to send digest: {exc2}"

    sent_id = getattr(sent, "id", None)
    await db.update_global_settings(
        {
            "last_digest_at": datetime.now(timezone.utc),
            **({"last_digest_msg_id": sent_id} if sent_id else {}),
        }
    )
    del_hours = int(gs.get("digest_auto_delete_hours") or 0)
    if del_hours > 0 and sent_id is not None:
        await db.add_pending_delete(
            int(target_chat),
            sent_id,
            datetime.now(timezone.utc) + timedelta(hours=del_hours),
        )
    return True, ent_count + adult_count, f"Posted digest ({ent_count} + {adult_count} files) to {target_chat}"


async def daily_digest_loop(
    client: Any, db: Database, settings: Settings, check_interval: int = 600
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
