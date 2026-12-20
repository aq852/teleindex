import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
import pytest
from mongomock_motor import AsyncMongoMockClient

from app.backfill import BackfillManager
from app.db import Database


class FakeFloodWait(Exception):
    def __init__(self, value: int):
        self.value = value


class FakeBackfillClient:
    def __init__(self, flood_once: bool = False):
        self.flood_once = flood_once
        self.calls = 0

    async def get_messages(self, chat_id, message_ids):
        self.calls += 1
        if self.flood_once and self.calls == 1:
            raise FakeFloodWait(0)

        results = []
        for mid in message_ids:
            if mid == 2:
                # empty/deleted message
                results.append(SimpleNamespace(id=mid, empty=True))
            elif mid == 3:
                # text-only message
                results.append(
                    SimpleNamespace(
                        id=mid,
                        empty=False,
                        date=datetime.now(timezone.utc),
                        caption=None,
                        chat=SimpleNamespace(id=chat_id, title="Chan", username=None),
                        document=None,
                        video=None,
                        audio=None,
                        animation=None,
                    )
                )
            else:
                results.append(
                    SimpleNamespace(
                        id=mid,
                        empty=False,
                        date=datetime.now(timezone.utc),
                        caption=f"File {mid}",
                        chat=SimpleNamespace(id=chat_id, title="Chan", username=None),
                        document=SimpleNamespace(
                            file_id=f"fid_{mid}",
                            file_unique_id=f"uniq_{mid}",
                            file_name=f"file_{mid}.pdf",
                            file_size=100 * mid,
                            mime_type="application/pdf",
                        ),
                        video=None,
                        audio=None,
                        animation=None,
                    )
                )
        return results


@pytest.mark.asyncio
async def test_backfill_scan_and_floodwait():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_backfill_test"])
    await db.ensure_indexes()

    tg = FakeBackfillClient(flood_once=True)
    mgr = BackfillManager(tg, db, batch_size=2)
    job_id = await mgr.start_job(chat_id=-100777, end_msg_id=4, start_msg_id=1)

    task = mgr.tasks[job_id]
    await task

    job = await db.get_job(job_id)
    assert job["status"] == "completed"
    assert job["indexed_count"] == 2
    assert job["skipped_count"] == 2

    items, total = await db.list_files()
    assert total == 2


@pytest.mark.asyncio
async def test_backfill_cancel():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_backfill_cancel"])
    await db.ensure_indexes()

    class SlowClient(FakeBackfillClient):
        async def get_messages(self, chat_id, message_ids):
            await asyncio.sleep(0.2)
            return await super().get_messages(chat_id, message_ids)

    mgr = BackfillManager(SlowClient(), db, batch_size=2)
    job_id = await mgr.start_job(chat_id=-100777, end_msg_id=10, start_msg_id=1)
    cancelled = await mgr.cancel_job(job_id)
    assert cancelled is True
    await asyncio.sleep(0.05)

    job = await db.get_job(job_id)
    assert job["status"] == "cancelled"
