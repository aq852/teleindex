from datetime import datetime, timezone
import pytest
from httpx import ASGITransport, AsyncClient
from mongomock_motor import AsyncMongoMockClient

from app.api import create_api_app
from app.config import Settings
from app.db import Database


class FakeBackfillManager:
    async def start_job(self, chat_id: int, end_msg_id: int, start_msg_id: int = 1):
        return "job_abc123"

    async def cancel_job(self, job_id: str):
        return job_id == "job_abc123"


@pytest.mark.asyncio
async def test_public_and_admin_api():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_api_test"])
    await db.ensure_indexes()

    settings = Settings(ADMIN_API_KEY="super-secret", ALLOWED_ORIGINS="*")
    sid1, _ = await db.upsert_file(
        {
            "chat_id": -100123456,
            "message_id": 77,
            "channel_title": "Vault",
            "channel_username": None,
            "file_id": "f77",
            "file_unique_id": "u77",
            "file_name": "Design.pdf",
            "file_size": 2048,
            "mime_type": "application/pdf",
            "category": "document",
            "caption": "Spec",
            "message_date": datetime.now(timezone.utc),
        }
    )

    api = create_api_app(
        db=db,
        settings=settings,
        backfill_manager=FakeBackfillManager(),
        bot_username="teleindex_test_bot",
    )

    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        res_health = await ac.get("/api/health")
        assert res_health.status_code == 200
        assert res_health.json()["status"] == "ok"

        res_files = await ac.get("/api/files")
        assert res_files.status_code == 200
        data = res_files.json()
        assert data["total"] == 1
        item = data["items"][0]
        assert item["bot_link"] == f"https://t.me/teleindex_test_bot?start=file_{sid1}"
        assert item["channel_link"] == "https://t.me/c/123456/77"

        # Unauthorized admin request
        res_unauth = await ac.get("/api/admin/channels")
        assert res_unauth.status_code == 401

        headers = {"X-Admin-Key": "super-secret"}
        res_add_ch = await ac.post(
            "/api/admin/channels",
            headers=headers,
            json={
                "chat_id": -100123456,
                "title": "Vault",
                "invite_link": "https://t.me/+abc",
                "role": "both",
            },
        )
        assert res_add_ch.status_code == 200

        res_hide = await ac.patch(
            f"/api/admin/files/{sid1}",
            headers=headers,
            json={"hidden": True},
        )
        assert res_hide.status_code == 200

        # Hidden file is excluded from public feed
        res_files_after = await ac.get("/api/files")
        assert res_files_after.json()["total"] == 0

        res_settings = await ac.patch(
            "/api/admin/settings",
            headers=headers,
            json={"auto_delete_seconds": 600, "site_title": "MyVault"},
        )
        assert res_settings.status_code == 200
        assert res_settings.json()["auto_delete_seconds"] == 600


@pytest.mark.asyncio
async def test_admin_key_fail_closed_and_api_404(tmp_path):
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_api_failclosed"])
    await db.ensure_indexes()

    dist_dir = tmp_path / "dist"
    dist_dir.mkdir()
    (dist_dir / "index.html").write_text("<html>SPA</html>", encoding="utf-8")

    # Default empty / placeholder ADMIN_API_KEY must fail closed
    settings = Settings(ADMIN_API_KEY="", ALLOWED_ORIGINS="*")
    api = create_api_app(
        db=db,
        settings=settings,
        backfill_manager=FakeBackfillManager(),
        bot_username="teleindex_test_bot",
        static_dir=dist_dir,
    )
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        res_admin = await ac.get("/api/admin/channels", headers={"X-Admin-Key": ""})
        assert res_admin.status_code == 503

        res_404 = await ac.get("/api/does-not-exist")
        assert res_404.status_code == 404

        res_spa = await ac.get("/some-route")
        assert res_spa.status_code == 200
        assert "SPA" in res_spa.text


