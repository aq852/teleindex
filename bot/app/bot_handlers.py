import asyncio
import logging
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote_plus

import httpx
from hydrogram import filters
from hydrogram.types import (
    BotCommand,
    BotCommandScopeChat,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
)

from app.config import Settings
from app.db import Database
from app.digest import send_daily_digest
from app.extractor import extract_file_metadata, parse_telegram_link
from app.tmdb import clean_release_title, extract_tmdb_query, fetch_tmdb_metadata

logger = logging.getLogger(__name__)

_ACTIVE_STATUSES = {"owner", "creator", "administrator", "member", "restricted"}
_SEARCH_QUERY_CACHE: dict[str, str] = {}
_LAST_ACTION_AT: dict[tuple[str, int], float] = {}
_LAST_WARNED_AT: dict[tuple[str, int], float] = {}


def get_rate_limit_remaining(
    action: str, user_id: int, cooldown_seconds: int, admin_ids: set[int] | None = None
) -> int:
    """Return remaining cooldown seconds if rate-limited, or 0 if allowed."""
    if cooldown_seconds <= 0 or (admin_ids and user_id in admin_ids):
        return 0
    now = time.monotonic()
    prev = _LAST_ACTION_AT.get((action, user_id))
    if prev is not None:
        elapsed = now - prev
        if elapsed < cooldown_seconds:
            return max(1, int(cooldown_seconds - elapsed + 0.99))
    return 0


def should_send_rate_limit_warning(
    action: str, user_id: int, cooldown_seconds: int
) -> bool:
    """Send at most one cooldown warning per window so bot never spams replies."""
    now = time.monotonic()
    key = (action, user_id)
    last_action = _LAST_ACTION_AT.get(key, 0.0)
    last_warned = _LAST_WARNED_AT.get(key, 0.0)
    if last_warned >= last_action and (now - last_warned) < cooldown_seconds:
        return False
    _LAST_WARNED_AT[key] = now
    return True


def record_rate_limit(action: str, user_id: int) -> None:
    _LAST_ACTION_AT[(action, user_id)] = time.monotonic()


def check_rate_limit(
    action: str, user_id: int, cooldown_seconds: int, admin_ids: set[int] | None = None
) -> int:
    rem = get_rate_limit_remaining(action, user_id, cooldown_seconds, admin_ids)
    if rem == 0:
        record_rate_limit(action, user_id)
    return rem


def _channel_join_url(channel: dict[str, Any]) -> str | None:
    if channel.get("invite_link"):
        return channel["invite_link"]
    if channel.get("username"):
        return f"https://t.me/{channel['username'].lstrip('@')}"
    return None


async def check_force_join(
    client: Any, db: Database, user_id: int
) -> list[dict[str, Any]]:
    """Return list of force-join channels the user has not joined yet."""
    required = await db.list_channels(role="force_join")
    missing: list[dict[str, Any]] = []

    for ch in required:
        try:
            member = await client.get_chat_member(ch["chat_id"], user_id)
            raw_status = getattr(member, "status", "")
            status_val = getattr(raw_status, "value", str(raw_status)).lower()
            if status_val not in _ACTIVE_STATUSES:
                missing.append(ch)
            elif status_val == "restricted" and not getattr(member, "is_member", True):
                missing.append(ch)
        except Exception as exc:
            err_up = str(exc).upper()
            if any(k in err_up for k in ("CHAT_ADMIN_REQUIRED", "CHANNEL_PRIVATE", "PEER_ID_INVALID")):
                logger.warning(
                    "Bot lacks admin/access in FSub chat %s (%s) — skipping check",
                    ch["chat_id"],
                    exc,
                )
                continue
            if "notparticipant" not in type(exc).__name__.lower():
                logger.warning("Force-join check failed for chat %s: %s", ch["chat_id"], exc)
            missing.append(ch)

    return missing


async def sync_bot_commands(client: Any, admin_ids: set[int] | None = None) -> None:
    """Auto-register user and admin bot command menus with Telegram."""
    user_cmds = [
        BotCommand("start", "Start bot & open portal"),
        BotCommand("search", "Search indexed movies & files"),
        BotCommand("redeem", "Activate a VIP redeem code"),
        BotCommand("myplan", "Check your VIP status & expiry"),
    ]
    admin_cmds = user_cmds + [
        BotCommand("stats", "View 24h/7d user & file stats"),
        BotCommand("broadcast", "Broadcast message or post to all users"),
        BotCommand("digest", "Post today's new additions digest"),
        BotCommand("gencode", "Generate VIP redeem codes"),
        BotCommand("addpremium", "Grant VIP to a user ID"),
        BotCommand("removepremium", "Remove VIP from a user ID"),
        BotCommand("ban", "Ban a user ID"),
        BotCommand("unban", "Unban a user ID"),
        BotCommand("maintenance", "Toggle maintenance mode (on/off)"),
        BotCommand("index", "Backfill/scan a channel"),
    ]
    try:
        await client.set_bot_commands(user_cmds)
    except Exception as exc:
        logger.warning("Failed to set default bot commands: %s", exc)
    for uid in admin_ids or set():
        try:
            await client.set_bot_commands(admin_cmds, scope=BotCommandScopeChat(chat_id=uid))
        except Exception as exc:
            logger.debug("Could not set admin commands for %s: %s", uid, exc)


def _series_sub_key(file_name: str, extra_words: list[str] | None = None) -> tuple[str, str]:
    series_title = extract_tmdb_query(file_name, extra_words=extra_words)[0]
    series_key = re.sub(r"[^a-z0-9]+", " ", series_title.lower()).strip()[:48]
    return series_key, series_title


async def check_bot_verification(
    client: Any,
    db: Database,
    user_id: int,
    reply_target: int,
    admin_ids: set[int] | None = None,
    is_adult_bot: bool = False,
) -> bool:
    """Require one-time shortener verification before delivery or search (isolated per bot)."""
    if admin_ids and user_id in admin_ids:
        return True
    if await db.is_premium_user(user_id):
        return True
    if is_adult_bot:
        if await db.is_adult_bot_verified(user_id):
            return True
    else:
        if await db.is_main_bot_verified(user_id):
            return True

    gs = await db.get_global_settings()
    enabled = (
        bool(gs.get("adult_bot_verifier_enabled", True))
        if is_adult_bot
        else bool(gs.get("main_bot_verifier_enabled", False))
    )
    if not enabled:
        return True

    hours = int(
        gs.get("adult_unlock_hours", 12)
        if is_adult_bot
        else gs.get("main_unlock_hours", 12)
    )
    me = await client.get_me()
    bot_user = (getattr(me, "username", None) or "").lstrip("@")
    if not bot_user:
        return True

    scope = "adult_bot" if is_adult_bot else "main_bot"
    prefix = "averify_" if is_adult_bot else "mverify_"
    token = await db.create_season_token(user_id, scope, 0, ttl_minutes=15)
    target_url = f"https://t.me/{bot_user}?start={prefix}{token}"
    verify_url = target_url

    if is_adult_bot:
        if gs.get("shortener_url") and gs.get("shortener_api_key"):
            short = await _shorten_url(gs["shortener_url"], gs["shortener_api_key"], target_url)
            if short:
                verify_url = short
    else:
        pool = await db.get_round_robin_main_shorteners()
        for entry in pool:
            short = await _shorten_url(entry["url"], entry["api_key"], target_url)
            await db.record_main_shortener_hit(entry["url"], bool(short))
            if short:
                verify_url = short
                break

    kb = [[InlineKeyboardButton(f"🔓 Verify Now ({hours}h Unlock)", url=verify_url)]]
    prem_url = (gs.get("premium_url") or "").strip()
    if prem_url:
        kb.append([InlineKeyboardButton("👑 Get VIP (No Verification)", url=prem_url)])
    title = "🔞 **Verification Required**" if is_adult_bot else "🔐 **Verification Required**"
    label = "18+ bot files & search" if is_adult_bot else "Movies & Files"
    await client.send_message(
        reply_target,
        f"{title}\n\nVerify once to unlock {label} for **{hours} hours**, or upgrade to **VIP** for instant access!",
        reply_markup=InlineKeyboardMarkup(kb),
    )
    return False


