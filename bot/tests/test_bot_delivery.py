from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import pytest
from mongomock_motor import AsyncMongoMockClient

from app.auto_delete import process_due_deletes
from app.bot_handlers import check_force_join, handle_file_delivery
from app.db import Database


class FakeUserNotParticipant(Exception):
    pass


class FakeClient:
    def __init__(self, member_status_by_chat=None, fail_chats=None):
        self.member_status_by_chat = member_status_by_chat or {}
        self.fail_chats = fail_chats or set()
        self.copied = []
        self.sent_messages = []
        self.deleted = []

    async def get_chat_member(self, chat_id, user_id):
        if chat_id in self.fail_chats:
            raise FakeUserNotParticipant("USER_NOT_PARTICIPANT")
        status = self.member_status_by_chat.get(chat_id, "member")
        return SimpleNamespace(status=SimpleNamespace(value=status))

    async def copy_message(self, chat_id, from_chat_id, message_id, caption=None, protect_content=False):
        self.copied.append((chat_id, from_chat_id, message_id, caption, protect_content))
        return SimpleNamespace(id=9001)

    async def send_message(self, chat_id, text, reply_markup=None):
        self.sent_messages.append((chat_id, text, reply_markup))
        return SimpleNamespace(id=9002)

    async def delete_messages(self, chat_id, message_ids):
        self.deleted.append((chat_id, list(message_ids)))


@pytest.mark.asyncio
async def test_force_join_and_delivery_and_auto_delete():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_delivery_test"])
    await db.ensure_indexes()

    await db.upsert_channel(
        {
            "chat_id": -100555,
            "title": "Updates Channel",
            "username": "updates_chan",
            "invite_link": "https://t.me/updates_chan",
            "role": "force_join",
        }
    )
    await db.update_global_settings({"auto_delete_seconds": 120})
    short_id, _ = await db.upsert_file(
        {
            "chat_id": -100111,
            "message_id": 25,
            "channel_title": "Vault",
            "channel_username": None,
            "file_id": "fid_25",
            "file_unique_id": "uniq_25",
            "file_name": "Ubuntu.iso",
            "file_size": 4096,
            "mime_type": "application/x-iso9660-image",
            "category": "archive",
            "caption": "Ubuntu LTS",
            "message_date": datetime.now(timezone.utc),
        }
    )

    # 1. Missing or hidden file
    tg_missing = FakeClient()
    await handle_file_delivery(tg_missing, db, user_id=777, reply_target=777, short_id="nonexistent")
    assert len(tg_missing.copied) == 0
    assert "not found" in tg_missing.sent_messages[0][1].lower()

    # 2. User not joined -> prompts Force Join
    tg_unjoined = FakeClient(fail_chats={-100555})
    missing = await check_force_join(tg_unjoined, db, user_id=777)
    assert len(missing) == 1
    await handle_file_delivery(tg_unjoined, db, user_id=777, reply_target=777, short_id=short_id)
    assert len(tg_unjoined.copied) == 0
    assert "join" in tg_unjoined.sent_messages[0][1].lower()
    assert tg_unjoined.sent_messages[0][2] is not None

    # 3. User joined -> copies file, increments clicks, schedules pending_delete
    tg_ok = FakeClient(member_status_by_chat={-100555: "member"})
    await handle_file_delivery(tg_ok, db, user_id=777, reply_target=777, short_id=short_id)
    assert len(tg_ok.copied) == 1
    assert tg_ok.copied[0][0] == 777
    assert tg_ok.copied[0][1] == -100111
    assert tg_ok.copied[0][2] == 25

    doc = await db.get_file(short_id)
    assert doc["clicks"] == 1

    # 4. Auto-delete tick deletes only due messages
    now = datetime.now(timezone.utc)
    assert await process_due_deletes(tg_ok, db, now=now) == 0
    assert await process_due_deletes(tg_ok, db, now=now + timedelta(seconds=125)) == 1
    assert (777, [9001]) in tg_ok.deleted


