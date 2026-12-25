from datetime import datetime, timedelta, timezone
import pytest
from mongomock_motor import AsyncMongoMockClient

from app.config import Settings
from app.db import Database


def test_settings_parsing():
    settings = Settings(
        BOT_TOKEN="123:abc",
        API_ID=12345,
        API_HASH="hash123",
        MONGO_URI="mongodb://localhost:27017",
        ADMIN_IDS="111, 222,333",
        ALLOWED_ORIGINS="https://app.vercel.app, http://localhost:5173",
        ADMIN_API_KEY="secret-key",
    )
    assert settings.admin_id_set == {111, 222, 333}
    assert settings.allowed_origins_list == [
        "https://app.vercel.app",
        "http://localhost:5173",
    ]


@pytest.mark.asyncio
async def test_upsert_and_list_files_time_wise():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_test"])
    await db.ensure_indexes()

    now = datetime.now(timezone.utc)
    sid1, created1 = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 10,
            "channel_title": "Vault",
            "channel_username": None,
            "file_id": "f1",
            "file_unique_id": "u1",
            "file_name": "Alpha.mkv",
            "file_size": 1024,
            "mime_type": "video/x-matroska",
            "category": "video",
            "caption": "HD movie",
            "message_date": now - timedelta(hours=2),
        }
    )
    sid2, created2 = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 11,
            "channel_title": "Vault",
            "channel_username": None,
            "file_id": "f2",
            "file_unique_id": "u2",
            "file_name": "Guide.pdf",
            "file_size": 512,
            "mime_type": "application/pdf",
            "category": "document",
            "caption": "Python notes",
            "message_date": now,
        }
    )
    assert created1 is True and created2 is True
    assert sid1 != sid2

    # Upserting same (chat_id, message_id) should not duplicate and should preserve short_id
    sid1_again, created1_again = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 10,
            "channel_title": "Vault",
            "channel_username": None,
            "file_id": "f1-updated",
            "file_unique_id": "u1",
            "file_name": "Alpha.mkv",
            "file_size": 1024,
            "mime_type": "video/x-matroska",
            "category": "video",
            "caption": "HD movie",
            "message_date": now - timedelta(hours=2),
        }
    )
    assert created1_again is False
    assert sid1_again == sid1

    items, total = await db.list_files(
        page=1, limit=10, q=None, category=None, sort="newest"
    )
    assert total == 2
    assert items[0]["short_id"] == sid2

    items_q, total_q = await db.list_files(
        page=1, limit=10, q="guide", category="document", sort="newest"
    )
    assert total_q == 1
    assert items_q[0]["file_name"] == "Guide.pdf"


@pytest.mark.asyncio
async def test_channels_settings_jobs_and_pending_deletes():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_test_2"])
    await db.ensure_indexes()

    await db.upsert_channel(
        {
            "chat_id": -100123,
            "title": "Main Channel",
            "username": "mainchan",
            "invite_link": "https://t.me/mainchan",
            "role": "both",
        }
    )
    chans = await db.list_channels(role="force_join")
    assert len(chans) == 1
    assert chans[0]["chat_id"] == -100123

    gs = await db.get_global_settings()
    assert gs["auto_delete_seconds"] == 300
    updated_gs = await db.update_global_settings(
        {"auto_delete_seconds": 600, "site_title": "MyVault"}
    )
    assert updated_gs["auto_delete_seconds"] == 600
    assert updated_gs["site_title"] == "MyVault"

    now = datetime.now(timezone.utc)
    await db.add_pending_delete(111, 222, now - timedelta(seconds=5))
    await db.add_pending_delete(111, 333, now + timedelta(seconds=60))
    due = await db.pop_due_deletes(now)
    assert len(due) == 1
    assert due[0]["message_id"] == 222
    await db.remove_pending_delete(due[0]["_id"])
    due_after = await db.pop_due_deletes(now)
    assert len(due_after) == 0


def test_channel_and_backfill_validation():
    import pydantic
    from app.models import BackfillIn, ChannelIn

    with pytest.raises(pydantic.ValidationError):
        BackfillIn(chat_id=-1001, start_msg_id=10, end_msg_id=5)

    with pytest.raises(pydantic.ValidationError):
        ChannelIn(chat_id=-1001, title="Priv", role="force_join", invite_link=None, username=None)

    with pytest.raises(pydantic.ValidationError):
        ChannelIn(chat_id=-1001, title="BadURL", role="force_join", invite_link="javascript:alert(1)")