async def check_adult_bot_verification(
    client: Any,
    db: Database,
    user_id: int,
    reply_target: int,
    admin_ids: set[int] | None = None,
) -> bool:
    """Backward-compatible wrapper for 18+ bot verification."""
    return await check_bot_verification(
        client, db, user_id, reply_target, admin_ids=admin_ids, is_adult_bot=True
    )


async def check_user_access(
    client: Any,
    db: Database,
    user_id: int,
    reply_target: int,
    admin_ids: set[int] | None = None,
) -> bool:
    """Block banned users and enforce maintenance mode for non-admins."""
    if admin_ids and user_id in admin_ids:
        return True
    if await db.is_banned(user_id):
        await client.send_message(reply_target, "🚫 You are banned from using this bot.")
        return False
    gs = await db.get_global_settings()
    if gs.get("maintenance_mode"):
        msg = gs.get("maintenance_message") or "We are currently undergoing maintenance."
        await client.send_message(reply_target, f"🛠️ {msg}")
        return False
    return True


def _clean_delivery_caption(raw_caption: str | None) -> str:
    """Strip external @mentions, t.me/links, and promo URLs from file captions on delivery."""
    if not raw_caption:
        return ""
    cleaned = re.sub(r"https?://\S+|t\.me/\S+|@[A-Za-z0-9_]{2,}", "", raw_caption, flags=re.I)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


async def handle_file_delivery(
    client: Any,
    db: Database,
    user_id: int,
    reply_target: int,
    short_id: str,
    admin_ids: set[int] | None = None,
    is_adult_bot: bool = False,
) -> None:
    """Verify Force Join, copy file to user DM, and schedule auto-delete."""
    if not await check_user_access(client, db, user_id, reply_target, admin_ids):
        return
    settings = await db.get_global_settings()
    wait_sec = get_rate_limit_remaining(
        "delivery", user_id, int(settings.get("rate_limit_seconds", 10)), admin_ids
    )
    if wait_sec > 0:
        if should_send_rate_limit_warning(
            "delivery", user_id, int(settings.get("rate_limit_seconds", 10))
        ):
            await client.send_message(
                reply_target,
                f"Please wait **{wait_sec} sec(s)** before requesting another file.",
            )
        return

    file_doc = await db.get_file(short_id, include_hidden=False)
    if not file_doc:
        await client.send_message(
            reply_target,
            "File not found or no longer available.",
        )
        return

    missing = await check_force_join(client, db, user_id)
    if missing:
        buttons = []
        for ch in missing:
            url = _channel_join_url(ch)
            label = ch.get("title") or ch.get("username") or "Join Channel"
            if url:
                buttons.append([InlineKeyboardButton(f"Join {label}", url=url)])
        buttons.append(
            [InlineKeyboardButton("Verify & Get File", callback_data=f"verify_{short_id}")]
        )
        await client.send_message(
            reply_target,
            "Please join the required channel(s) below first, then tap Verify & Get File.",
            reply_markup=InlineKeyboardMarkup(buttons),
        )
        return

    is_premium = await db.is_premium_user(user_id)
    delete_after = int(
        settings.get("premium_auto_delete_seconds", 3600)
        if is_premium
        else settings.get("auto_delete_seconds", 300)
    )

    channels = await db.list_channels()
    ch_protect = any(
        ch["chat_id"] == file_doc["chat_id"] and ch.get("protect_content", False)
        for ch in channels
    )
    if file_doc.get("category") == "adult" and settings.get("adult_protect_content"):
        ch_protect = True
    should_protect = bool(ch_protect and not is_premium)

    web_url = (settings.get("web_url") or "").strip().rstrip("/")
    req_url = (settings.get("request_group_url") or "").strip()
    fsub_ch = next(
        (ch for ch in channels if ch.get("role") == "force_join" and _channel_join_url(ch)),
        None,
    )
    backup_url = (
        (_channel_join_url(fsub_ch) if fsub_ch else None)
        or (settings.get("fsub_channel_link") or "").strip()
        or req_url
    )
    site_name = (settings.get("site_name") or "AkMovieVerse").strip() or "AkMovieVerse"
    backup_name = ((fsub_ch.get("title") or "").strip() if fsub_ch else "") or site_name
    footer_parts: list[str] = []
    if backup_url:
        footer_parts.append(f"📢 Join Backup: [{backup_name}]({backup_url})")
    if web_url:
        footer_parts.append(f"🌐 [Browse Portal]({web_url})")
    footer = " • ".join(footer_parts)

    base_caption = _clean_delivery_caption(file_doc.get("caption"))
    parts_cap: list[str] = []
    if base_caption:
        parts_cap.append(base_caption)
    if footer:
        parts_cap.append(footer)
    if delete_after > 0:
        mins = max(1, round(delete_after / 60)) if delete_after >= 60 else delete_after
        unit = "min(s)" if delete_after >= 60 else "sec(s)"
        parts_cap.append(f"Note: This message will auto-delete in {mins} {unit}.")

    caption = "\n\n".join(parts_cap) if parts_cap else None
    if caption and len(caption) > 1024:
        caption = caption[:1021] + "..."

    try:
        copy_kwargs: dict[str, Any] = {
            "chat_id": user_id,
            "from_chat_id": file_doc["chat_id"],
            "message_id": file_doc["message_id"],
            "caption": caption,
        }
        if should_protect:
            copy_kwargs["protect_content"] = True
        sent = await client.copy_message(**copy_kwargs)
    except Exception as exc:
        logger.warning("Failed to deliver file %s to user %s: %s", short_id, user_id, exc)
        err_upper = str(exc).upper()
        if any(
            code in err_upper
            for code in (
                "MESSAGE_ID_INVALID",
                "MESSAGE_EMPTY",
                "CHAT_ID_INVALID",
                "CHANNEL_INVALID",
                "PEER_ID_INVALID",
            )
        ):
            await db.update_file(short_id, {"hidden": True})
            logger.info("Auto-hid deleted/invalid file %s", short_id)
        await client.send_message(
            reply_target,
            "Unable to deliver this file right now. It may have been removed from the source channel.",
        )
        return

    await db.increment_clicks(short_id)
    record_rate_limit("delivery", user_id)

    if delete_after > 0 and sent is not None:
        delete_at = datetime.now(timezone.utc) + timedelta(seconds=delete_after)
        await db.add_pending_delete(
            user_id, sent.id, delete_at, bot_kind="adult" if is_adult_bot else "main"
        )


async def run_broadcast(
    client: Any,
    db: Database,
    text: str | None = None,
    from_chat_id: int | None = None,
    message_id: int | None = None,
    state: dict[str, Any] | None = None,
) -> dict[str, int]:
    """Broadcast a text message or copied post to all bot users, cleaning up blocked users."""
    user_ids = await db.list_bot_user_ids()
    stats = {"total": len(user_ids), "sent": 0, "failed": 0, "removed": 0}
    if state is not None:
        state.update(stats)

    for uid in user_ids:
        for attempt in range(2):
            try:
                if from_chat_id is not None and message_id is not None:
                    await client.copy_message(
                        chat_id=uid, from_chat_id=from_chat_id, message_id=message_id
                    )
                elif text:
                    await client.send_message(uid, text)
                stats["sent"] += 1
                break
            except Exception as exc:
                err_up = str(exc).upper()
                wait_val = getattr(exc, "value", None)
                if attempt == 0 and ("FLOOD_WAIT" in err_up or isinstance(wait_val, (int, float))):
                    await asyncio.sleep(min(float(wait_val or 5), 30.0) + 0.5)
                    continue
                if any(
                    code in err_up
                    for code in ("USER_IS_BLOCKED", "INPUT_USER_DEACTIVATED", "PEER_ID_INVALID")
                ):
                    await db.delete_bot_user(uid)
                    stats["removed"] += 1
                else:
                    stats["failed"] += 1
                break
        if state is not None:
            state["sent"] = stats["sent"]
            state["failed"] = stats["failed"]
            state["removed"] = stats["removed"]
        await asyncio.sleep(0.05)

    return stats