@pytest.mark.asyncio
async def test_owner_status_hidden_file_and_long_caption():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_delivery_edge"])
    await db.ensure_indexes()

    await db.upsert_channel(
        {
            "chat_id": -100555,
            "title": "Owner Chan",
            "username": "owner_chan",
            "role": "force_join",
        }
    )
    await db.update_global_settings({"auto_delete_seconds": 60})
    sid, _ = await db.upsert_file(
        {
            "chat_id": -100111,
            "message_id": 30,
            "file_id": "fid_30",
            "file_unique_id": "uniq_30",
            "file_name": "Big.zip",
            "file_size": 100,
            "category": "archive",
            "caption": "A" * 1020,
            "message_date": datetime.now(timezone.utc),
        }
    )

    # Owner status ("owner") must pass Force Join
    tg_owner = FakeClient(member_status_by_chat={-100555: "owner"})
    await handle_file_delivery(tg_owner, db, user_id=1, reply_target=1, short_id=sid)
    assert len(tg_owner.copied) == 1
    assert len(tg_owner.copied[0][3]) <= 1024

    # Hidden file must be rejected
    await db.update_file(sid, {"hidden": True})
    tg_hidden = FakeClient(member_status_by_chat={-100555: "owner"})
    await handle_file_delivery(tg_hidden, db, user_id=2, reply_target=2, short_id=sid)
    assert len(tg_hidden.copied) == 0
    assert "not found" in tg_hidden.sent_messages[0][1].lower()

    # copy_message failure must notify user gracefully
    await db.update_file(sid, {"hidden": False})
    class FailingCopyClient(FakeClient):
        async def copy_message(self, *args, **kwargs):
            raise RuntimeError("MESSAGE_ID_INVALID")
    tg_fail = FailingCopyClient(member_status_by_chat={-100555: "owner"})
    await handle_file_delivery(tg_fail, db, user_id=3, reply_target=3, short_id=sid)
    assert any("unable to deliver" in m[1].lower() for m in tg_fail.sent_messages)


