import asyncio
import logging
from pathlib import Path

import uvicorn
from hydrogram import Client
from motor.motor_asyncio import AsyncIOMotorClient

from app.api import create_api_app, install_log_buffer
from app.auto_delete import auto_delete_loop
from app.backfill import BackfillManager
from app.bot_handlers import register_handlers, sync_bot_commands
from app.config import get_settings
from app.db import Database
from app.digest import daily_digest_loop

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("teleindex")


async def run() -> None:
    install_log_buffer()
    settings = get_settings()
    mongo_clients = [
        AsyncIOMotorClient(uri, tz_aware=True) for uri in settings.all_mongo_uris
    ]
    primary_db = mongo_clients[0][settings.MONGO_DB]
    file_dbs = [mc[settings.MONGO_DB] for mc in mongo_clients]
    db = Database(primary_db, file_dbs=file_dbs, max_db_mb=settings.MONGO_MAX_MB)
    await db.ensure_indexes()
    logger.info("Connected to %d MongoDB shard(s)", len(file_dbs))

    bot_username = ""
    adult_bot_username = ""
    tg_client = None
    adult_tg_client = None
    backfill_manager = None
    delete_task = None
    adult_delete_task = None
    digest_task = None

    if settings.BOT_TOKEN and settings.API_ID and settings.API_HASH:
        tg_client = Client(
            name=settings.SESSION_NAME,
            api_id=settings.API_ID,
            api_hash=settings.API_HASH,
            bot_token=settings.BOT_TOKEN,
            in_memory=True,
        )
        backfill_manager = BackfillManager(
            tg_client, db, tmdb_api_key=settings.TMDB_API_KEY
        )
        register_handlers(tg_client, db, settings, backfill_manager)
        await tg_client.start()
        me = await tg_client.get_me()
        bot_username = me.username or ""
        logger.info("Telegram bot started as @%s", bot_username)
        await sync_bot_commands(tg_client, settings.admin_id_set)
        resumed = await backfill_manager.resume_pending_jobs()
        if resumed:
            logger.info("Auto-resumed %d interrupted backfill job(s)", resumed)

        if settings.ADULT_BOT_TOKEN.strip():
            adult_tg_client = Client(
                name=f"{settings.SESSION_NAME}_adult",
                api_id=settings.API_ID,
                api_hash=settings.API_HASH,
                bot_token=settings.ADULT_BOT_TOKEN.strip(),
                in_memory=True,
            )
            register_handlers(
                adult_tg_client, db, settings, backfill_manager, is_adult_bot=True
            )
            await adult_tg_client.start()
            adult_me = await adult_tg_client.get_me()
            adult_bot_username = adult_me.username or ""
            logger.info("Adult Telegram bot started as @%s", adult_bot_username)
            await sync_bot_commands(adult_tg_client, settings.admin_id_set)
            adult_delete_task = asyncio.create_task(
                auto_delete_loop(adult_tg_client, db, bot_kind="adult")
            )
        delete_task = asyncio.create_task(
            auto_delete_loop(tg_client, db, bot_kind="main")
        )
        digest_task = asyncio.create_task(daily_digest_loop(tg_client, db, settings))
    else:
        logger.warning(
            "BOT_TOKEN/API_ID/API_HASH not set — running FastAPI in API-only mode."
        )

    static_dir = Path(__file__).resolve().parents[2] / "web" / "dist"
    api_app = create_api_app(
        db=db,
        settings=settings,
        backfill_manager=backfill_manager,
        bot_username=bot_username,
        adult_bot_username=adult_bot_username,
        static_dir=static_dir if static_dir.is_dir() else None,
        tg_client=tg_client,
        adult_tg_client=adult_tg_client,
    )

    config = uvicorn.Config(
        api_app,
        host="0.0.0.0",
        port=settings.PORT,
        log_level="info",
    )
    server = uvicorn.Server(config)

    try:
        await server.serve()
    finally:
        if backfill_manager:
            for task in list(backfill_manager.tasks.values()):
                task.cancel()
            if backfill_manager.tasks:
                await asyncio.gather(*backfill_manager.tasks.values(), return_exceptions=True)
        if delete_task:
            delete_task.cancel()
            await asyncio.gather(delete_task, return_exceptions=True)
        if adult_delete_task:
            adult_delete_task.cancel()
            await asyncio.gather(adult_delete_task, return_exceptions=True)
        if digest_task:
            digest_task.cancel()
            await asyncio.gather(digest_task, return_exceptions=True)
        if tg_client:
            await tg_client.stop()
        for mc in mongo_clients:
            mc.close()


if __name__ == "__main__":
    asyncio.run(run())