async def _shorten_url(api_url: str, api_key: str, target_url: str) -> str | None:
    """Shorten a URL using standard link shortener APIs (JSON or plain-text response)."""
    base = api_url.strip()
    if not base:
        return None
    # Auto-append /api when user enters a bare domain like https://linkshortify.com
    if re.fullmatch(r"https?://[^/?]+/?", base, re.I):
        base = base.rstrip("/") + "/api"
    if "{url}" in base:
        req_url = base.replace("{api}", quote_plus(api_key.strip())).replace(
            "{url}", quote_plus(target_url)
        )
    elif "url=" in base.lower():
        req_url = f"{base}{quote_plus(target_url)}"
    else:
        sep = "&" if "?" in base else "?"
        req_url = f"{base}{sep}api={quote_plus(api_key.strip())}&url={quote_plus(target_url)}"
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        ),
        "Accept": "application/json, text/plain, */*",
    }
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True, headers=headers) as hc:
            res = await hc.get(req_url)
            if res.status_code != 200:
                logger.warning(
                    "Shortener API HTTP %s for %s: %s",
                    res.status_code,
                    base,
                    (res.text or "")[:200],
                )
                return None
            body = (res.text or "").strip()
            if body.startswith("http") and "\n" not in body and " " not in body:
                return body
            try:
                data = res.json()
            except Exception:
                logger.warning("Shortener non-JSON response from %s: %s", base, body[:200])
                return None
            if isinstance(data, dict):
                candidates = [data]
                if isinstance(data.get("data"), dict):
                    candidates.append(data["data"])
                for obj in candidates:
                    for key in ("shortenedUrl", "short_url", "shortened", "url", "link"):
                        val = obj.get(key)
                        if isinstance(val, str) and val.startswith("http"):
                            return val
            logger.warning("Shortener JSON missing URL from %s: %s", base, body[:200])
    except Exception as exc:
        logger.warning("Shortener API call failed for %s: %s", base, exc)
    return None


async def handle_season_delivery(
    client: Any,
    db: Database,
    user_id: int,
    reply_target: int,
    short_id: str,
    season_num: int,
    admin_ids: set[int] | None = None,
    offset: int = 0,
    skip_shortener: bool = False,
) -> None:
    """Verify Force Join (and optional shortener) and deliver season episodes in batches of 15."""
    if not await check_user_access(client, db, user_id, reply_target, admin_ids):
        return
    gs = await db.get_global_settings()
    if not gs.get("full_season_enabled", True):
        await client.send_message(
            reply_target,
            "❌ **Get Full Season** is currently disabled by the admin.",
        )
        return
    is_prem_early = await db.is_premium_user(user_id)
    if (
        gs.get("full_season_vip_only", False)
        and not is_prem_early
        and not (admin_ids and user_id in admin_ids)
    ):
        prem_url = (gs.get("premium_url") or "").strip()
        kb = [[InlineKeyboardButton("👑 Get VIP", url=prem_url)]] if prem_url else []
        await client.send_message(
            reply_target,
            "👑 **VIP Only Feature**\n\n**Get Full Season** is only available for VIP members.",
            reply_markup=InlineKeyboardMarkup(kb) if kb else None,
        )
        return
    wait_sec = get_rate_limit_remaining(
        "delivery", user_id, int(gs.get("rate_limit_seconds", 10)), admin_ids
    )
    if wait_sec > 0:
        if should_send_rate_limit_warning(
            "delivery", user_id, int(gs.get("rate_limit_seconds", 10))
        ):
            await client.send_message(
                reply_target,
                f"Please wait **{wait_sec} sec(s)** before requesting another file.",
            )
        return

    anchor = await db.get_file(short_id, include_hidden=False)
    if not anchor:
        await client.send_message(reply_target, "Series not found or no longer available.")
        return

    missing = await check_force_join(client, db, user_id)
    if missing:
        buttons = []
        for ch in missing:
            url = _channel_join_url(ch)
            label = ch.get("title") or ch.get("username") or "Join Channel"
            if url:
                buttons.append([InlineKeyboardButton(f"Join {label}", url=url)])
        buttons.append(
            [
                InlineKeyboardButton(
                    "Verify & Get Season",
                    callback_data=f"verify_season_{short_id}_{season_num}",
                )
            ]
        )
        await client.send_message(
            reply_target,
            "Please join the required channel(s) below first, then tap Verify & Get Season.",
            reply_markup=InlineKeyboardMarkup(buttons),
        )
        return

    is_premium = await db.is_premium_user(user_id)
    is_admin = bool(admin_ids and user_id in admin_ids)
    if (
        offset == 0
        and not skip_shortener
        and gs.get("shortener_enabled")
        and gs.get("shortener_url")
        and gs.get("shortener_api_key")
        and not is_premium
        and not is_admin
    ):
        me = await client.get_me()
        bot_user = (getattr(me, "username", None) or "").lstrip("@")
        if bot_user:
            token = await db.create_season_token(user_id, short_id, season_num)
            target_url = f"https://t.me/{bot_user}?start=sverify_{token}"
            short_url = await _shorten_url(
                gs["shortener_url"], gs["shortener_api_key"], target_url
            )
            if short_url:
                kb = [[InlineKeyboardButton(f"🔓 Unlock Season {season_num}", url=short_url)]]
                prem_url = (gs.get("premium_url") or "").strip()
                if prem_url:
                    kb.append([InlineKeyboardButton("👑 Get Premium (Skip Ads)", url=prem_url)])
                await client.send_message(
                    reply_target,
                    f"To unlock **Season {season_num}** (all episodes), complete the short verification link below, or upgrade to **Premium** for instant direct access!",
                    reply_markup=InlineKeyboardMarkup(kb),
                )
                return

    raw_name = re.sub(r"[._]+", " ", anchor.get("file_name") or "")
    prefix = re.split(r"\bS\d{1,2}\s*E\d{1,3}\b", raw_name, flags=re.I)[0].strip()
    query = prefix or raw_name[:40]
    items, _ = await db.list_files(
        page=1, limit=120, q=query, category=anchor.get("category")
    )

    ep_re = re.compile(rf"\bS0*{season_num}\s*E(\d{{1,3}})\b", re.I)
    by_ep: dict[int, dict[str, Any]] = {}
    for item in items:
        m = ep_re.search(item.get("file_name") or "")
        if not m:
            continue
        ep_num = int(m.group(1))
        if ep_num not in by_ep:
            by_ep[ep_num] = item

    all_episodes = [by_ep[k] for k in sorted(by_ep.keys())]
    if not all_episodes:
        all_episodes = [anchor]
    episodes = all_episodes[offset : offset + 15]
    if not episodes:
        await client.send_message(reply_target, "No more episodes in this season.")
        return

    delete_after = int(
        gs.get("premium_auto_delete_seconds", 3600)
        if is_premium
        else gs.get("auto_delete_seconds", 300)
    )
    channels = await db.list_channels()
    ch_protect_map = {ch["chat_id"]: bool(ch.get("protect_content", False)) for ch in channels}

    await client.send_message(
        reply_target,
        f"Sending **Season {season_num}** ({len(episodes)} episode(s))...",
    )
    for ep_doc in episodes:
        should_protect = bool(ch_protect_map.get(ep_doc["chat_id"], False) and not is_premium)
        try:
            copy_kwargs: dict[str, Any] = {
                "chat_id": user_id,
                "from_chat_id": ep_doc["chat_id"],
                "message_id": ep_doc["message_id"],
            }
            if should_protect:
                copy_kwargs["protect_content"] = True
            sent = await client.copy_message(**copy_kwargs)
            await db.increment_clicks(ep_doc["short_id"])
            if delete_after > 0 and sent is not None:
                delete_at = datetime.now(timezone.utc) + timedelta(seconds=delete_after)
                await db.add_pending_delete(
            user_id, sent.id, delete_at, bot_kind="adult" if is_adult_bot else "main"
        )
        except Exception as exc:
            logger.warning("Season ep delivery failed (%s): %s", ep_doc.get("short_id"), exc)
            err_upper = str(exc).upper()
            if any(
                code in err_upper
                for code in ("MESSAGE_ID_INVALID", "MESSAGE_EMPTY", "CHAT_ID_INVALID", "CHANNEL_INVALID", "PEER_ID_INVALID")
            ):
                await db.update_file(ep_doc["short_id"], {"hidden": True})
        await asyncio.sleep(0.35)

    if len(all_episodes) > offset + 15:
        next_start = offset + 16
        next_end = min(len(all_episodes), offset + 30)
        await client.send_message(
            reply_target,
            f"More episodes available in **Season {season_num}**!",
            reply_markup=InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton(
                            f"Get Next Episodes (E{next_start}–E{next_end})",
                            callback_data=f"season_more_{short_id}_{season_num}_{offset + 15}",
                        )
                    ]
                ]
            ),
        )
    record_rate_limit("delivery", user_id)


