import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

from app.db import Database

logger = logging.getLogger(__name__)


async def process_due_deletes(
    client: Any,
    db: Database,
    now: datetime | None = None,
    bot_kind: str | None = None,
) -> int:
    """Delete all due messages from Telegram and clear their DB records."""
    current = now or datetime.now(timezone.utc)
    due = await db.pop_due_deletes(current, bot_kind=bot_kind)
    deleted_count = 0

    for item in due:
        try:
            await client.delete_messages(item["chat_id"], [item["message_id"]])
            deleted_count += 1
        except Exception as exc:
            logger.debug("Auto-delete skipped for %s: %s", item, exc)
        finally:
            await db.remove_pending_delete(item["_id"])

    return deleted_count


async def auto_delete_loop(
    client: Any,
    db: Database,
    interval_seconds: int = 15,
    bot_kind: str | None = None,
) -> None:
    """Persistent background loop that deletes expired bot deliveries."""
    while True:
        try:
            await process_due_deletes(client, db, bot_kind=bot_kind)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Auto-delete loop error: %s", exc)
        await asyncio.sleep(interval_seconds)