@pytest.mark.asyncio
async def test_trending_and_request_group_config():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_trending_test"])
    await db.ensure_indexes()

    sid, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "f1",
            "file_unique_id": "u1",
            "file_name": "Top.Movie.2026.1080p.mkv",
            "file_size": 5000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )
    await db.increment_clicks(sid)
    await db.upsert_bot_user(999, "Amit", "amit")
    assert await db.count_bot_users() == 1

    settings = Settings(ADMIN_API_KEY="key", ALLOWED_ORIGINS="*")
    api = create_api_app(db=db, settings=settings, backfill_manager=None, bot_username="bot")

    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        cfg = (await ac.get("/api/public-config")).json()
        assert cfg["request_group_url"] == "https://t.me/aksearch"

        trending = (await ac.get("/api/trending")).json()
        assert len(trending) == 1
        assert trending[0]["short_id"] == sid


@pytest.mark.asyncio
async def test_adult_isolation_premium_mode_and_bulk_delete():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_adult_prem_test"])
    await db.ensure_indexes()

    sid_pub, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "f1",
            "file_unique_id": "u1",
            "file_name": "Clean.Movie.2026.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )
    sid_18, _ = await db.upsert_file(
        {
            "chat_id": -1002,
            "message_id": 2,
            "file_id": "f2",
            "file_unique_id": "u2",
            "file_name": "Adult.Clip.mkv",
            "file_size": 2000,
            "category": "adult",
            "message_date": datetime.now(timezone.utc),
        }
    )

    settings = Settings(ADMIN_API_KEY="secret-k", ALLOWED_ORIGINS="*")
    api = create_api_app(db=db, settings=settings, backfill_manager=None, bot_username="mybot")
    headers = {"X-Admin-Key": "secret-k"}

    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        # 18+ excluded from default feed
        res_all = (await ac.get("/api/files")).json()
        assert res_all["total"] == 1
        assert res_all["items"][0]["short_id"] == sid_pub

        # 18+ visible only when category=adult
        res_adult = (await ac.get("/api/files?category=adult")).json()
        assert res_adult["total"] == 1
        assert res_adult["items"][0]["short_id"] == sid_18

        # Premium mode hides channel_link, and tmdb_api_key is never leaked in public-config
        await ac.patch(
            "/api/admin/settings",
            headers=headers,
            json={
                "premium_channel_enabled": True,
                "premium_url": "https://t.me/vip_join",
                "tmdb_api_key": "secret-tmdb-key",
            },
        )
        pub_cfg = (await ac.get("/api/public-config")).json()
        assert pub_cfg["premium_channel_enabled"] is True
        assert pub_cfg["premium_url"] == "https://t.me/vip_join"
        assert pub_cfg["has_tmdb_key"] is True
        assert "tmdb_api_key" not in pub_cfg

        res_prem = (await ac.get("/api/files")).json()
        assert res_prem["items"][0]["channel_link"] == ""

        # Bulk delete by channel
        del_ch = await ac.delete("/api/admin/files?chat_id=-1002", headers=headers)
        assert del_ch.status_code == 200
        assert del_ch.json()["deleted"] == 1

        # Bulk delete all requires confirm=DELETE_ALL
        del_bad = await ac.delete("/api/admin/files", headers=headers)
        assert del_bad.status_code == 400
        del_all = await ac.delete("/api/admin/files?confirm=DELETE_ALL", headers=headers)
        assert del_all.status_code == 200
        assert del_all.json()["deleted"] == 1