def _extract_group_username(url: str) -> str | None:
    if not url:
        return None
    cleaned = url.strip().rstrip("/")
    if "t.me/" in cleaned:
        part = cleaned.split("t.me/", 1)[1].split("/", 1)[0].lstrip("@").lower()
        if part and not part.startswith("+"):
            return part
    return None


async def send_request_group_results(
    db: Database,
    settings: Settings,
    text: str,
    page: int = 1,
    query_token: str | None = None,
    reply_to_message: Any = None,
    edit_message: Any = None,
) -> bool:
    """Render paginated search results inside the request group."""
    gs = await db.get_global_settings()
    channels = await db.list_channels()
    hidden_search = [
        ch["chat_id"] for ch in channels if not ch.get("show_in_search", True)
    ]
    limit = 8
    items, total = await db.list_files(
        page=page, limit=limit, q=text, exclude_chat_ids=hidden_search or None
    )
    if not items:
        if edit_message is not None:
            return False
        chat_id = getattr(getattr(reply_to_message, "chat", None), "id", None)
        req_user_id = getattr(getattr(reply_to_message, "from_user", None), "id", None)
        await db.log_missing_request(text, chat_id, user_id=req_user_id)
        sent = await reply_to_message.reply_text(
            f"❌ **{text}** abhi yahan available nahi hai.\n\n"
            "👇 **Aap hamare in groups me check / try kar sakte hain:**",
            reply_markup=InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton(
                            "🎬 Movies & Series Group",
                            url="https://t.me/movie_seriesgroup",
                        )
                    ],
                    [
                        InlineKeyboardButton(
                            "📢 Backup Request Group",
                            url="https://t.me/+Q79RonPLJ-QxMmRl",
                        )
                    ],
                ]
            ),
        )
        auto_del = int(gs.get("request_group_auto_delete_seconds", 300))
        if auto_del > 0 and sent is not None and chat_id:
            delete_at = datetime.now(timezone.utc) + timedelta(seconds=auto_del)
            await db.add_pending_delete(chat_id, sent.id, delete_at)
        return True

    web_url = (gs.get("web_url") or settings.WEB_URL or "").strip().rstrip("/")
    kb = []
    for item in items:
        label = item["file_name"][:45]
        if web_url:
            kb.append([InlineKeyboardButton(label, url=f"{web_url}/file/{item['short_id']}")])
        elif item.get("category") == "direct_link" and item.get("direct_links"):
            kb.append([InlineKeyboardButton(label, url=item["direct_links"][0]["url"])])

    if not kb:
        return False

    token = query_token or secrets.token_hex(4)
    _SEARCH_QUERY_CACHE[token] = text
    if len(_SEARCH_QUERY_CACHE) > 500:
        _SEARCH_QUERY_CACHE.pop(next(iter(_SEARCH_QUERY_CACHE)))

    total_pages = max(1, (total + limit - 1) // limit)
    if total_pages > 1:
        nav_row = []
        if page > 1:
            nav_row.append(
                InlineKeyboardButton("⬅️ Prev", callback_data=f"gpage_{token}_{page - 1}")
            )
        nav_row.append(InlineKeyboardButton(f"📄 {page}/{total_pages}", callback_data="noop"))
        if page < total_pages:
            nav_row.append(
                InlineKeyboardButton("Next ➡️", callback_data=f"gpage_{token}_{page + 1}")
            )
        kb.append(nav_row)

    msg_text = f"Already available for **{text}** ({total} found):"
    markup = InlineKeyboardMarkup(kb)
    if edit_message is not None:
        await edit_message.edit_text(msg_text, reply_markup=markup)
        return True

    sent = await reply_to_message.reply_text(msg_text, reply_markup=markup)
    auto_del = int(gs.get("request_group_auto_delete_seconds", 300))
    chat_id = getattr(getattr(reply_to_message, "chat", None), "id", None)
    if auto_del > 0 and sent is not None and chat_id:
        delete_at = datetime.now(timezone.utc) + timedelta(seconds=auto_del)
        await db.add_pending_delete(chat_id, sent.id, delete_at)
    return True


async def handle_request_group_message(
    db: Database, settings: Settings, message: Any
) -> bool:
    """Auto-reply in the configured request group if requested file already exists."""
    text = (getattr(message, "text", None) or "").strip()
    if not text or text.startswith("/") or len(text) < 3 or len(text) > 80:
        return False
    if getattr(message, "from_user", None) and getattr(message.from_user, "is_bot", False):
        return False

    gs = await db.get_global_settings()
    req_username = _extract_group_username(gs.get("request_group_url") or "")
    chat_username = (getattr(getattr(message, "chat", None), "username", None) or "").lstrip("@").lower()
    if not req_username or chat_username != req_username:
        return False

    return await send_request_group_results(
        db, settings, text, page=1, reply_to_message=message
    )


async def _send_log(client: Any, db: Database, text: str) -> None:
    try:
        gs = await db.get_global_settings()
        log_chat = gs.get("log_channel_id")
        if log_chat:
            await client.send_message(int(log_chat), text)
    except Exception:
        pass


async def send_bot_search_results(
    client: Any,
    db: Database,
    settings: Settings,
    chat_id: int,
    query: str,
    page: int = 1,
    query_token: str | None = None,
    edit_message: Any = None,
    adult_only: bool = False,
) -> None:
    """Search files, render clean titles with pagination, and schedule auto-clean."""
    gs = await db.get_global_settings()
    if not edit_message:
        cd = min(5, int(gs.get("rate_limit_seconds", 10)))
        wait_sec = check_rate_limit("search", chat_id, cd, settings.admin_id_set)
        if wait_sec > 0:
            if should_send_rate_limit_warning("search", chat_id, cd):
                await client.send_message(
                    chat_id,
                    f"Please wait **{wait_sec} sec(s)** before searching again.",
                )
            return

    limit = 8
    channels = await db.list_channels()
    hidden_search = [
        ch["chat_id"] for ch in channels if not ch.get("show_in_search", True)
    ]
    items, total = await db.list_files(
        page=page,
        limit=limit,
        q=query,
        category="adult" if adult_only else None,
        exclude_chat_ids=None if adult_only else (hidden_search or None),
    )
    web_url = (gs.get("web_url") or settings.WEB_URL or "").strip()
    req_url = (gs.get("request_group_url") or "https://t.me/aksearch").strip()
    extra_words = [
        w.strip() for w in (gs.get("clean_words") or "").split(",") if w.strip()
    ]

    if not items:
        kb = [[InlineKeyboardButton("Request in Group", url=req_url)]] if req_url else []
        text = f"No results found for **{query}**."
        markup = InlineKeyboardMarkup(kb) if kb else None
        if edit_message:
            await edit_message.edit_text(text, reply_markup=markup)
        else:
            await client.send_message(chat_id, text, reply_markup=markup)
        return

    token = query_token or secrets.token_hex(4)
    _SEARCH_QUERY_CACHE[token] = query
    if len(_SEARCH_QUERY_CACHE) > 500:
        _SEARCH_QUERY_CACHE.pop(next(iter(_SEARCH_QUERY_CACHE)))

    kb = []
    for item in items:
        clean_title = clean_release_title(item["file_name"], extra_words=extra_words)
        qual = f" • {item['quality']}" if item.get("quality") else ""
        sz_bytes = int(item.get("file_size") or 0)
        if sz_bytes >= 1024**3:
            sz_str = f" • {sz_bytes / 1024**3:.1f} GB"
        elif sz_bytes >= 1024**2:
            sz_str = f" • {round(sz_bytes / 1024**2)} MB"
        else:
            sz_str = ""
        icon = "🔞" if item.get("category") == "adult" else "🎬"
        label = f"{icon} {clean_title[:32]}{qual}{sz_str}"
        if item.get("category") == "direct_link" and item.get("direct_links"):
            kb.append([InlineKeyboardButton(label, url=item["direct_links"][0]["url"])])
        else:
            kb.append([InlineKeyboardButton(label, callback_data=f"get_{item['short_id']}")])

    total_pages = max(1, (total + limit - 1) // limit)
    if total_pages > 1:
        nav_row = []
        if page > 1:
            nav_row.append(
                InlineKeyboardButton("⬅️ Prev", callback_data=f"spage_{token}_{page - 1}")
            )
        nav_row.append(
            InlineKeyboardButton(f"📄 {page}/{total_pages}", callback_data="noop")
        )
        if page < total_pages:
            nav_row.append(
                InlineKeyboardButton("Next ➡️", callback_data=f"spage_{token}_{page + 1}")
            )
        kb.append(nav_row)

    if web_url:
        portal_href = f"{web_url.rstrip('/')}/?cat=adult" if adult_only else web_url
        kb.append([InlineKeyboardButton("🌐 View All on Web Portal", url=portal_href)])

    text = f"🔎 **Search Results:** `{query}`\n📄 Page **{page}/{total_pages}** • **{total}** matches found"
    markup = InlineKeyboardMarkup(kb)

    if edit_message:
        await edit_message.edit_text(text, reply_markup=markup)
        return

    sent = await client.send_message(chat_id, text, reply_markup=markup)
    auto_del = int(gs.get("request_group_auto_delete_seconds", 300))
    if auto_del > 0 and sent is not None:
        delete_at = datetime.now(timezone.utc) + timedelta(seconds=auto_del)
        await db.add_pending_delete(
            chat_id, sent.id, delete_at, bot_kind="adult" if adult_only else "main"
        )


async def send_welcome_with_fsub(
    client: Any,
    db: Database,
    settings: Settings,
    user_id: int,
    reply_target: int,
    is_adult_bot: bool = False,
) -> None:
    """Enforce Force Join on /start, then show welcome message with portal & request buttons."""
    missing = await check_force_join(client, db, user_id)
    if missing:
        buttons = []
        for ch in missing:
            url = _channel_join_url(ch)
            label = ch.get("title") or ch.get("username") or "Join Channel"
            if url:
                buttons.append([InlineKeyboardButton(f"Join {label}", url=url)])
        buttons.append(
            [InlineKeyboardButton("Verify & Continue", callback_data="verify_start")]
        )
        await client.send_message(
            reply_target,
            "Please join the required channel(s) below first to use the bot, then tap **Verify & Continue**.",
            reply_markup=InlineKeyboardMarkup(buttons),
        )
        return

    gs = await db.get_global_settings()
    site_title = gs.get("site_title", "TeleIndex")
    raw_welcome = gs.get("welcome_message") or f"🎬 **Welcome to {site_title}!**"
    welcome_text = raw_welcome.replace("{site_title}", site_title)
    if gs.get("bot_notice_enabled") and (gs.get("bot_notice_text") or "").strip():
        welcome_text = f"📢 **Notice:** {(gs.get('bot_notice_text') or '').strip()}\n\n{welcome_text}"

    kb = []
    web_url = (gs.get("web_url") or settings.WEB_URL or "").strip().rstrip("/")
    req_url = (gs.get("request_group_url") or "https://t.me/aksearch").strip()
    if web_url:
        portal_href = f"{web_url}/?cat=adult" if is_adult_bot else web_url
        kb.append([InlineKeyboardButton("🌐 Browse Web Portal", url=portal_href)])
    if req_url:
        kb.append([InlineKeyboardButton("📩 Request Movie / File", url=req_url)])

    await client.send_message(
        reply_target,
        welcome_text,
        reply_markup=InlineKeyboardMarkup(kb) if kb else None,
    )


def register_handlers(
    app: Any,
    db: Database,
    settings: Settings,
    backfill_manager: Any,
    is_adult_bot: bool = False,
) -> None:
    """Attach Hydrogram bot handlers for indexing, /start delivery, and /index."""

    @app.on_message(
        filters.private & filters.text & ~filters.regex(r"^/") & ~filters.me & ~filters.bot
    )
    async def on_dm_direct_search(client: Any, message: Any) -> None:
        if message.reply_to_message:
            return
        if message.from_user:
            await db.upsert_bot_user(
                message.from_user.id,
                message.from_user.first_name,
                message.from_user.username,
            )
            if not await check_user_access(
                client, db, message.from_user.id, message.chat.id, settings.admin_id_set
            ):
                return
            if not await check_bot_verification(
                client,
                db,
                message.from_user.id,
                message.chat.id,
                settings.admin_id_set,
                is_adult_bot=is_adult_bot,
            ):
                return
        query = (message.text or "").strip()
        if len(query) < 2 or len(query) > 80:
            return
        await send_bot_search_results(
            client, db, settings, message.chat.id, query, adult_only=is_adult_bot
        )

    @app.on_message(filters.group & filters.text)
    async def on_group_request(client: Any, message: Any) -> None:
        await handle_request_group_message(db, settings, message)

    @app.on_message(filters.command("start") & filters.private)
    async def on_start(client: Any, message: Any) -> None:
        if message.from_user:
            await db.upsert_bot_user(
                message.from_user.id,
                message.from_user.first_name,
                message.from_user.username,
            )
            if not await check_user_access(
                client, db, message.from_user.id, message.chat.id, settings.admin_id_set
            ):
                return
        parts = (message.text or "").split(maxsplit=1)
        if message.from_user:
            logger.info("/start parts=%r user=%s adult_bot=%s", parts, message.from_user.id, is_adult_bot)
        if len(parts) == 2 and parts[1].startswith("mverify_"):
            token = parts[1][8:].strip()
            gs = await db.get_global_settings()
            min_sec = int(gs.get("verify_min_seconds", 10))
            tok = await db.consume_season_token(token, message.from_user.id, min_seconds=min_sec)
            if not tok:
                await message.reply_text(
                    "Verification link expired or already used. Please try again."
                )
                return
            if tok.get("too_fast"):
                await message.reply_text(
                    f"⚠️ **Bypass Detected!**\n\nPlease complete the shortener link properly and wait **{tok['wait']} sec(s)** before tapping Start."
                )
                return
            hours = int(gs.get("main_unlock_hours", 12))
            await db.set_main_bot_verified(message.from_user.id, hours=hours)
            await message.reply_text(
                f"✅ **Verified for {hours} hours!**\n\nYou can now search and receive Movies & Files here."
            )
            return
        if len(parts) == 2 and parts[1].startswith("averify_"):
            token = parts[1][8:].strip()
            gs = await db.get_global_settings()
            min_sec = int(gs.get("verify_min_seconds", 10))
            tok = await db.consume_season_token(token, message.from_user.id, min_seconds=min_sec)
            if not tok:
                await message.reply_text(
                    "Verification link expired or already used. Please try again."
                )
                return
            if tok.get("too_fast"):
                await message.reply_text(
                    f"⚠️ **Bypass Detected!**\n\nPlease complete the shortener link properly and wait **{tok['wait']} sec(s)** before tapping Start."
                )
                return
            hours = int(gs.get("adult_unlock_hours", 12))
            await db.set_adult_bot_verified(message.from_user.id, hours=hours)
            await message.reply_text(
                f"✅ **Verified for {hours} hours!**\n\nYou can now search and receive 18+ files here."
            )
            return
        if len(parts) == 2 and parts[1].startswith("sub_"):
            sub_sid = parts[1][4:].strip()
            fdoc = await db.get_file(sub_sid, include_hidden=False)
            if not fdoc:
                await message.reply_text("Series not found.")
                return
            gs_sub = await db.get_global_settings()
            ew = [w.strip() for w in (gs_sub.get("clean_words") or "").split(",") if w.strip()]
            series_key, series_title = _series_sub_key(fdoc["file_name"], extra_words=ew)
            await db.subscribe_series(message.from_user.id, series_key, series_title)
            await message.reply_text(
                f"🔔 **Subscribed to {series_title}!**\n\n"
                "You will receive an instant DM whenever a new episode is uploaded.",
                reply_markup=InlineKeyboardMarkup(
                    [[InlineKeyboardButton("🔕 Unsubscribe", callback_data=f"unsub_{series_key}")]]
                ),
            )
            return
        if len(parts) == 2 and parts[1].startswith("sverify_"):
            token = parts[1][8:].strip()
            tok = await db.consume_season_token(token, message.from_user.id)
            if not tok:
                await message.reply_text(
                    "Verification link expired or already used. Please tap **Get Full Season** again."
                )
                return
            await handle_season_delivery(
                client,
                db,
                message.from_user.id,
                message.chat.id,
                tok["short_id"],
                int(tok["season_num"]),
                admin_ids=settings.admin_id_set,
                offset=0,
                skip_shortener=True,
            )
            return
        if len(parts) == 2 and parts[1].startswith("season_"):
            seg = parts[1][7:].rsplit("_", 1)
            if len(seg) == 2 and seg[1].isdigit():
                await handle_season_delivery(
                    client,
                    db,
                    message.from_user.id,
                    message.chat.id,
                    seg[0].strip(),
                    int(seg[1]),
                    admin_ids=settings.admin_id_set,
                )
                return
        if len(parts) == 2 and parts[1].startswith("file_"):
            if not await check_bot_verification(
                client,
                db,
                message.from_user.id,
                message.chat.id,
                settings.admin_id_set,
                is_adult_bot=is_adult_bot,
            ):
                return
            short_id = parts[1][5:].strip()
            await handle_file_delivery(
                client,
                db,
                message.from_user.id,
                message.chat.id,
                short_id,
                admin_ids=settings.admin_id_set,
                is_adult_bot=is_adult_bot,
            )
            return

        await send_welcome_with_fsub(
            client,
            db,
            settings,
            message.from_user.id,
            message.chat.id,
            is_adult_bot=is_adult_bot,
        )

    @app.on_message(filters.command("search") & filters.private)
    async def on_search(client: Any, message: Any) -> None:
        if message.from_user:
            await db.upsert_bot_user(
                message.from_user.id,
                message.from_user.first_name,
                message.from_user.username,
            )
            if not await check_user_access(
                client, db, message.from_user.id, message.chat.id, settings.admin_id_set
            ):
                return
        if message.from_user and not await check_bot_verification(
            client,
            db,
            message.from_user.id,
            message.chat.id,
            settings.admin_id_set,
            is_adult_bot=is_adult_bot,
        ):
            return
        parts = (message.text or "").split(maxsplit=1)
        if len(parts) < 2 or not parts[1].strip():
            await message.reply_text("Usage: `/search <movie or file name>` (or just type the name directly!)")
            return
        await send_bot_search_results(
            client, db, settings, message.chat.id, parts[1].strip(), adult_only=is_adult_bot
        )

    @app.on_callback_query(filters.regex(r"^gpage_([A-Za-z0-9]+)_(\d+)$"))
    async def on_group_search_page(client: Any, callback_query: Any) -> None:
        token = callback_query.matches[0].group(1)
        page = int(callback_query.matches[0].group(2))
        query = _SEARCH_QUERY_CACHE.get(token)
        if not query:
            await callback_query.answer("Search expired. Please type again.", show_alert=True)
            return
        await callback_query.answer()
        await send_request_group_results(
            db,
            settings,
            query,
            page=page,
            query_token=token,
            edit_message=callback_query.message,
        )

    @app.on_callback_query(filters.regex(r"^spage_([A-Za-z0-9]+)_(\d+)$"))
    async def on_search_page(client: Any, callback_query: Any) -> None:
        token = callback_query.matches[0].group(1)
        page = int(callback_query.matches[0].group(2))
        query = _SEARCH_QUERY_CACHE.get(token)
        if not query:
            await callback_query.answer("Search expired, please search again.", show_alert=True)
            return
        await callback_query.answer()
        await send_bot_search_results(
            client,
            db,
            settings,
            callback_query.message.chat.id,
            query,
            page=page,
            query_token=token,
            edit_message=callback_query.message,
            adult_only=is_adult_bot,
        )

    @app.on_callback_query(filters.regex(r"^noop$"))
    async def on_noop(client: Any, callback_query: Any) -> None:
        await callback_query.answer()

    @app.on_callback_query(filters.regex(r"^verify_start$"))
    async def on_verify_start(client: Any, callback_query: Any) -> None:
        await callback_query.answer()
        await send_welcome_with_fsub(
            client,
            db,
            settings,
            callback_query.from_user.id,
            callback_query.message.chat.id,
            is_adult_bot=is_adult_bot,
        )

    @app.on_callback_query(filters.regex(r"^season_more_(.+)_(\d+)_(\d+)$"))
    async def on_season_more(client: Any, callback_query: Any) -> None:
        short_id = callback_query.matches[0].group(1)
        season_num = int(callback_query.matches[0].group(2))
        offset = int(callback_query.matches[0].group(3))
        await callback_query.answer()
        await handle_season_delivery(
            client,
            db,
            callback_query.from_user.id,
            callback_query.message.chat.id,
            short_id,
            season_num,
            admin_ids=settings.admin_id_set,
            offset=offset,
            skip_shortener=True,
        )

    @app.on_callback_query(filters.regex(r"^verify_season_(.+)_(\d+)$"))
    async def on_verify_season(client: Any, callback_query: Any) -> None:
        short_id = callback_query.matches[0].group(1)
        season_num = int(callback_query.matches[0].group(2))
        await callback_query.answer()
        await handle_season_delivery(
            client,
            db,
            callback_query.from_user.id,
            callback_query.message.chat.id,
            short_id,
            season_num,
            admin_ids=settings.admin_id_set,
        )

    @app.on_callback_query(filters.regex(r"^(?:verify|get)_(.+)$"))
    async def on_verify(client: Any, callback_query: Any) -> None:
        short_id = callback_query.matches[0].group(1)
        await callback_query.answer()
        if not await check_bot_verification(
            client,
            db,
            callback_query.from_user.id,
            callback_query.message.chat.id,
            settings.admin_id_set,
            is_adult_bot=is_adult_bot,
        ):
            return
        await handle_file_delivery(
            client,
            db,
            callback_query.from_user.id,
            callback_query.message.chat.id,
            short_id,
            admin_ids=settings.admin_id_set,
            is_adult_bot=is_adult_bot,
        )

    @app.on_message(filters.command("myplan") & filters.private)
    async def on_myplan_cmd(client: Any, message: Any) -> None:
        if not message.from_user:
            return
        prem = await db.get_premium_user(message.from_user.id)
        if prem:
            exp = prem["expires_at"].strftime("%Y-%m-%d %H:%M UTC")
            await message.reply_text(
                f"You have **Premium** access!\nExpires: `{exp}`\nYour User ID: `{message.from_user.id}`"
            )
        else:
            await message.reply_text(
                f"You are on the **Free** plan.\nYour User ID: `{message.from_user.id}`"
            )

    @app.on_message(filters.command("redeem") & filters.private)
    async def on_redeem_cmd(client: Any, message: Any) -> None:
        if not message.from_user:
            return
        if not await check_user_access(
            client, db, message.from_user.id, message.chat.id, settings.admin_id_set
        ):
            return
        parts = (message.text or "").split(maxsplit=1)
        if len(parts) < 2 or not parts[1].strip():
            await message.reply_text("Usage: `/redeem <VIP-CODE>`")
            return
        res = await db.redeem_code(parts[1].strip(), message.from_user.id)
        if not res:
            await message.reply_text("❌ Invalid or already used redeem code.")
            return
        exp = res["expires_at"].strftime("%Y-%m-%d %H:%M UTC")
        await message.reply_text(
            f"🎉 **VIP Activated!**\nCode: `{res['code']}` (`{res['days']} days`)\nExpires: `{exp}`"
        )
        await _send_log(
            client, db, f"Code `{res['code']}` redeemed by `{message.from_user.id}` ({res['days']}d)."
        )

    @app.on_message(filters.command("gencode") & filters.private)
    async def on_gencode_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split()
        days = int(parts[1]) if len(parts) >= 2 and parts[1].isdigit() else 30
        count = int(parts[2]) if len(parts) >= 3 and parts[2].isdigit() else 1
        codes = await db.create_redeem_codes(days=days, count=count)
        lines = "\n".join(f"• `{c['code']}` ({c['days']}d)" for c in codes)
        await message.reply_text(f"🎟️ **Generated Redeem Code(s):**\n\n{lines}")

    @app.on_message(filters.command("ban") & filters.private)
    async def on_ban_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split(maxsplit=2)
        if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
            await message.reply_text("Usage: `/ban <user_id> [reason]`")
            return
        uid = int(parts[1])
        reason = parts[2].strip() if len(parts) >= 3 else ""
        await db.ban_user(uid, reason)
        await message.reply_text(f"🚫 Banned user `{uid}`.")

    @app.on_message(filters.command("unban") & filters.private)
    async def on_unban_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split()
        if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
            await message.reply_text("Usage: `/unban <user_id>`")
            return
        ok = await db.unban_user(int(parts[1]))
        await message.reply_text(f"✅ Unbanned `{parts[1]}`." if ok else "User was not banned.")

    @app.on_message(filters.command("maintenance") & filters.private)
    async def on_maintenance_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split(maxsplit=1)
        if len(parts) < 2 or parts[1].strip().lower() not in ("on", "off"):
            await message.reply_text("Usage: `/maintenance on` or `/maintenance off`")
            return
        enabled = parts[1].strip().lower() == "on"
        await db.update_global_settings({"maintenance_mode": enabled})
        await message.reply_text(f"🛠️ Maintenance Mode: **{'ON' if enabled else 'OFF'}**")

    @app.on_message(filters.command("stats") & filters.private)
    async def on_stats_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        u_stats = await db.get_user_stats()
        f_stats = await db.get_stats()
        prem_count = len(await db.list_premium_users())
        await message.reply_text(
            "📊 **Bot & Portal Stats**\n\n"
            f"👥 **Total Bot Users:** `{u_stats['total']}`\n"
            f"🆕 **New Today (24h):** `{u_stats['new_24h']}`\n"
            f"🟢 **Active Today (24h):** `{u_stats['active_24h']}`\n"
            f"📅 **Active (7 days):** `{u_stats['active_7d']}`\n"
            f"👑 **Premium VIPs:** `{prem_count}`\n"
            f"📁 **Indexed Files:** `{f_stats['total_files']}`"
        )

    @app.on_message(filters.command("broadcast") & filters.private)
    async def on_broadcast_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        reply = getattr(message, "reply_to_message", None)
        parts = (message.text or "").split(maxsplit=1)
        text = parts[1].strip() if len(parts) == 2 else ""
        if not reply and not text:
            await message.reply_text(
                "Usage: Reply to any message/photo/video with `/broadcast` OR send `/broadcast <your message>`."
            )
            return
        status_msg = await message.reply_text("📢 Starting broadcast...")
        res = await run_broadcast(
            client,
            db,
            text=None if reply else text,
            from_chat_id=reply.chat.id if reply else None,
            message_id=reply.id if reply else None,
        )
        await status_msg.edit_text(
            "✅ **Broadcast Complete**\n\n"
            f"👥 Total: `{res['total']}`\n"
            f"📨 Sent: `{res['sent']}`\n"
            f"🚫 Blocked/Removed: `{res['removed']}`\n"
            f"⚠️ Failed: `{res['failed']}`"
        )

    @app.on_message(filters.command("digest") & filters.private)
    async def on_digest_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        ok, count, msg = await send_daily_digest(client, db, settings)
        await message.reply_text(f"Digest: {msg}" if ok else f"Digest skipped: {msg}")

    @app.on_message(filters.command("addpremium") & filters.private)
    async def on_addpremium_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split()
        if len(parts) < 3 or not parts[1].lstrip("-").isdigit() or not parts[2].isdigit():
            await message.reply_text("Usage: `/addpremium <user_id> <days>`")
            return
        uid = int(parts[1])
        days = max(1, int(parts[2]))
        doc = await db.add_premium_user(uid, days)
        exp = doc["expires_at"].strftime("%Y-%m-%d %H:%M UTC")
        await message.reply_text(f"Added Premium for `{uid}` ({days} days). Expires: `{exp}`")
        await _send_log(client, db, f"Premium added: `{uid}` for `{days}` days (expires `{exp}`).")

    @app.on_message(filters.command("removepremium") & filters.private)
    async def on_removepremium_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split()
        if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
            await message.reply_text("Usage: `/removepremium <user_id>`")
            return
        uid = int(parts[1])
        removed = await db.remove_premium_user(uid)
        await message.reply_text(
            f"Removed Premium for `{uid}`." if removed else f"`{uid}` was not a Premium user."
        )

    @app.on_message(filters.command("redeem") & filters.private)
    async def on_redeem_cmd(client: Any, message: Any) -> None:
        if not message.from_user:
            return
        if not await check_user_access(
            client, db, message.from_user.id, message.chat.id, settings.admin_id_set
        ):
            return
        parts = (message.text or "").split(maxsplit=1)
        if len(parts) < 2 or not parts[1].strip():
            await message.reply_text("Usage: `/redeem <VIP-CODE>`")
            return
        res = await db.redeem_code(parts[1].strip(), message.from_user.id)
        if not res:
            await message.reply_text("❌ Invalid or already used redeem code.")
            return
        exp = res["expires_at"].strftime("%Y-%m-%d %H:%M UTC")
        await message.reply_text(
            f"🎉 **VIP Activated!**\nCode: `{res['code']}` (`{res['days']} days`)\nExpires: `{exp}`"
        )
        await _send_log(
            client, db, f"Code `{res['code']}` redeemed by `{message.from_user.id}` ({res['days']}d)."
        )

    @app.on_message(filters.command("gencode") & filters.private)
    async def on_gencode_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split()
        days = int(parts[1]) if len(parts) >= 2 and parts[1].isdigit() else 30
        count = int(parts[2]) if len(parts) >= 3 and parts[2].isdigit() else 1
        codes = await db.create_redeem_codes(days=days, count=count)
        lines = "\n".join(f"• `{c['code']}` ({c['days']}d)" for c in codes)
        await message.reply_text(f"🎟️ **Generated Redeem Code(s):**\n\n{lines}")

    @app.on_message(filters.command("ban") & filters.private)
    async def on_ban_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split(maxsplit=2)
        if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
            await message.reply_text("Usage: `/ban <user_id> [reason]`")
            return
        uid = int(parts[1])
        reason = parts[2].strip() if len(parts) >= 3 else ""
        await db.ban_user(uid, reason)
        await message.reply_text(f"🚫 Banned user `{uid}`.")

    @app.on_message(filters.command("unban") & filters.private)
    async def on_unban_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split()
        if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
            await message.reply_text("Usage: `/unban <user_id>`")
            return
        ok = await db.unban_user(int(parts[1]))
        await message.reply_text(f"✅ Unbanned `{parts[1]}`." if ok else "User was not banned.")

    @app.on_message(filters.command("maintenance") & filters.private)
    async def on_maintenance_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        parts = (message.text or "").split(maxsplit=1)
        if len(parts) < 2 or parts[1].strip().lower() not in ("on", "off"):
            await message.reply_text("Usage: `/maintenance on` or `/maintenance off`")
            return
        enabled = parts[1].strip().lower() == "on"
        await db.update_global_settings({"maintenance_mode": enabled})
        await message.reply_text(f"🛠️ Maintenance Mode: **{'ON' if enabled else 'OFF'}**")

    @app.on_message(filters.command("stats") & filters.private)
    async def on_stats_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        stats = await db.get_stats()
        users_count = await db.count_bot_users()
        size_gb = stats["total_size"] / (1024 ** 3)
        await message.reply_text(
            f"**TeleIndex Stats**\n"
            f"- Indexed Files: `{stats['total_files']}`\n"
            f"- Total Size: `{size_gb:.2f} GB`\n"
            f"- Bot Users: `{users_count}`"
        )

    @app.on_message(filters.command("broadcast") & filters.private)
    async def on_broadcast_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return
        if not message.reply_to_message:
            await message.reply_text("Reply to any message with `/broadcast` to send it to all bot users.")
            return

        user_ids = await db.list_bot_user_ids()
        status_msg = await message.reply_text(f"Broadcasting to {len(user_ids)} users...")
        sent = 0
        failed = 0
        for uid in user_ids:
            try:
                await message.reply_to_message.copy(uid)
                sent += 1
            except Exception as exc:
                if "flood" in type(exc).__name__.lower() and hasattr(exc, "value"):
                    await asyncio.sleep(int(getattr(exc, "value", 2)) + 1)
                    try:
                        await message.reply_to_message.copy(uid)
                        sent += 1
                        continue
                    except Exception:
                        pass
                failed += 1
            await asyncio.sleep(0.05)
        await status_msg.edit_text(f"Broadcast finished! Sent: `{sent}`, Failed: `{failed}`")

    @app.on_message(filters.command("index") & filters.private)
    async def on_index_cmd(client: Any, message: Any) -> None:
        if not message.from_user or message.from_user.id not in settings.admin_id_set:
            await message.reply_text("Unauthorized.")
            return

        target_chat_id = None
        end_msg_id = None

        if message.reply_to_message and message.reply_to_message.forward_from_chat:
            target_chat_id = message.reply_to_message.forward_from_chat.id
            end_msg_id = message.reply_to_message.forward_from_message_id
        else:
            parts = (message.text or "").split(maxsplit=1)
            if len(parts) == 2:
                parsed = parse_telegram_link(parts[1])
                if parsed:
                    chat_ref, end_msg_id = parsed
                    if isinstance(chat_ref, str):
                        chat_obj = await client.get_chat(chat_ref)
                        target_chat_id = chat_obj.id
                    else:
                        target_chat_id = chat_ref

        if not target_chat_id or not end_msg_id:
            await message.reply_text(
                "Reply to a forwarded channel message with `/index`, or send `/index https://t.me/.../<msg_id>`."
            )
            return

        job_id = await backfill_manager.start_job(target_chat_id, end_msg_id)
        await message.reply_text(
            f"Backfill started! Job ID: `{job_id}` (scanning 1..{end_msg_id})."
        )

    @app.on_message(
        (filters.channel | filters.group)
        & (
            filters.document
            | filters.video
            | filters.audio
            | filters.animation
            | filters.text
            | filters.photo
        )
    )
    async def on_channel_media(client: Any, message: Any) -> None:
        sources = await db.list_channels(role="index_source")
        source_map = {ch["chat_id"]: ch for ch in sources}
        if message.chat.id not in source_map:
            return
        meta = extract_file_metadata(message)
        if meta:
            if source_map[message.chat.id].get("is_adult"):
                meta["category"] = "adult"
            gs = await db.get_global_settings()
            tmdb_key = (gs.get("tmdb_api_key") or settings.TMDB_API_KEY or "").strip()
            extra_words = [
                w.strip() for w in (gs.get("clean_words") or "").split(",") if w.strip()
            ]
            if tmdb_key and meta.get("category") != "adult":
                tmdb = await fetch_tmdb_metadata(
                    meta["file_name"], tmdb_key, extra_words=extra_words
                )
                if tmdb:
                    meta.update(tmdb)
            short_id, created = await db.upsert_file(meta)
            logger.info(
                "Auto-indexed file %s (short_id=%s, created=%s) from chat %s",
                meta.get("file_name"),
                short_id,
                created,
                message.chat.id,
            )
            if created and meta.get("category") != "adult":
                clean_title = clean_release_title(meta["file_name"], extra_words=extra_words)
                web_url = (gs.get("web_url") or settings.WEB_URL or "").strip().rstrip("/")
                me = await client.get_me()
                bot_user = (getattr(me, "username", None) or "").lstrip("@")

                # 1. Live Auto-Post to configured Updates Channel (deduplicated per title / 24h)
                if gs.get("autopost_enabled") and gs.get("autopost_chat_id"):
                    ap_key, _ = _series_sub_key(meta["file_name"], extra_words=extra_words)
                    if await db.should_autopost_title(ap_key, cooldown_hours=24):
                        try:
                            sz = int(meta.get("file_size") or 0)
                            sz_str = (
                                f"{sz / 1024**3:.2f} GB"
                                if sz >= 1024**3
                                else f"{max(1, round(sz / 1024**2))} MB"
                                if sz > 0
                                else ""
                            )
                            qual = meta.get("quality") or ""
                            rating = meta.get("tmdb_rating")
                            lines = [f"🎬 **{meta.get('tmdb_title') or clean_title}**"]
                            info_parts = [p for p in (qual, sz_str, f"⭐ {rating}/10" if rating else "") if p]
                            if info_parts:
                                lines.append(" • ".join(info_parts))
                            ap_kb = []
                            if bot_user:
                                ap_kb.append(
                                    [
                                        InlineKeyboardButton(
                                            "📥 Get File via Bot",
                                            url=f"https://t.me/{bot_user}?start=file_{short_id}",
                                        )
                                    ]
                                )
                            if web_url:
                                ap_kb.append(
                                    [
                                        InlineKeyboardButton(
                                            "🌐 View on Portal",
                                            url=f"{web_url}/file/{short_id}",
                                        )
                                    ]
                                )
                            ap_chat = int(gs["autopost_chat_id"])
                            ap_markup = InlineKeyboardMarkup(ap_kb) if ap_kb else None
                            poster = meta.get("poster_url") or meta.get("thumb_file_id")
                            sent_ap = False
                            if poster:
                                try:
                                    await client.send_photo(
                                        ap_chat, poster, caption="\n".join(lines), reply_markup=ap_markup
                                    )
                                    sent_ap = True
                                except Exception as photo_exc:
                                    logger.warning("Live autopost photo failed (%s), falling back to text", photo_exc)
                            if not sent_ap:
                                await client.send_message(
                                    ap_chat, "\n".join(lines), reply_markup=ap_markup
                                )
                            logger.info("Live autopost sent for %s (%s) to %s", short_id, ap_key, ap_chat)
                        except Exception as exc:
                            logger.warning("Live autopost failed for %s: %s", short_id, exc)

                # 2. Notify series subscribers on new episode
                ep_hay = f"{meta.get('file_name') or ''} {meta.get('caption') or ''}"
                ep_m = re.search(
                    r"(?:^|[\s._\-\[\(])S(\d{1,2})[\s._\-]*E(?:P)?[\s._\-\[\(]*(\d{1,3})(?:$|[\s._\-\]\)])",
                    ep_hay,
                    re.I,
                )
                if ep_m:
                    series_key, series_title = _series_sub_key(
                        meta["file_name"], extra_words=extra_words
                    )
                    subs = await db.get_series_subscribers(series_key)
                    if subs:
                        ep_tag = f"S{int(ep_m.group(1)):02d}E{int(ep_m.group(2)):02d}"
                        sub_kb = (
                            InlineKeyboardMarkup(
                                [
                                    [
                                        InlineKeyboardButton(
                                            "📥 Get Episode",
                                            url=f"https://t.me/{bot_user}?start=file_{short_id}",
                                        )
                                    ]
                                ]
                            )
                            if bot_user
                            else None
                        )
                        for uid in subs:
                            try:
                                await client.send_message(
                                    uid,
                                    f"🔔 **New Episode Available!**\n\n🎬 **{series_title}** ({ep_tag})",
                                    reply_markup=sub_kb,
                                )
                            except Exception:
                                pass

    @app.on_callback_query(filters.regex(r"^unsub_(.+)$"))
    async def on_unsubscribe_series(client: Any, callback_query: Any) -> None:
        series_key = callback_query.matches[0].group(1)
        await db.unsubscribe_series(callback_query.from_user.id, series_key)
        await callback_query.answer("Unsubscribed from notifications.", show_alert=True)