@pytest.mark.asyncio
async def test_premium_user_still_requires_force_join_and_gets_extended_delete():
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_prem_delivery"])
    await db.ensure_indexes()

    await db.upsert_channel(
        {
            "chat_id": -100555,
            "title": "FJ",
            "username": "fj",
            "role": "force_join",
        }
    )
    await db.update_global_settings(
        {"auto_delete_seconds": 300, "premium_auto_delete_seconds": 3600}
    )
    sid, _ = await db.upsert_file(
        {
            "chat_id": -100111,
            "message_id": 40,
            "file_id": "fid_40",
            "file_unique_id": "uniq_40",
            "file_name": "Movie.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )
    await db.add_premium_user(user_id=999, days=7)

    # 1. Force join is still compulsory for premium users
    tg_unjoined = FakeClient(fail_chats={-100555})
    await handle_file_delivery(tg_unjoined, db, user_id=999, reply_target=999, short_id=sid)
    assert len(tg_unjoined.copied) == 0

    # 2. Once joined, premium user gets extended 3600s auto-delete (not 300s)
    tg_joined = FakeClient(member_status_by_chat={-100555: "member"})
    await handle_file_delivery(tg_joined, db, user_id=999, reply_target=999, short_id=sid)
    assert len(tg_joined.copied) == 1
    due_at_10m = await db.pop_due_deletes(datetime.now(timezone.utc) + timedelta(minutes=10))
    assert len(due_at_10m) == 0
    due_at_2h = await db.pop_due_deletes(datetime.now(timezone.utc) + timedelta(hours=2))
    assert len(due_at_2h) == 1


@pytest.mark.asyncio
async def test_request_group_auto_reply():
    from app.bot_handlers import handle_request_group_message
    from app.config import Settings

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_req_group"])
    await db.ensure_indexes()
    await db.update_global_settings(
        {"request_group_url": "https://t.me/aksearch", "web_url": "https://site.example"}
    )
    sid, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "f1",
            "file_unique_id": "u1",
            "file_name": "Mutiny.2026.1080p.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    replies = []
    class FakeGroupMsg:
        def __init__(self, text, username):
            self.text = text
            self.from_user = SimpleNamespace(is_bot=False)
            self.chat = SimpleNamespace(id=-100987, username=username)
        async def reply_text(self, msg, reply_markup=None):
            replies.append((msg, reply_markup))
            return SimpleNamespace(id=5555)

    settings = Settings()
    # Wrong group -> ignored
    assert await handle_request_group_message(db, settings, FakeGroupMsg("Mutiny", "othergroup")) is False
    # Matching group & matching file -> replies with web link and schedules auto-delete
    assert await handle_request_group_message(db, settings, FakeGroupMsg("Mutiny", "aksearch")) is True
    assert len(replies) == 1
    assert replies[0][1].inline_keyboard[0][0].url == f"https://site.example/file/{sid}"
    due = await db.pop_due_deletes(datetime.now(timezone.utc) + timedelta(minutes=10))
    assert any(d["chat_id"] == -100987 and d["message_id"] == 5555 for d in due)


@pytest.mark.asyncio
async def test_protect_content_free_vs_premium_and_bot_search_autoclean():
    from app.bot_handlers import send_bot_search_results
    from app.config import Settings

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_protect_search"])
    await db.ensure_indexes()

    await db.upsert_channel(
        {
            "chat_id": -100888,
            "title": "ProtectedChan",
            "role": "index_source",
            "protect_content": True,
        }
    )
    sid, _ = await db.upsert_file(
        {
            "chat_id": -100888,
            "message_id": 10,
            "file_id": "fid_10",
            "file_unique_id": "uniq_10",
            "file_name": "@The 4x Team Pushpa 2 2024 1080p.mkv",
            "file_size": 1000,
            "category": "video",
            "quality": "1080P",
            "message_date": datetime.now(timezone.utc),
        }
    )
    await db.add_premium_user(user_id=500, days=5)

    # Free user gets protect_content=True
    tg_free = FakeClient()
    await handle_file_delivery(tg_free, db, user_id=100, reply_target=100, short_id=sid)
    assert tg_free.copied[0][4] is True

    # Premium user gets protect_content=False (forwarding allowed!)
    tg_prem = FakeClient()
    await handle_file_delivery(tg_prem, db, user_id=500, reply_target=500, short_id=sid)
    assert tg_prem.copied[0][4] is False

    # Bot search cleans title and schedules auto-delete
    tg_search = FakeClient()
    await send_bot_search_results(tg_search, db, Settings(), chat_id=100, query="Pushpa")
    assert len(tg_search.sent_messages) == 1
    btn_label = tg_search.sent_messages[0][2].inline_keyboard[0][0].text
    assert "@The" not in btn_label
    assert "Pushpa 2" in btn_label
    due = await db.pop_due_deletes(datetime.now(timezone.utc) + timedelta(minutes=10))
    assert any(d["message_id"] == 9002 for d in due)


@pytest.mark.asyncio
async def test_rate_limit_waiting_system():
    from app.bot_handlers import _LAST_ACTION_AT

    _LAST_ACTION_AT.clear()
    client = AsyncMongoMockClient()
    db = Database(client["teleindex_rate_limit"])
    await db.ensure_indexes()
    await db.update_global_settings({"rate_limit_seconds": 30})
    sid, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 1,
            "file_id": "f1",
            "file_unique_id": "u1",
            "file_name": "Movie.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    tg = FakeClient()
    # First request succeeds
    await handle_file_delivery(tg, db, user_id=7777, reply_target=7777, short_id=sid)
    assert len(tg.copied) == 1

    # Immediate second request is rate-limited
    await handle_file_delivery(tg, db, user_id=7777, reply_target=7777, short_id=sid)
    assert len(tg.copied) == 1
    assert "wait" in tg.sent_messages[-1][1].lower()


@pytest.mark.asyncio
async def test_start_enforces_fsub_and_shows_portal_and_request_buttons():
    from app.bot_handlers import send_welcome_with_fsub
    from app.config import Settings

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_start_fsub"])
    await db.ensure_indexes()
    await db.upsert_channel(
        {
            "chat_id": -100555,
            "title": "AkMovieVerse",
            "username": "AkMovieVerse",
            "role": "force_join",
        }
    )

    # Unjoined -> Force Join prompt on /start
    tg_unjoined = FakeClient(fail_chats={-100555})
    await send_welcome_with_fsub(tg_unjoined, db, Settings(), user_id=42, reply_target=42)
    assert "join" in tg_unjoined.sent_messages[0][1].lower()
    assert tg_unjoined.sent_messages[0][2].inline_keyboard[-1][0].callback_data == "verify_start"

    # Joined -> Welcome message with Web Portal button above Request button
    tg_ok = FakeClient(member_status_by_chat={-100555: "member"})
    await send_welcome_with_fsub(tg_ok, db, Settings(), user_id=42, reply_target=42)
    kb = tg_ok.sent_messages[0][2].inline_keyboard
    assert "portal" in kb[0][0].text.lower()
    assert "request" in kb[1][0].text.lower()


@pytest.mark.asyncio
async def test_season_delivery_in_order():
    from app.bot_handlers import handle_season_delivery

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_season_delivery"])
    await db.ensure_indexes()

    sid_e2, _ = await db.upsert_file(
        {
            "chat_id": -100777,
            "message_id": 202,
            "file_id": "f_e2",
            "file_unique_id": "u_e2",
            "file_name": "The.Court.S01E02.720p.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )
    await db.upsert_file(
        {
            "chat_id": -100777,
            "message_id": 201,
            "file_id": "f_e1",
            "file_unique_id": "u_e1",
            "file_name": "The.Court.S01E01.720p.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    tg = FakeClient()
    await handle_season_delivery(tg, db, user_id=99, reply_target=99, short_id=sid_e2, season_num=1)
    assert [c[2] for c in tg.copied] == [201, 202]


@pytest.mark.asyncio
async def test_dead_file_autohide_and_season_pagination_and_shortener(monkeypatch):
    from app import bot_handlers
    from app.bot_handlers import handle_file_delivery, handle_season_delivery

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_polish_test"])
    await db.ensure_indexes()

    # 1. Dead file auto-hide on MESSAGE_ID_INVALID
    dead_sid, _ = await db.upsert_file(
        {
            "chat_id": -100777,
            "message_id": 999,
            "file_id": "dead_f",
            "file_unique_id": "dead_u",
            "file_name": "Deleted.Movie.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    class DeadFakeClient(FakeClient):
        async def copy_message(self, **kwargs):
            raise RuntimeError("400 MESSAGE_ID_INVALID")

    dead_tg = DeadFakeClient()
    await handle_file_delivery(dead_tg, db, user_id=55, reply_target=55, short_id=dead_sid)
    assert await db.get_file(dead_sid, include_hidden=False) is None

    # 2. Season > 15 episodes pagination + shortener token flow
    first_sid = ""
    for ep in range(1, 18):
        sid, _ = await db.upsert_file(
            {
                "chat_id": -100888,
                "message_id": 100 + ep,
                "file_id": f"f_{ep}",
                "file_unique_id": f"u_{ep}",
                "file_name": f"Show.Name.S01E{ep:02d}.720p.mkv",
                "file_size": 1000,
                "category": "video",
                "message_date": datetime.now(timezone.utc),
            }
        )
        if ep == 1:
            first_sid = sid

    await db.update_global_settings(
        {
            "shortener_enabled": True,
            "shortener_url": "https://short.test/api",
            "shortener_api_key": "apikey",
        }
    )

    async def fake_shorten(api_url, api_key, target_url):
        return f"https://short.test/go?t={target_url}"

    monkeypatch.setattr(bot_handlers, "_shorten_url", fake_shorten)

    class BotFakeClient(FakeClient):
        async def get_me(self):
            return SimpleNamespace(username="teleindex_test_bot")

    tg_short = BotFakeClient()
    await handle_season_delivery(tg_short, db, user_id=77, reply_target=77, short_id=first_sid, season_num=1)
    assert len(tg_short.copied) == 0
    unlock_url = tg_short.sent_messages[0][2].inline_keyboard[0][0].url
    assert "sverify_" in unlock_url
    token = unlock_url.split("sverify_", 1)[1]

    tok_doc = await db.consume_season_token(token, user_id=77)
    assert tok_doc is not None
    assert await db.consume_season_token(token, user_id=77) is None  # one-time use

    tg_batch = BotFakeClient()
    await handle_season_delivery(
        tg_batch,
        db,
        user_id=77,
        reply_target=77,
        short_id=tok_doc["short_id"],
        season_num=tok_doc["season_num"],
        offset=0,
        skip_shortener=True,
    )
    assert len(tg_batch.copied) == 15
    assert "season_more_" in tg_batch.sent_messages[-1][2].inline_keyboard[0][0].callback_data


@pytest.mark.asyncio
async def test_user_stats_and_broadcast_cleanup():
    from app.bot_handlers import run_broadcast

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_broadcast_test"])
    await db.ensure_indexes()

    await db.upsert_bot_user(101, "Alice", "alice")
    await db.upsert_bot_user(102, "Bob", "bob")
    stats = await db.get_user_stats()
    assert stats["total"] == 2
    assert stats["new_24h"] == 2
    assert stats["active_24h"] == 2

    class BroadcastFakeClient(FakeClient):
        async def send_message(self, chat_id, text, **kwargs):
            if chat_id == 102:
                raise RuntimeError("403 USER_IS_BLOCKED")
            return await super().send_message(chat_id, text, **kwargs)

    tg = BroadcastFakeClient()
    res = await run_broadcast(tg, db, text="Hello everyone!")
    assert res == {"total": 2, "sent": 1, "failed": 0, "removed": 1}
    assert await db.count_bot_users() == 1


@pytest.mark.asyncio
async def test_redeem_codes_ban_and_maintenance():
    from app.bot_handlers import handle_file_delivery

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_redeem_ban_maint"])
    await db.ensure_indexes()

    # 1. Redeem code one-time use + VIP activation
    codes = await db.create_redeem_codes(days=15, count=1, note="Promo")
    code = codes[0]["code"]
    assert code.startswith("VIP-")
    red = await db.redeem_code(code, user_id=201)
    assert red is not None and red["days"] == 15
    assert await db.is_premium_user(201) is True
    assert await db.redeem_code(code, user_id=202) is None  # already used

    # 2. Ban & Maintenance checks
    sid, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 10,
            "file_id": "f10",
            "file_unique_id": "u10",
            "file_name": "Test.mkv",
            "file_size": 1000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )

    await db.ban_user(301, "Spam")
    tg_ban = FakeClient()
    await handle_file_delivery(tg_ban, db, user_id=301, reply_target=301, short_id=sid)
    assert len(tg_ban.copied) == 0
    assert "banned" in tg_ban.sent_messages[0][1].lower()

    await db.unban_user(301)
    await db.update_global_settings({"maintenance_mode": True, "maintenance_message": "Upgrading!"})

    tg_maint = FakeClient()
    await handle_file_delivery(tg_maint, db, user_id=301, reply_target=301, short_id=sid, admin_ids={999})
    assert len(tg_maint.copied) == 0
    assert "Upgrading!" in tg_maint.sent_messages[0][1]

    tg_admin = FakeClient()
    await handle_file_delivery(tg_admin, db, user_id=999, reply_target=999, short_id=sid, admin_ids={999})
    assert len(tg_admin.copied) == 1


@pytest.mark.asyncio
async def test_sync_bot_commands_sets_user_and_admin_menus():
    from app.bot_handlers import sync_bot_commands

    calls: list[tuple[list[str], object]] = []

    class CmdClient:
        async def set_bot_commands(self, commands, scope=None):
            calls.append(([c.command for c in commands], scope))

    await sync_bot_commands(CmdClient(), admin_ids={111})
    assert len(calls) == 2
    assert calls[0][0] == ["start", "search", "redeem", "myplan"]
    assert calls[0][1] is None
    assert "broadcast" in calls[1][0] and "gencode" in calls[1][0]
    assert calls[1][1] is not None


@pytest.mark.asyncio
async def test_adult_bot_verification_gate_and_unlock():
    from app.bot_handlers import check_adult_bot_verification

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_adult_bot_verify"])
    await db.ensure_indexes()

    class BotFakeClient(FakeClient):
        async def get_me(self):
            return SimpleNamespace(username="AdultVaultBot")

    tg = BotFakeClient()
    # Unverified free user -> blocked & sent verification prompt
    ok = await check_adult_bot_verification(tg, db, user_id=501, reply_target=501)
    assert ok is False
    verify_url = tg.sent_messages[0][2].inline_keyboard[0][0].url
    assert "averify_" in verify_url

    token = verify_url.split("averify_", 1)[1]
    tok = await db.consume_season_token(token, user_id=501)
    assert tok is not None
    await db.set_adult_bot_verified(501, hours=12)

    # Now verified -> allowed
    assert await check_adult_bot_verification(tg, db, user_id=501, reply_target=501) is True

    # VIP user -> allowed without verification
    await db.add_premium_user(502, days=30)
    assert await check_adult_bot_verification(tg, db, user_id=502, reply_target=502) is True


@pytest.mark.asyncio
async def test_main_bot_round_robin_verification_and_isolation(monkeypatch):
    from app import bot_handlers

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_main_bot_verify"])
    await db.ensure_indexes()
    await db.update_global_settings(
        {
            "main_bot_verifier_enabled": True,
            "main_unlock_hours": 24,
            "main_shorteners": [
                {"url": "https://short1.test/api", "api_key": "k1"},
                {"url": "https://short2.test/api", "api_key": "k2"},
            ],
        }
    )

    calls: list[str] = []

    async def fake_shorten(api_url: str, api_key: str, target_url: str) -> str | None:
        calls.append(api_url)
        if "short1" in api_url and len(calls) == 3:
            # Simulate short1 failure on 3rd attempt -> should fallback to short2
            return None
        return f"{api_url}/go?u={target_url.split('mverify_')[-1]}"

    monkeypatch.setattr(bot_handlers, "_shorten_url", fake_shorten)

    class MainFakeClient(FakeClient):
        async def get_me(self):
            return SimpleNamespace(username="MoviesIndexBot")

    tg = MainFakeClient()

    # 1st request -> uses short1
    assert await bot_handlers.check_bot_verification(tg, db, 601, 601, is_adult_bot=False) is False
    url1 = tg.sent_messages[0][2].inline_keyboard[0][0].url
    assert url1.startswith("https://short1.test/api/go?u=")

    # 2nd request -> rotates to short2
    assert await bot_handlers.check_bot_verification(tg, db, 602, 602, is_adult_bot=False) is False
    url2 = tg.sent_messages[1][2].inline_keyboard[0][0].url
    assert url2.startswith("https://short2.test/api/go?u=")

    # 3rd request -> short1 fails, falls back to short2
    assert await bot_handlers.check_bot_verification(tg, db, 603, 603, is_adult_bot=False) is False
    url3 = tg.sent_messages[2][2].inline_keyboard[0][0].url
    assert url3.startswith("https://short2.test/api/go?u=")

    # Unlock user 601 on main bot -> isolated from 18+ bot
    token1 = url1.split("?u=", 1)[1]
    assert await db.consume_season_token(token1, user_id=601) is not None
    await db.set_main_bot_verified(601, hours=24)
    assert await bot_handlers.check_bot_verification(tg, db, 601, 601, is_adult_bot=False) is True
    assert await db.is_adult_bot_verified(601) is False

    # VIP user bypasses main bot verification
    await db.add_premium_user(604, days=30)
    assert await bot_handlers.check_bot_verification(tg, db, 604, 604, is_adult_bot=False) is True


@pytest.mark.asyncio
async def test_series_notify_subscribe_and_new_episode_alert():
    from app.bot_handlers import _series_sub_key

    client = AsyncMongoMockClient()
    db = Database(client["teleindex_series_sub"])
    await db.ensure_indexes()

    sid, _ = await db.upsert_file(
        {
            "chat_id": -1001,
            "message_id": 10,
            "file_id": "f10",
            "file_unique_id": "u10",
            "file_name": "Kaal.Chakra.Paap.Ka.Bandhan.S01E01.720p.mkv",
            "file_size": 500000,
            "category": "video",
            "message_date": datetime.now(timezone.utc),
        }
    )
    fdoc = await db.get_file(sid, include_hidden=False)
    assert fdoc is not None
    key, title = _series_sub_key(fdoc["file_name"])
    await db.subscribe_series(777, key, title)

    key2, _ = _series_sub_key("Kaal_Chakra_Paap_Ka_Bandhan_S01E02_1080p.mkv")
    assert key == key2
    subs = await db.get_series_subscribers(key2)
    assert 777 in subs