@pytest.mark.asyncio
async def test_premium_users_expiry_and_unlock():
    from datetime import timedelta
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_premium_users_test"])
    await db.ensure_indexes()

    sid, _ = await db.upsert_file(
        {
            "chat_id": -100123456,
            "message_id": 55,
            "file_id": "f55",
            "file_unique_id": "u55",
            "file_name": "VIP.Movie.2026.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    settings = Settings(ADMIN_API_KEY="vip-key", ALLOWED_ORIGINS="*")
    api = create_api_app(db=db, settings=settings, backfill_manager=None, bot_username="mybot")
    headers = {"X-Admin-Key": "vip-key"}

    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        await ac.patch(
            "/api/admin/settings",
            headers=headers,
            json={"premium_channel_enabled": True, "premium_url": "https://t.me/vip"},
        )
        # Add active premium user 888
        res_add = await ac.post(
            "/api/admin/premium",
            headers=headers,
            json={"user_id": 888, "days": 30, "note": "VIP"},
        )
        assert res_add.status_code == 200

        # Non-premium sees empty channel_link; premium user_id=888 sees channel_link!
        free_file = (await ac.get(f"/api/files/{sid}")).json()
        assert free_file["channel_link"] == ""
        vip_file = (await ac.get(f"/api/files/{sid}?user_id=888")).json()
        assert vip_file["channel_link"] == "https://t.me/c/123456/55"

        # Expired premium user auto-cleans
        await db.premium_users.update_one(
            {"user_id": 888},
            {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=10)}},
        )
        status_after = (await ac.get("/api/premium-status?user_id=888")).json()
        assert status_after["is_premium"] is False


