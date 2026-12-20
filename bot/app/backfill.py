import asyncio
import logging
import secrets
from typing import Any

from app.db import Database
from app.extractor import extract_file_metadata
from app.tmdb import fetch_tmdb_metadata

logger = logging.getLogger(__name__)


class BackfillManager:
    """Manages historical channel indexing jobs using batched get_messages."""

    def __init__(
        self,
        client: Any,
        db: Database,
        batch_size: int = 200,
        tmdb_api_key: str = "",
    ) -> None:
        self.client = client
        self.db = db
        self.batch_size = batch_size
        self.tmdb_api_key = tmdb_api_key
        self.tasks: dict[str, asyncio.Task[None]] = {}

    async def start_job(
        self, chat_id: int, end_msg_id: int, start_msg_id: int = 1
    ) -> str:
        job_id = secrets.token_hex(6)
        await self.db.create_job(
            {
                "job_id": job_id,
                "chat_id": chat_id,
                "start_msg_id": start_msg_id,
                "end_msg_id": end_msg_id,
            }
        )
        task = asyncio.create_task(
            self._run_job(job_id, chat_id, start_msg_id, end_msg_id)
        )
        self.tasks[job_id] = task
        return job_id

    async def cancel_job(self, job_id: str) -> bool:
        task = self.tasks.get(job_id)
        if task and not task.done():
            task.cancel()
            await self.db.update_job(job_id, {"status": "cancelled"})
            return True
        return False

    async def _fetch_batch_with_retry(
        self, chat_id: int, ids: list[int]
    ) -> list[Any]:
        retries = 0
        while True:
            try:
                res = await self.client.get_messages(chat_id, ids, replies=0)
                return res if isinstance(res, list) else [res]
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                if "flood" in type(exc).__name__.lower() and hasattr(exc, "value"):
                    retries += 1
                    if retries > 5:
                        raise
                    raw_val = getattr(exc, "value", 5)
                    wait_sec = int(raw_val) if str(raw_val).isdigit() else 5
                    await asyncio.sleep(max(wait_sec, 1) + 1)
                    continue
                raise

    async def _run_job(
        self, job_id: str, chat_id: int, start_msg_id: int, end_msg_id: int
    ) -> None:
        indexed_count = 0
        skipped_count = 0
        try:
            channels = await self.db.list_channels()
            is_adult_chan = any(
                ch["chat_id"] == chat_id and ch.get("is_adult") for ch in channels
            )
            gs = await self.db.get_global_settings()
            tmdb_key = (gs.get("tmdb_api_key") or self.tmdb_api_key or "").strip()
            extra_words = [
                w.strip() for w in (gs.get("clean_words") or "").split(",") if w.strip()
            ]

            for cursor in range(start_msg_id, end_msg_id + 1, self.batch_size):
                batch_end = min(cursor + self.batch_size - 1, end_msg_id)
                ids = list(range(cursor, batch_end + 1))
                messages = await self._fetch_batch_with_retry(chat_id, ids)

                for msg in messages:
                    meta = extract_file_metadata(msg)
                    if meta:
                        if is_adult_chan:
                            meta["category"] = "adult"
                        if tmdb_key and meta.get("category") != "adult":
                            tmdb = await fetch_tmdb_metadata(
                                meta["file_name"], tmdb_key, extra_words=extra_words
                            )
                            if tmdb:
                                meta.update(tmdb)
                        await self.db.upsert_file(meta)
                        indexed_count += 1
                    else:
                        skipped_count += 1

                await self.db.update_job(
                    job_id,
                    {
                        "current_msg_id": batch_end,
                        "indexed_count": indexed_count,
                        "skipped_count": skipped_count,
                    },
                )
                await asyncio.sleep(0.05)

            await self.db.update_job(job_id, {"status": "completed"})
        except asyncio.CancelledError:
            await self.db.update_job(job_id, {"status": "cancelled"})
        except Exception as exc:
            logger.exception("Backfill job %s failed", job_id)
            await self.db.update_job(
                job_id, {"status": "failed", "error": str(exc)}
            )
        finally:
            self.tasks.pop(job_id, None)
