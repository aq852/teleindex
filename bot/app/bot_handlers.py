import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from hydrogram import filters
from hydrogram.types import InlineKeyboardButton, InlineKeyboardMarkup

from app.config import Settings
from app.db import Database
from app.extractor import extract_file_metadata, parse_telegram_link

logger = logging.getLogger(__name__)

_ACTIVE_STATUSES = {"owner", "creator", "administrator", "member", "restricted"}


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
            if "notparticipant" not in type(exc).__name__.lower():
                logger.warning("Force-join check failed for chat %s: %s", ch["chat_id"], exc)
            missing.append(ch)

    return missing


async def handle_file_delivery(
    client: Any,
    db: Database,
    user_id: int,
    reply_target: int,
    short_id: str,
) -> None:
    """Verify Force Join, copy file to user DM, and schedule auto-delete."""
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

    settings = await db.get_global_settings()
    delete_after = int(settings.get("auto_delete_seconds", 300))

    caption = None
    if delete_after > 0:
        mins = max(1, round(delete_after / 60)) if delete_after >= 60 else delete_after
        unit = "min(s)" if delete_after >= 60 else "sec(s)"
        notice = f"Note: This message will auto-delete in {mins} {unit}."
        base_caption = (file_doc.get("caption") or "").strip()
        if base_caption:
            max_base = 1024 - len(notice) - 2
            if len(base_caption) > max_base:
                base_caption = base_caption[: max(0, max_base - 3)] + "..."
            caption = f"{base_caption}\n\n{notice}"
        else:
            caption = notice

    try:
        sent = await client.copy_message(
            chat_id=user_id,
            from_chat_id=file_doc["chat_id"],
            message_id=file_doc["message_id"],
            caption=caption,
        )
    except Exception as exc:
        logger.warning("Failed to deliver file %s to user %s: %s", short_id, user_id, exc)
        await client.send_message(
            reply_target,
            "Unable to deliver this file right now. It may have been removed from the source channel.",
        )
        return

    await db.increment_clicks(short_id)

    if delete_after > 0 and sent is not None:
        delete_at = datetime.now(timezone.utc) + timedelta(seconds=delete_after)
        await db.add_pending_delete(user_id, sent.id, delete_at)


def register_handlers(
    app: Any, db: Database, settings: Settings, backfill_manager: Any
) -> None:
    """Attach Hydrogram bot handlers for indexing, /start delivery, and /index."""

    @app.on_message(filters.command("start") & filters.private)
    async def on_start(client: Any, message: Any) -> None:
        parts = (message.text or "").split(maxsplit=1)
        if len(parts) == 2 and parts[1].startswith("file_"):
            short_id = parts[1][5:].strip()
            await handle_file_delivery(
                client, db, message.from_user.id, message.chat.id, short_id
            )
            return

        gs = await db.get_global_settings()
        await message.reply_text(
            f"Welcome to **{gs.get('site_title', 'TeleIndex')}**!\n"
            "Browse and search indexed files on the web portal, then tap **Get via Bot** to receive any file here."
        )

    @app.on_callback_query(filters.regex(r"^verify_(.+)$"))
    async def on_verify(client: Any, callback_query: Any) -> None:
        short_id = callback_query.matches[0].group(1)
        await callback_query.answer()
        await handle_file_delivery(
            client,
            db,
            callback_query.from_user.id,
            callback_query.message.chat.id,
            short_id,
        )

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
        source_ids = {ch["chat_id"] for ch in sources}
        if message.chat.id not in source_ids:
            return
        meta = extract_file_metadata(message)
        if meta:
            short_id, created = await db.upsert_file(meta)
            logger.info(
                "Auto-indexed file %s (short_id=%s, created=%s) from chat %s",
                meta.get("file_name"),
                short_id,
                created,
                message.chat.id,
            )