@pytest.mark.asyncio
async def test_per_channel_homepage_and_channel_link_flags():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_ch_flags"])
    await db.ensure_indexes()

    await db.upsert_channel(
        {
            "chat_id": -100701,
            "title": "SearchOnly",
            "role": "index_source",
            "show_channel_link": False,
            "show_on_homepage": False,
        }
    )
    sid, _ = await db.upsert_file(
        {
            "chat_id": -100701,
            "message_id": 12,
            "file_id": "f12",
            "file_unique_id": "u12",
            "file_name": "HiddenFromHome.mkv",
            "file_size": 500,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    settings = Settings(ADMIN_API_KEY="k", ALLOWED_ORIGINS="*")
    api = create_api_app(db=db, settings=settings, backfill_manager=None, bot_username="b")

    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        home = (await ac.get("/api/files")).json()
        assert home["total"] == 0

        search = (await ac.get("/api/files?q=HiddenFromHome")).json()
        assert search["total"] == 1
        assert search["items"][0]["short_id"] == sid
        assert search["items"][0]["show_channel_link"] is False
        assert search["items"][0]["channel_link"] == ""


@pytest.mark.asyncio
async def test_hide_channel_in_search():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_hide_search"])
    await db.ensure_indexes()

    await db.upsert_channel(
        {
            "chat_id": -100702,
            "title": "HiddenSearchChan",
            "role": "index_source",
            "show_in_search": False,
        }
    )
    await db.upsert_file(
        {
            "chat_id": -100702,
            "message_id": 1,
            "file_id": "f1",
            "file_unique_id": "u1",
            "file_name": "SecretName.mkv",
            "file_size": 500,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    settings = Settings(ADMIN_API_KEY="k", ALLOWED_ORIGINS="*")
    api = create_api_app(db=db, settings=settings, backfill_manager=None, bot_username="b")
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        res_search = (await ac.get("/api/files?q=SecretName")).json()
        assert res_search["total"] == 0
        res_home = (await ac.get("/api/files")).json()
        assert res_home["total"] == 1


@pytest.mark.asyncio
async def test_admin_filter_by_channel_hidden_categories_and_direct_download():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_dl_cat_test"])
    await db.ensure_indexes()

    sid_small, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "fid_small",
            "file_unique_id": "u_small",
            "file_name": "MyApp.apk",
            "file_size": 1024,
            "mime_type": "application/vnd.android.package-archive",
            "category": "app",
            "message_date": datetime.now(timezone.utc),
        }
    )
    await db.upsert_file(
        {
            "chat_id": -1002,
            "message_id": 2,
            "file_id": "fid_big",
            "file_unique_id": "u_big",
            "file_name": "Huge.mkv",
            "file_size": 100 * 1024 * 1024,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    class FakeStreamClient:
        async def stream_media(self, file_id):
            yield b"APKDATA"

    settings = Settings(ADMIN_API_KEY="k", ALLOWED_ORIGINS="*")
    api = create_api_app(
        db=db,
        settings=settings,
        backfill_manager=None,
        bot_username="b",
        tg_client=FakeStreamClient(),
    )
    headers = {"X-Admin-Key": "k"}

    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        # 1. Admin filter by chat_id
        ch1 = (await ac.get("/api/admin/files?chat_id=-1001", headers=headers)).json()
        assert ch1["total"] == 1
        assert ch1["items"][0]["short_id"] == sid_small

        # 2. Hidden categories
        await ac.patch(
            "/api/admin/settings",
            headers=headers,
            json={"hidden_categories": ["app"]},
        )
        pub = (await ac.get("/api/files")).json()
        assert pub["total"] == 1
        assert pub["items"][0]["file_name"] == "Huge.mkv"

        # 3. Direct browser download <= 50 MB
        dl_ok = await ac.get(f"/api/download/{sid_small}")
        assert dl_ok.status_code == 200
        assert dl_ok.content == b"APKDATA"


@pytest.mark.asyncio
async def test_head_requests_for_uptime_monitors():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_head_test"])
    await db.ensure_indexes()
    api = create_api_app(db=db, settings=Settings(ADMIN_API_KEY="k"), backfill_manager=None)
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        assert (await ac.head("/api/health")).status_code == 200
        assert (await ac.head("/api/public-config")).status_code == 200


@pytest.mark.asyncio
async def test_telegram_thumbnail_fallback_and_stream():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_thumb_test"])
    await db.ensure_indexes()

    class FakeTgClient:
        async def stream_media(self, file_id: str):
            yield b"JPEG-" + file_id.encode()

    sid_adult, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 10,
            "file_id": "v1",
            "file_unique_id": "uv1",
            "thumb_file_id": "thumb_123",
            "file_name": "AdultClip.mp4",
            "file_size": 1024,
            "category": "adult",
            "message_date": datetime.now(timezone.utc),
        }
    )
    sid_tmdb, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 11,
            "file_id": "v2",
            "file_unique_id": "uv2",
            "thumb_file_id": "thumb_456",
            "poster_url": "https://image.tmdb.org/t/p/w500/abc.jpg",
            "file_name": "Movie.2026.mkv",
            "file_size": 2048,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    api = create_api_app(
        db=db,
        settings=Settings(ADMIN_API_KEY="k"),
        backfill_manager=None,
        tg_client=FakeTgClient(),
    )
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        res_adult = await ac.get(f"/api/files/{sid_adult}")
        assert res_adult.status_code == 200
        adult_data = res_adult.json()
        assert adult_data["poster_url"] == f"/api/thumb/{sid_adult}"
        assert "thumb_file_id" not in adult_data

        res_tmdb = await ac.get(f"/api/files/{sid_tmdb}")
        assert res_tmdb.status_code == 200
        assert res_tmdb.json()["poster_url"] == "https://image.tmdb.org/t/p/w500/abc.jpg"

        thumb_res = await ac.get(f"/api/thumb/{sid_adult}")
        assert thumb_res.status_code == 200
        assert thumb_res.content == b"JPEG-thumb_123"
        assert "max-age=86400" in thumb_res.headers.get("cache-control", "")


@pytest.mark.asyncio
async def test_daily_digest_endpoint():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_digest_test"])
    await db.ensure_indexes()

    class FakeDigestTg:
        def __init__(self) -> None:
            self.sent: list[tuple[int, str, object]] = []

        async def send_message(self, chat_id: int, text: str, reply_markup: object = None):
            self.sent.append((chat_id, text, reply_markup))

    await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 50,
            "file_id": "fd1",
            "file_unique_id": "ud1",
            "file_name": "Fresh.Movie.2026.1080p.mkv",
            "file_size": 2 * 1024 * 1024 * 1024,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )
    await db.update_global_settings({"digest_chat_id": -100999, "digest_enabled": True})

    tg = FakeDigestTg()
    api = create_api_app(
        db=db,
        settings=Settings(ADMIN_API_KEY="k"),
        backfill_manager=None,
        tg_client=tg,
    )
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        res = await ac.post("/api/admin/digest", headers={"X-Admin-Key": "k"})
        assert res.status_code == 200
        data = res.json()
        assert data["sent"] is True
        assert data["count"] == 1
        assert len(tg.sent) == 1
        assert tg.sent[0][0] == -100999
        assert "Fresh Movie 2026" in tg.sent[0][1]


@pytest.mark.asyncio
async def test_stream_range_and_size_limit():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_stream_test"])
    await db.ensure_indexes()

    class FakeStreamTg:
        async def stream_media(self, file_id: str, offset: int = 0):
            yield b"0123456789"

    sid_ok, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "v_small",
            "file_unique_id": "uv_small",
            "file_name": "Clip.mp4",
            "file_size": 10,
            "mime_type": "video/mp4",
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )
    sid_big, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 2,
            "file_id": "v_big",
            "file_unique_id": "uv_big",
            "file_name": "Movie.mp4",
            "file_size": 25 * 1024 * 1024,
            "mime_type": "video/mp4",
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    api = create_api_app(
        db=db,
        settings=Settings(ADMIN_API_KEY="k", MAX_STREAM_MB=20, MAX_DIRECT_MB=50),
        backfill_manager=None,
        tg_client=FakeStreamTg(),
    )
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        cfg = (await ac.get("/api/public-config")).json()
        assert cfg["max_stream_mb"] == 20
        assert cfg["max_direct_mb"] == 50
        assert cfg["stream_enabled"] is False

        # Disabled by default -> 403
        disabled_res = await ac.get(f"/api/stream/{sid_ok}")
        assert disabled_res.status_code == 403

        # Enable via admin settings -> works
        await ac.patch(
            "/api/admin/settings",
            headers={"X-Admin-Key": "k"},
            json={"stream_enabled": True},
        )

        full = await ac.get(f"/api/stream/{sid_ok}")
        assert full.status_code == 200
        assert full.content == b"0123456789"

        partial = await ac.get(f"/api/stream/{sid_ok}", headers={"Range": "bytes=2-5"})
        assert partial.status_code == 206
        assert partial.content == b"2345"
        assert partial.headers["content-range"] == "bytes 2-5/10"

        too_big = await ac.get(f"/api/stream/{sid_big}")
        assert too_big.status_code == 413


