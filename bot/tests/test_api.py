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
            json={"chat_id": -100123456, "title": "Vault", "role": "both"},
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