@pytest.mark.asyncio
async def test_multi_db_sharding_and_parallel_search():
    client = AsyncMongoMockClient()
    db1 = client["teleindex_shard1"]
    db2 = client["teleindex_shard2"]
    db = Database(db1, file_dbs=[db1, db2], max_db_mb=450)
    await db.ensure_indexes()

    now = datetime.now(timezone.utc)
    # Put one older file directly in shard1 and one newer file in shard2
    sid1, c1 = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "f1",
            "file_unique_id": "u1",
            "file_name": "Older.2025.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": now - timedelta(hours=5),
        }
    )
    assert c1 is True

    # Simulate shard1 being full -> next insert must land in shard2
    db._shard_usage_cache[0] = (999 * 1024 * 1024, now.timestamp() + 3600)
    sid2, c2 = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 2,
            "file_id": "f2",
            "file_unique_id": "u2",
            "file_name": "Newer.2026.mkv",
            "file_size": 2000,
            "category": "video",
            "message_date": now,
        }
    )
    assert c2 is True
    assert await db2["files"].count_documents({"short_id": sid2}) == 1

    # Parallel search & merge sorts newest first across both shards
    items, total = await db.list_files(page=1, limit=10, sort="newest")
    assert total == 2
    assert [i["short_id"] for i in items] == [sid2, sid1]

    # get_file, increment_clicks, and delete_file work seamlessly across shard2
    await db.increment_clicks(sid2)
    doc2 = await db.get_file(sid2)
    assert doc2 is not None and doc2["clicks"] == 1
    assert await db.delete_file(sid2) is True
    assert await db.get_file(sid2) is None


@pytest.mark.asyncio
async def test_multi_word_smart_search():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_smart_search"])
    await db.ensure_indexes()

    now = datetime.now(timezone.utc)
    sid, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 99,
            "file_id": "f99",
            "file_unique_id": "u99",
            "file_name": "The.Suicide.Squad.2021.1080p.mkv",
            "file_size": 2000,
            "category": "video",
            "caption": "Dual Audio Hindi",
            "message_date": now,
        }
    )

    items, total = await db.list_files(page=1, limit=10, q="suicide 2021 hindi")
    assert total == 1
    assert items[0]["short_id"] == sid


@pytest.mark.asyncio
async def test_duplicate_scanner_and_skip_duplicates():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_dups"])
    await db.ensure_indexes()
    now = datetime.now(timezone.utc)

    # Exact duplicate (same file_unique_id across 2 channels)
    await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "fa1",
            "file_unique_id": "same_uid",
            "file_name": "Movie.2026.1080p.mkv",
            "file_size": 5000,
            "category": "video",
            "message_date": now - timedelta(hours=2),
        }
    )
    await db.upsert_file(
        {
            "chat_id": -1002,
            "message_id": 2,
            "file_id": "fa2",
            "file_unique_id": "same_uid",
            "file_name": "Movie.2026.1080p.mkv",
            "file_size": 5000,
            "category": "video",
            "message_date": now,
        }
    )
    # Name + Size duplicate (different file_unique_id)
    await db.upsert_file(
        {
            "chat_id": -1003,
            "message_id": 3,
            "file_id": "fb1",
            "file_unique_id": "diff_uid_1",
            "file_name": "Other.Movie.720p.mkv",
            "file_size": 7777,
            "category": "video",
            "message_date": now - timedelta(hours=1),
        }
    )
    await db.upsert_file(
        {
            "chat_id": -1004,
            "message_id": 4,
            "file_id": "fb2",
            "file_unique_id": "diff_uid_2",
            "file_name": "Other Movie 720p.mp4",
            "file_size": 7777,
            "category": "video",
            "message_date": now,
        }
    )

    exact = await db.scan_duplicates(mode="exact", keep="newest")
    assert exact["total_groups"] == 1
    assert exact["total_duplicates"] == 1
    assert exact["recoverable_bytes"] == 5000

    name_sz = await db.scan_duplicates(mode="name_size", keep="newest")
    assert name_sz["total_groups"] == 2
    assert name_sz["total_duplicates"] == 2

    # Enable skip_duplicates -> same file_unique_id should NOT create a new record
    await db.update_global_settings({"skip_duplicates": True})
    _, created = await db.upsert_file(
        {
            "chat_id": -1005,
            "message_id": 5,
            "file_id": "fa3",
            "file_unique_id": "same_uid",
            "file_name": "Movie.2026.1080p.mkv",
            "file_size": 5000,
            "category": "video",
            "message_date": now,
        }
    )
    assert created is False