@pytest.mark.asyncio
async def test_adult_index_wise_sort_and_scoped_search():
    import asyncio
    from datetime import timedelta

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_adult_index_sort"])
    await db.ensure_indexes()

    await db.upsert_channel(
        {
            "chat_id": -100666,
            "title": "18+ Vault",
            "role": "index_source",
            "is_adult": True,
            "show_in_search": False,
        }
    )

    # First indexed: newer message_date (today)
    await db.upsert_file(
        {
            "chat_id": -100666,
            "message_id": 1,
            "file_id": "a1",
            "file_unique_id": "ua1",
            "file_name": "Adult.NewPost.mp4",
            "file_size": 1000,
            "category": "adult",
            "message_date": datetime.now(timezone.utc),
        }
    )
    await asyncio.sleep(0.02)
    # Second indexed: 6 months old message_date, but indexed AFTER -> must appear FIRST in 18+
    await db.upsert_file(
        {
            "chat_id": -100666,
            "message_id": 2,
            "file_id": "a2",
            "file_unique_id": "ua2",
            "file_name": "Adult.OldPost.mp4",
            "file_size": 1000,
            "category": "adult",
            "message_date": datetime.now(timezone.utc) - timedelta(days=180),
        }
    )

    api = create_api_app(db=db, settings=Settings(ADMIN_API_KEY="k"), backfill_manager=None)
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        res = (await ac.get("/api/files?category=adult")).json()
        assert [i["file_name"] for i in res["items"]] == [
            "Adult.OldPost.mp4",
            "Adult.NewPost.mp4",
        ]

        # Search inside 18+ works even when channel has show_in_search=False
        search_res = (await ac.get("/api/files?category=adult&q=OldPost")).json()
        assert search_res["total"] == 1
        assert search_res["items"][0]["file_name"] == "Adult.OldPost.mp4"


@pytest.mark.asyncio
async def test_ad_banner_adult_verifier_and_admin_pin():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_ads_verifier_pin"])
    await db.ensure_indexes()

    sid_normal, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "fn1",
            "file_unique_id": "un1",
            "file_name": "TopClicks.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )
    await db.increment_clicks(sid_normal)
    await db.increment_clicks(sid_normal)

    sid_pinned, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 2,
            "file_id": "fp1",
            "file_unique_id": "up1",
            "file_name": "PinnedMovie.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    api = create_api_app(db=db, settings=Settings(ADMIN_API_KEY="k"), backfill_manager=None)
    headers = {"X-Admin-Key": "k"}
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        # 1. Admin Pin appears first in trending
        await ac.patch(f"/api/admin/files/{sid_pinned}", headers=headers, json={"pinned": True})
        trending = (await ac.get("/api/trending")).json()
        assert trending[0]["short_id"] == sid_pinned

        # 2. Ad Banner click tracking
        await ac.patch(
            "/api/admin/settings",
            headers=headers,
            json={"ad_banner_enabled": True, "ad_banner_text": "Join Us"},
        )
        assert (await ac.post("/api/ad-click")).status_code == 200
        adm_cfg = (await ac.get("/api/admin/settings", headers=headers)).json()
        assert adm_cfg["ad_banner_clicks"] == 1

        # 3. 18+ Verifier token (one-time) + Backup PIN
        await ac.patch(
            "/api/admin/settings",
            headers=headers,
            json={"adult_verifier_enabled": True, "adult_unlock_hours": 12, "adult_backup_pin": "6969"},
        )
        start_res = (await ac.post("/api/adult/start-verify", json={"return_url": "https://site.test/"})).json()
        tok = start_res["url"].split("adult_unlock=", 1)[1]
        ok_tok = await ac.post("/api/adult/verify", json={"token": tok})
        assert ok_tok.status_code == 200 and ok_tok.json()["hours"] == 12
        assert (await ac.post("/api/adult/verify", json={"token": tok})).status_code == 400
        assert (await ac.post("/api/adult/verify", json={"pin": "6969"})).status_code == 200
        assert (await ac.post("/api/adult/verify", json={"pin": "0000"})).status_code == 403


@pytest.mark.asyncio
async def test_adult_bot_routing():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_adult_bot_route"])
    await db.ensure_indexes()

    sid_norm, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "fn",
            "file_unique_id": "un",
            "file_name": "Movie.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )
    sid_adult, _ = await db.upsert_file(
        {
            "chat_id": -1002,
            "message_id": 2,
            "file_id": "fa",
            "file_unique_id": "ua",
            "file_name": "Adult.mp4",
            "file_size": 1000,
            "category": "adult",
            "message_date": datetime.now(timezone.utc),
        }
    )

    api = create_api_app(
        db=db,
        settings=Settings(ADMIN_API_KEY="k"),
        backfill_manager=None,
        bot_username="MainBot",
        adult_bot_username="AdultVaultBot",
    )
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://test") as ac:
        norm = (await ac.get(f"/api/files/{sid_norm}")).json()
        adult = (await ac.get(f"/api/files/{sid_adult}")).json()
        assert norm["bot_link"].startswith("https://t.me/MainBot?start=file_")
        assert adult["bot_link"].startswith("https://t.me/AdultVaultBot?start=file_")
