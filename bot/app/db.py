import asyncio
import difflib
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from pymongo import ASCENDING, DESCENDING, ReturnDocument
from pymongo.errors import DuplicateKeyError


_DEFAULT_WELCOME = (
    "🎬 **Welcome to {site_title}!**\n\n"
    "✨ **What you can do here:**\n"
    "• 🔍 Just type any movie, series, or file name to search instantly\n"
    "• 🌐 Browse posters, ratings & all qualities on our Web Portal\n"
    "• ⚡ Fast delivery straight to your DM\n\n"
    "👇 **Tap below to explore or send a name to search!**"
)


class Database:
    """Async MongoDB repository for TeleIndex."""

    def __init__(
        self,
        db: Any,
        file_dbs: list[Any] | None = None,
        max_db_mb: int = 450,
    ) -> None:
        self.db = db
        self.file_dbs = file_dbs if file_dbs else [db]
        self.file_collections = [fdb["files"] for fdb in self.file_dbs]
        self.files = self.file_collections[0]
        self.max_db_bytes = max(1, max_db_mb) * 1024 * 1024
        self._shard_usage_cache: dict[int, tuple[int, float]] = {}
        self.channels = db["channels"]
        self.settings = db["settings"]
        self.index_jobs = db["index_jobs"]
        self.pending_deletes = db["pending_deletes"]
        self.bot_users = db["bot_users"]
        self.premium_users = db["premium_users"]
        self.season_tokens = db["season_tokens"]
        self.redeem_codes = db["redeem_codes"]
        self.banned_users = db["banned_users"]
        self.adult_tokens = db["adult_tokens"]
        self.adult_bot_verifications = db["adult_bot_verifications"]
        self.main_bot_verifications = db["main_bot_verifications"]
        self.pending_requests = db["pending_requests"]
        self.series_subscriptions = db["series_subscriptions"]
        self.autopost_log = db["autopost_log"]

    async def ensure_indexes(self) -> None:
        for col in self.file_collections:
            await col.create_index("short_id", unique=True)
            await col.create_index(
                [("chat_id", ASCENDING), ("message_id", ASCENDING)], unique=True
            )
            await col.create_index([("message_date", DESCENDING)])
            await col.create_index([("indexed_at", DESCENDING)])
            await col.create_index("category")
        await self.channels.create_index("chat_id", unique=True)
        await self.index_jobs.create_index("job_id", unique=True)
        await self.pending_deletes.create_index("delete_at")
        await self.bot_users.create_index("user_id", unique=True)
        await self.premium_users.create_index("user_id", unique=True)
        await self.premium_users.create_index("expires_at")
        await self.redeem_codes.create_index("code", unique=True)
        await self.banned_users.create_index("user_id", unique=True)
        await self.adult_bot_verifications.create_index("user_id", unique=True)
        await self.main_bot_verifications.create_index("user_id", unique=True)
        await self.adult_tokens.create_index("token", unique=True)
        await self.pending_requests.create_index("query_lower", unique=True)
        await self.pending_requests.create_index([("done", ASCENDING), ("count", DESCENDING)])
        await self.series_subscriptions.create_index(
            [("group_key", ASCENDING), ("user_id", ASCENDING)], unique=True
        )
        await self.autopost_log.create_index("title_key", unique=True)

    async def _get_shard_used_bytes(self, idx: int) -> int:
        now_ts = time.monotonic()
        cached = self._shard_usage_cache.get(idx)
        if cached and cached[1] > now_ts:
            return cached[0]
        try:
            stats = await self.file_dbs[idx].command("dbStats")
            used = int(stats.get("dataSize", 0) or 0) + int(stats.get("indexSize", 0) or 0)
        except Exception:
            used = 0
        self._shard_usage_cache[idx] = (used, now_ts + 60.0)
        return used

    async def _pick_write_collection(self) -> Any:
        if len(self.file_collections) == 1:
            return self.file_collections[0]
        for idx, col in enumerate(self.file_collections):
            used = await self._get_shard_used_bytes(idx)
            if used < self.max_db_bytes:
                return col
        return self.file_collections[-1]

    async def get_db_storage_stats(self) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        for idx, fdb in enumerate(self.file_dbs):
            try:
                stats = await fdb.command("dbStats")
                used = int(stats.get("dataSize", 0) or 0) + int(
                    stats.get("indexSize", 0) or 0
                )
                objects = int(stats.get("objects", 0) or 0)
            except Exception:
                used = 0
                objects = await self.file_collections[idx].count_documents({})
            results.append(
                {
                    "index": idx + 1,
                    "name": f"DB {idx + 1}",
                    "objects": objects,
                    "used_bytes": used,
                    "max_bytes": 512 * 1024 * 1024,
                }
            )
        return results

    async def upsert_file(self, doc: dict[str, Any]) -> tuple[str, bool]:
        now = datetime.now(timezone.utc)
        found_results = await asyncio.gather(
            *[
                col.find_one(
                    {"chat_id": doc["chat_id"], "message_id": doc["message_id"]},
                    {"short_id": 1},
                )
                for col in self.file_collections
            ]
        )
        for col, existing in zip(self.file_collections, found_results):
            if existing:
                short_id = existing["short_id"]
                await col.update_one(
                    {"_id": existing["_id"]},
                    {
                        "$set": {
                            "channel_title": doc.get("channel_title"),
                            "channel_username": doc.get("channel_username"),
                            "file_id": doc["file_id"],
                            "file_unique_id": doc.get("file_unique_id"),
                            "thumb_file_id": doc.get("thumb_file_id"),
                            "file_name": doc["file_name"],
                            "file_size": doc.get("file_size", 0),
                            "mime_type": doc.get("mime_type"),
                            "category": doc.get("category", "other"),
                            "caption": doc.get("caption"),
                            "direct_links": doc.get("direct_links", []),
                            "quality": doc.get("quality"),
                            "audio_tags": doc.get("audio_tags", []),
                            "poster_url": doc.get("poster_url"),
                            "backdrop_url": doc.get("backdrop_url"),
                            "tmdb_title": doc.get("tmdb_title"),
                            "tmdb_rating": doc.get("tmdb_rating"),
                            "tmdb_overview": doc.get("tmdb_overview"),
                            "message_date": doc.get("message_date", now),
                        }
                    },
                )
                return short_id, False

        fuid = (doc.get("file_unique_id") or "").strip()
        if fuid:
            gs = await self.get_global_settings()
            if gs.get("skip_duplicates"):
                dup_hits = await asyncio.gather(
                    *[
                        col.find_one({"file_unique_id": fuid}, {"short_id": 1})
                        for col in self.file_collections
                    ]
                )
                for hit in dup_hits:
                    if hit and hit.get("short_id"):
                        return hit["short_id"], False

        target_col = await self._pick_write_collection()
        short_id = secrets.token_urlsafe(6).replace("-", "x").replace("_", "y")
        payload = {
            "short_id": short_id,
            "chat_id": doc["chat_id"],
            "message_id": doc["message_id"],
            "channel_title": doc.get("channel_title"),
            "channel_username": doc.get("channel_username"),
            "file_id": doc["file_id"],
            "file_unique_id": doc.get("file_unique_id"),
            "thumb_file_id": doc.get("thumb_file_id"),
            "file_name": doc["file_name"],
            "file_size": doc.get("file_size", 0),
            "mime_type": doc.get("mime_type"),
            "category": doc.get("category", "other"),
            "caption": doc.get("caption"),
            "direct_links": doc.get("direct_links", []),
            "quality": doc.get("quality"),
            "audio_tags": doc.get("audio_tags", []),
            "poster_url": doc.get("poster_url"),
            "backdrop_url": doc.get("backdrop_url"),
            "tmdb_title": doc.get("tmdb_title"),
            "tmdb_rating": doc.get("tmdb_rating"),
            "tmdb_overview": doc.get("tmdb_overview"),
            "message_date": doc.get("message_date", now),
            "indexed_at": now,
            "hidden": False,
            "clicks": 0,
        }
        try:
            await target_col.insert_one(payload)
            return short_id, True
        except DuplicateKeyError:
            existing = await target_col.find_one(
                {"chat_id": doc["chat_id"], "message_id": doc["message_id"]},
                {"short_id": 1},
            )
            return (existing["short_id"] if existing else short_id), False

    async def get_file(
        self, short_id: str, include_hidden: bool = False
    ) -> dict[str, Any] | None:
        query: dict[str, Any] = {"short_id": short_id}
        if not include_hidden:
            query["hidden"] = {"$ne": True}
        docs = await asyncio.gather(
            *[col.find_one(query, {"_id": 0}) for col in self.file_collections]
        )
        for doc in docs:
            if doc is not None:
                return doc
        return None

    async def list_files(
        self,
        page: int = 1,
        limit: int = 24,
        q: str | None = None,
        category: str | None = None,
        sort: str = "newest",
        include_hidden: bool = False,
        exclude_chat_ids: list[int] | None = None,
        chat_id: int | None = None,
        exclude_categories: list[str] | None = None,
        only_pinned: bool = False,
        only_hidden: bool = False,
        missing_poster: bool = False,
    ) -> tuple[list[dict[str, Any]], int]:
        query: dict[str, Any] = {}
        if only_hidden:
            query["hidden"] = True
        elif not include_hidden:
            query["hidden"] = {"$ne": True}
        if only_pinned:
            query["pinned"] = True
        if missing_poster:
            query["$or"] = [
                {"poster_url": {"$exists": False}},
                {"poster_url": None},
                {"poster_url": ""},
            ]
        if chat_id is not None:
            query["chat_id"] = chat_id
        elif exclude_chat_ids:
            query["chat_id"] = {"$nin": exclude_chat_ids}
        if category and category != "all":
            query["category"] = category
        elif not include_hidden:
            excluded_cats = list({"adult", *(exclude_categories or [])})
            query["category"] = {"$nin": excluded_cats}
        if q and q.strip():
            tokens = [re.escape(tok) for tok in q.strip().split() if tok][:6]
            if tokens:
                query["$and"] = [
                    {
                        "$or": [
                            {"file_name": {"$regex": tok, "$options": "i"}},
                            {"caption": {"$regex": tok, "$options": "i"}},
                        ]
                    }
                    for tok in tokens
                ]

        date_field = "indexed_at" if category == "adult" else "message_date"
        sort_spec = [(date_field, DESCENDING)]
        if sort == "oldest":
            sort_spec = [(date_field, ASCENDING)]
        elif sort == "largest":
            sort_spec = [("file_size", DESCENDING), (date_field, DESCENDING)]

        if len(self.file_collections) == 1:
            total = await self.file_collections[0].count_documents(query)
            skip = max(page - 1, 0) * limit
            cursor = (
                self.file_collections[0]
                .find(query, {"_id": 0})
                .sort(sort_spec)
                .skip(skip)
                .limit(limit)
            )
            items = await cursor.to_list(length=limit)
            if total == 0 and q and len(q.strip()) >= 4 and page == 1:
                return await self._fuzzy_fallback_search(query, q, limit, sort_spec)
            return items, total

        counts = await asyncio.gather(
            *[col.count_documents(query) for col in self.file_collections]
        )
        total = sum(counts)
        fetch_n = max(page, 1) * limit
        shard_lists = await asyncio.gather(
            *[
                col.find(query, {"_id": 0})
                .sort(sort_spec)
                .limit(fetch_n)
                .to_list(length=fetch_n)
                for col in self.file_collections
            ]
        )
        merged = [item for sub in shard_lists for item in sub]
        if sort == "oldest":
            merged.sort(key=lambda d: d.get(date_field) or datetime.min.replace(tzinfo=timezone.utc))
        elif sort == "largest":
            merged.sort(
                key=lambda d: (
                    d.get("file_size", 0) or 0,
                    d.get(date_field) or datetime.min.replace(tzinfo=timezone.utc),
                ),
                reverse=True,
            )
        else:
            merged.sort(
                key=lambda d: d.get(date_field) or datetime.min.replace(tzinfo=timezone.utc),
                reverse=True,
            )
        skip = max(page - 1, 0) * limit
        if total == 0 and q and len(q.strip()) >= 4 and page == 1:
            return await self._fuzzy_fallback_search(query, q, limit, sort_spec)
        return merged[skip : skip + limit], total

    async def _fuzzy_fallback_search(
        self,
        base_query: dict[str, Any],
        q: str,
        limit: int,
        sort_spec: list[tuple[str, int]],
    ) -> tuple[list[dict[str, Any]], int]:
        """Lightweight fuzzy match fallback when exact regex returns 0 hits."""
        relaxed = {k: v for k, v in base_query.items() if k != "$and"}
        per_shard = await asyncio.gather(
            *[
                col.find(relaxed, {"_id": 0})
                .sort(sort_spec)
                .limit(200)
                .to_list(length=200)
                for col in self.file_collections
            ]
        )
        needle = re.sub(r"[^a-z0-9]+", " ", q.lower()).strip()
        if not needle:
            return [], 0
        core_words = [w for w in needle.split() if not re.fullmatch(r"(?:19|20)\d{2}", w)]
        core_needle = " ".join(core_words) or needle
        if len(core_needle) < 3:
            return [], 0
        scored: list[tuple[float, dict[str, Any]]] = []
        for sub in per_shard:
            for doc in sub:
                hay = re.sub(r"[^a-z0-9]+", " ", (doc.get("file_name") or "").lower()).strip()
                if not hay:
                    continue
                if core_needle in hay:
                    score = 0.95
                else:
                    hay_words = [w for w in hay.split() if not re.fullmatch(r"(?:19|20)\d{2}", w)]
                    n_words = len(core_words)
                    best_win = 0.0
                    for i in range(max(1, len(hay_words) - n_words + 1)):
                        win = " ".join(hay_words[i : i + n_words])
                        r = difflib.SequenceMatcher(None, core_needle, win).ratio()
                        if r > best_win:
                            best_win = r
                    score = best_win
                if score >= 0.78:
                    scored.append((score, doc))
        scored.sort(key=lambda x: x[0], reverse=True)
        matched = [doc for _, doc in scored[:limit]]
        return matched, len(scored)

    async def get_recent_files_for_digest(
        self,
        hours: int = 24,
        limit: int = 50,
        exclude_chat_ids: list[int] | None = None,
    ) -> list[dict[str, Any]]:
        since = datetime.now(timezone.utc) - timedelta(hours=hours)
        query: dict[str, Any] = {
            "hidden": {"$ne": True},
            "category": {"$ne": "adult"},
            "indexed_at": {"$gte": since},
        }
        if exclude_chat_ids:
            query["chat_id"] = {"$nin": exclude_chat_ids}
        per_col = await asyncio.gather(
            *[
                col.find(query).sort("indexed_at", DESCENDING).limit(limit).to_list(length=limit)
                for col in self.file_collections
            ]
        )
        merged: list[dict[str, Any]] = []
        for batch in per_col:
            for d in batch:
                d.pop("_id", None)
                merged.append(d)
        merged.sort(
            key=lambda d: d.get("indexed_at") or datetime.min.replace(tzinfo=timezone.utc),
            reverse=True,
        )
        return merged[:limit]

    async def get_recent_digest_counts(
        self, hours: int = 24, exclude_chat_ids: list[int] | None = None
    ) -> tuple[int, int]:
        since = datetime.now(timezone.utc) - timedelta(hours=hours)
        base: dict[str, Any] = {"hidden": {"$ne": True}, "indexed_at": {"$gte": since}}
        if exclude_chat_ids:
            base["chat_id"] = {"$nin": exclude_chat_ids}
        ent_q = {**base, "category": {"$ne": "adult"}}
        adult_q = {**base, "category": "adult"}
        ent_counts = await asyncio.gather(
            *[col.count_documents(ent_q) for col in self.file_collections]
        )
        adult_counts = await asyncio.gather(
            *[col.count_documents(adult_q) for col in self.file_collections]
        )
        return sum(ent_counts), sum(adult_counts)

    async def increment_clicks(self, short_id: str) -> None:
        await asyncio.gather(
            *[
                col.update_one({"short_id": short_id}, {"$inc": {"clicks": 1}})
                for col in self.file_collections
            ]
        )

    async def update_file(
        self, short_id: str, updates: dict[str, Any]
    ) -> dict[str, Any] | None:
        clean = {k: v for k, v in updates.items() if v is not None}
        if clean:
            await asyncio.gather(
                *[
                    col.update_one({"short_id": short_id}, {"$set": clean})
                    for col in self.file_collections
                ]
            )
        return await self.get_file(short_id, include_hidden=True)

    async def delete_file(self, short_id: str) -> bool:
        results = await asyncio.gather(
            *[col.delete_one({"short_id": short_id}) for col in self.file_collections]
        )
        return any(res.deleted_count > 0 for res in results)

    async def delete_all_files(self) -> int:
        results = await asyncio.gather(
            *[col.delete_many({}) for col in self.file_collections]
        )
        return sum(res.deleted_count for res in results)

    async def delete_files_by_channel(self, chat_id: int) -> int:
        results = await asyncio.gather(
            *[col.delete_many({"chat_id": chat_id}) for col in self.file_collections]
        )
        return sum(res.deleted_count for res in results)

    async def delete_files_by_ids(self, short_ids: list[str]) -> int:
        if not short_ids:
            return 0
        results = await asyncio.gather(
            *[
                col.delete_many({"short_id": {"$in": short_ids}})
                for col in self.file_collections
            ]
        )
        return sum(res.deleted_count for res in results)

    async def delete_files_by_query(
        self, q: str, chat_id: int | None = None
    ) -> int:
        tokens = [re.escape(t) for t in q.strip().split() if t]
        if not tokens:
            return 0
        query: dict[str, Any] = {
            "$and": [
                {
                    "$or": [
                        {"file_name": {"$regex": tok, "$options": "i"}},
                        {"caption": {"$regex": tok, "$options": "i"}},
                    ]
                }
                for tok in tokens
            ]
        }
        if chat_id is not None:
            query["chat_id"] = chat_id
        results = await asyncio.gather(
            *[col.delete_many(query) for col in self.file_collections]
        )
        return sum(res.deleted_count for res in results)

    async def get_stats(self) -> dict[str, Any]:
        public_filter = {"hidden": {"$ne": True}, "category": {"$ne": "adult"}}
        counts = await asyncio.gather(
            *[col.count_documents(public_filter) for col in self.file_collections]
        )
        total_files = sum(counts)
        pipeline = [
            {"$match": public_filter},
            {
                "$group": {
                    "_id": "$category",
                    "count": {"$sum": 1},
                    "size": {"$sum": "$file_size"},
                }
            },
        ]
        by_category: dict[str, int] = {}
        total_size = 0
        for col in self.file_collections:
            async for row in col.aggregate(pipeline):
                cat = row["_id"] or "other"
                by_category[cat] = by_category.get(cat, 0) + row["count"]
                total_size += row.get("size", 0) or 0
        return {
            "total_files": total_files,
            "total_size": total_size,
            "categories": by_category,
        }

    async def upsert_channel(self, doc: dict[str, Any]) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        payload = {
            "chat_id": doc["chat_id"],
            "title": doc.get("title", ""),
            "username": doc.get("username"),
            "invite_link": doc.get("invite_link"),
            "role": doc.get("role", "index_source"),
            "is_adult": bool(doc.get("is_adult", False)),
            "show_channel_link": bool(doc.get("show_channel_link", True)),
            "show_on_homepage": bool(doc.get("show_on_homepage", True)),
            "show_in_search": bool(doc.get("show_in_search", True)),
            "protect_content": bool(doc.get("protect_content", False)),
            "added_at": now,
        }
        await self.channels.update_one(
            {"chat_id": doc["chat_id"]}, {"$set": payload}, upsert=True
        )
        return await self.channels.find_one({"chat_id": doc["chat_id"]}, {"_id": 0})

    async def list_channels(self, role: str | None = None) -> list[dict[str, Any]]:
        query: dict[str, Any] = {}
        if role:
            query["role"] = {"$in": [role, "both"]}
        return await self.channels.find(query, {"_id": 0}).sort("added_at", DESCENDING).to_list(length=100)

    async def delete_channel(self, chat_id: int) -> bool:
        res = await self.channels.delete_one({"chat_id": chat_id})
        return res.deleted_count > 0

    async def update_channel(
        self, chat_id: int, updates: dict[str, Any]
    ) -> dict[str, Any] | None:
        clean = {k: v for k, v in updates.items() if v is not None}
        if clean:
            await self.channels.update_one({"chat_id": chat_id}, {"$set": clean})
        return await self.channels.find_one({"chat_id": chat_id}, {"_id": 0})

    async def get_trending_files(
        self,
        limit: int = 12,
        exclude_chat_ids: list[int] | None = None,
        exclude_categories: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        excluded_cats = list({"adult", *(exclude_categories or [])})
        query: dict[str, Any] = {
            "hidden": {"$ne": True},
            "category": {"$nin": excluded_cats},
            "clicks": {"$gt": 0},
        }
        if exclude_chat_ids:
            query["chat_id"] = {"$nin": exclude_chat_ids}
        shard_lists = await asyncio.gather(
            *[
                col.find(query, {"_id": 0})
                .sort([("clicks", DESCENDING), ("message_date", DESCENDING)])
                .limit(limit)
                .to_list(length=limit)
                for col in self.file_collections
            ]
        )
        merged = [item for sub in shard_lists for item in sub]
        merged.sort(
            key=lambda d: (
                d.get("clicks", 0) or 0,
                d.get("message_date") or datetime.min.replace(tzinfo=timezone.utc),
            ),
            reverse=True,
        )
        return merged[:limit]

    async def upsert_bot_user(
        self, user_id: int, first_name: str | None = None, username: str | None = None
    ) -> None:
        now = datetime.now(timezone.utc)
        await self.bot_users.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "first_name": first_name,
                    "username": username,
                    "last_seen": now,
                },
                "$setOnInsert": {"joined_at": now},
            },
            upsert=True,
        )

    async def list_bot_user_ids(self) -> list[int]:
        docs = await self.bot_users.find({}, {"user_id": 1, "_id": 0}).to_list(length=100000)
        return [d["user_id"] for d in docs if "user_id" in d]

    async def count_bot_users(self) -> int:
        return await self.bot_users.count_documents({})

    async def list_bot_users(
        self, page: int = 1, limit: int = 50, q: str | None = None
    ) -> tuple[list[dict[str, Any]], int]:
        query: dict[str, Any] = {}
        if q and q.strip():
            term = q.strip().lstrip("@")
            or_clauses: list[dict[str, Any]] = [
                {"first_name": {"$regex": re.escape(term), "$options": "i"}},
                {"username": {"$regex": re.escape(term), "$options": "i"}},
            ]
            if term.lstrip("-").isdigit():
                or_clauses.append({"user_id": int(term)})
            query["$or"] = or_clauses
        total = await self.bot_users.count_documents(query)
        skip = max(page - 1, 0) * limit
        docs = (
            await self.bot_users.find(query, {"_id": 0})
            .sort("last_seen", DESCENDING)
            .skip(skip)
            .limit(limit)
            .to_list(length=limit)
        )
        return docs, int(total)

    async def delete_bot_user(self, user_id: int) -> None:
        await self.bot_users.delete_one({"user_id": user_id})

    async def get_user_stats(self) -> dict[str, int]:
        now = datetime.now(timezone.utc)
        since_24h = now - timedelta(hours=24)
        since_7d = now - timedelta(days=7)
        total, new_24h, active_24h, active_7d = await asyncio.gather(
            self.bot_users.count_documents({}),
            self.bot_users.count_documents({"joined_at": {"$gte": since_24h}}),
            self.bot_users.count_documents({"last_seen": {"$gte": since_24h}}),
            self.bot_users.count_documents({"last_seen": {"$gte": since_7d}}),
        )
        return {
            "total": int(total),
            "new_24h": int(new_24h),
            "active_24h": int(active_24h),
            "active_7d": int(active_7d),
        }

    async def count_pending_deletes(self) -> int:
        return await self.pending_deletes.count_documents({})

    async def add_premium_user(
        self, user_id: int, days: int, note: str = ""
    ) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        existing = await self.premium_users.find_one({"user_id": user_id})
        base = now
        if existing and existing.get("expires_at"):
            exp = existing["expires_at"]
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp > now:
                base = exp
        expires_at = base + timedelta(days=days)
        await self.premium_users.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "user_id": user_id,
                    "expires_at": expires_at,
                    "note": note,
                    "updated_at": now,
                },
                "$setOnInsert": {"added_at": now},
            },
            upsert=True,
        )
        return await self.premium_users.find_one({"user_id": user_id}, {"_id": 0})

    async def remove_premium_user(self, user_id: int) -> bool:
        res = await self.premium_users.delete_one({"user_id": user_id})
        return res.deleted_count > 0

    async def get_premium_user(self, user_id: int) -> dict[str, Any] | None:
        doc = await self.premium_users.find_one({"user_id": user_id}, {"_id": 0})
        if not doc:
            return None
        exp = doc.get("expires_at")
        if exp:
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp <= datetime.now(timezone.utc):
                await self.premium_users.delete_one({"user_id": user_id})
                return None
        return doc

    async def is_premium_user(self, user_id: int) -> bool:
        return (await self.get_premium_user(user_id)) is not None

    async def list_premium_users(self) -> list[dict[str, Any]]:
        now = datetime.now(timezone.utc)
        await self.premium_users.delete_many({"expires_at": {"$lte": now}})
        return (
            await self.premium_users.find({}, {"_id": 0})
            .sort("expires_at", ASCENDING)
            .to_list(length=500)
        )

    async def get_global_settings(self) -> dict[str, Any]:
        doc = await self.settings.find_one_and_update(
            {"_id": "global"},
            {
                "$setOnInsert": {
                    "_id": "global",
                    "auto_delete_seconds": 300,
                    "premium_auto_delete_seconds": 3600,
                    "request_group_auto_delete_seconds": 300,
                    "rate_limit_seconds": 10,
                    "site_title": "TeleIndex",
                    "site_subtitle": "Fast, searchable Telegram file archive",
                    "welcome_message": _DEFAULT_WELCOME,
                    "web_url": "https://akmovieverse-teleindex.cloud.mistral.run",
                    "request_group_url": "https://t.me/aksearch",
                    "premium_channel_enabled": False,
                    "premium_url": "",
                    "tmdb_api_key": "",
                    "log_channel_id": None,
                    "digest_chat_id": None,
                    "digest_enabled": False,
                    "digest_auto_delete_hours": 0,
                    "digest_delete_previous": False,
                    "digest_use_poster": False,
                    "digest_clickable_links": False,
                    "digest_show_request_btn": False,
                    "last_digest_msg_id": None,
                    "last_digest_at": None,
                    "shortener_enabled": False,
                    "shortener_url": "",
                    "shortener_api_key": "",
                    "full_season_enabled": True,
                    "full_season_vip_only": False,
                    "stream_enabled": False,
                    "maintenance_mode": False,
                    "maintenance_message": "We are currently undergoing maintenance. Please check back shortly!",
                    "ad_banner_enabled": False,
                    "ad_banner_text": "",
                    "ad_banner_image_url": "",
                    "ad_banner_link": "",
                    "ad_banner_clicks": 0,
                    "popup_ad_enabled": False,
                    "popup_ad_title": "",
                    "popup_ad_text": "",
                    "popup_ad_image_url": "",
                    "popup_ad_link": "",
                    "adult_verifier_enabled": False,
                    "adult_bot_verifier_enabled": True,
                    "adult_protect_content": False,
                    "adult_unlock_hours": 12,
                    "adult_backup_pin": "",
                    "main_bot_verifier_enabled": False,
                    "main_unlock_hours": 12,
                    "main_shorteners": [],
                    "main_shortener_index": 0,
                    "main_shortener_stats": {},
                    "bot_notice_enabled": False,
                    "bot_notice_text": "",
                    "skip_duplicates": False,
                    "verify_min_seconds": 10,
                    "autopost_enabled": False,
                    "autopost_chat_id": None,
                    "clean_words": "",
                    "hidden_categories": [],
                }
            },
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        doc.pop("_id", None)
        if not doc.get("welcome_message") or "<movie or file name>" in doc.get("welcome_message", ""):
            doc["welcome_message"] = _DEFAULT_WELCOME
        if not doc.get("web_url"):
            doc["web_url"] = "https://akmovieverse-teleindex.cloud.mistral.run"
        doc.setdefault("request_group_url", "https://t.me/aksearch")
        doc.setdefault("premium_auto_delete_seconds", 3600)
        doc.setdefault("request_group_auto_delete_seconds", 300)
        doc.setdefault("rate_limit_seconds", 10)
        doc.setdefault("premium_channel_enabled", False)
        doc.setdefault("premium_url", "")
        doc.setdefault("tmdb_api_key", "")
        doc.setdefault("log_channel_id", None)
        doc.setdefault("digest_chat_id", None)
        doc.setdefault("digest_enabled", False)
        doc.setdefault("digest_auto_delete_hours", 0)
        doc.setdefault("digest_delete_previous", False)
        doc.setdefault("digest_use_poster", False)
        doc.setdefault("digest_clickable_links", False)
        doc.setdefault("digest_show_request_btn", False)
        doc.setdefault("last_digest_msg_id", None)
        doc.setdefault("last_digest_at", None)
        doc.setdefault("shortener_enabled", False)
        doc.setdefault("shortener_url", "")
        doc.setdefault("shortener_api_key", "")
        doc.setdefault("full_season_enabled", True)
        doc.setdefault("full_season_vip_only", False)
        doc.setdefault("stream_enabled", False)
        doc.setdefault("maintenance_mode", False)
        doc.setdefault(
            "maintenance_message",
            "We are currently undergoing maintenance. Please check back shortly!",
        )
        doc.setdefault("ad_banner_enabled", False)
        doc.setdefault("ad_banner_text", "")
        doc.setdefault("ad_banner_image_url", "")
        doc.setdefault("ad_banner_link", "")
        doc.setdefault("ad_banner_clicks", 0)
        doc.setdefault("popup_ad_enabled", False)
        doc.setdefault("popup_ad_title", "")
        doc.setdefault("popup_ad_text", "")
        doc.setdefault("popup_ad_image_url", "")
        doc.setdefault("popup_ad_link", "")
        doc.setdefault("adult_verifier_enabled", False)
        doc.setdefault("adult_bot_verifier_enabled", True)
        doc.setdefault("adult_protect_content", False)
        doc.setdefault("adult_unlock_hours", 12)
        doc.setdefault("main_bot_verifier_enabled", False)
        doc.setdefault("main_unlock_hours", 12)
        doc.setdefault("main_shorteners", [])
        doc.setdefault("main_shortener_index", 0)
        doc.setdefault("main_shortener_stats", {})
        doc.setdefault("bot_notice_enabled", False)
        doc.setdefault("bot_notice_text", "")
        doc.setdefault("skip_duplicates", False)
        doc.setdefault("verify_min_seconds", 10)
        doc.setdefault("autopost_enabled", False)
        doc.setdefault("autopost_chat_id", None)
        doc.setdefault("adult_backup_pin", "")
        doc.setdefault("clean_words", "")
        doc.setdefault("hidden_categories", [])
        return doc

    async def update_global_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        await self.get_global_settings()
        clean = {k: v for k, v in updates.items() if v is not None}
        if clean:
            await self.settings.update_one({"_id": "global"}, {"$set": clean})
        return await self.get_global_settings()

    async def create_season_token(
        self, user_id: int, short_id: str, season_num: int, ttl_minutes: int = 30
    ) -> str:
        token = secrets.token_urlsafe(8).replace("-", "x").replace("_", "y")
        now = datetime.now(timezone.utc)
        await self.season_tokens.insert_one(
            {
                "token": token,
                "user_id": user_id,
                "short_id": short_id,
                "season_num": season_num,
                "used": False,
                "created_at": now,
                "expires_at": now + timedelta(minutes=ttl_minutes),
            }
        )
        return token

    async def consume_season_token(
        self, token: str, user_id: int, min_seconds: int = 0
    ) -> dict[str, Any] | None:
        now = datetime.now(timezone.utc)
        if min_seconds > 0:
            existing = await self.season_tokens.find_one(
                {
                    "token": token,
                    "user_id": user_id,
                    "used": False,
                    "expires_at": {"$gt": now},
                },
                {"created_at": 1},
            )
            if existing and existing.get("created_at"):
                created_at = existing["created_at"]
                if created_at.tzinfo is None:
                    created_at = created_at.replace(tzinfo=timezone.utc)
                if (now - created_at).total_seconds() < min_seconds:
                    return {"too_fast": True, "wait": int(min_seconds - (now - created_at).total_seconds()) + 1}

        doc = await self.season_tokens.find_one_and_update(
            {
                "token": token,
                "user_id": user_id,
                "used": False,
                "expires_at": {"$gt": now},
            },
            {"$set": {"used": True}},
            return_document=ReturnDocument.AFTER,
        )
        if doc:
            doc.pop("_id", None)
        return doc

    async def subscribe_series(self, user_id: int, group_key: str, title: str) -> None:
        await self.series_subscriptions.update_one(
            {"group_key": group_key, "user_id": int(user_id)},
            {
                "$set": {
                    "group_key": group_key,
                    "user_id": int(user_id),
                    "title": title,
                    "subscribed_at": datetime.now(timezone.utc),
                }
            },
            upsert=True,
        )

    async def unsubscribe_series(self, user_id: int, group_key: str) -> bool:
        res = await self.series_subscriptions.delete_one(
            {"group_key": group_key, "user_id": int(user_id)}
        )
        return res.deleted_count > 0

    async def get_series_subscribers(self, group_key: str) -> list[int]:
        docs = await self.series_subscriptions.find(
            {"group_key": group_key}, {"user_id": 1}
        ).to_list(length=5000)
        return [int(d["user_id"]) for d in docs if d.get("user_id") is not None]

    async def should_autopost_title(
        self, title_key: str, cooldown_hours: int = 24
    ) -> bool:
        """Return True once per title_key within cooldown_hours so multi-quality uploads don't spam."""
        key = title_key.strip().lower()
        if not key:
            return True
        now = datetime.now(timezone.utc)
        existing = await self.autopost_log.find_one({"title_key": key}, {"posted_at": 1})
        if existing and existing.get("posted_at"):
            posted_at = existing["posted_at"]
            if posted_at.tzinfo is None:
                posted_at = posted_at.replace(tzinfo=timezone.utc)
            if (now - posted_at) < timedelta(hours=cooldown_hours):
                return False
        await self.autopost_log.update_one(
            {"title_key": key},
            {"$set": {"title_key": key, "posted_at": now}},
            upsert=True,
        )
        return True

    async def create_redeem_codes(
        self, days: int = 30, count: int = 1, note: str = ""
    ) -> list[dict[str, Any]]:
        now = datetime.now(timezone.utc)
        created: list[dict[str, Any]] = []
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        for _ in range(max(1, min(count, 50))):
            suffix = "".join(secrets.choice(alphabet) for _ in range(6))
            code = f"VIP-{suffix}"
            doc = {
                "code": code,
                "days": days,
                "note": note,
                "used_by": None,
                "used_at": None,
                "created_at": now,
            }
            await self.redeem_codes.insert_one(dict(doc))
            created.append(doc)
        return created

    async def list_redeem_codes(self, limit: int = 100) -> list[dict[str, Any]]:
        docs = (
            await self.redeem_codes.find({})
            .sort("created_at", DESCENDING)
            .limit(limit)
            .to_list(length=limit)
        )
        for d in docs:
            d.pop("_id", None)
        return docs

    async def delete_redeem_code(self, code: str) -> bool:
        res = await self.redeem_codes.delete_one({"code": code.strip().upper()})
        return res.deleted_count > 0

    async def redeem_code(self, code: str, user_id: int) -> dict[str, Any] | None:
        now = datetime.now(timezone.utc)
        doc = await self.redeem_codes.find_one_and_update(
            {"code": code.strip().upper(), "used_by": None},
            {"$set": {"used_by": user_id, "used_at": now}},
            return_document=ReturnDocument.AFTER,
        )
        if not doc:
            return None
        prem = await self.add_premium_user(
            user_id, days=int(doc["days"]), note=f"Redeem: {doc['code']}"
        )
        return {
            "code": doc["code"],
            "days": int(doc["days"]),
            "expires_at": prem["expires_at"],
        }

    async def ban_user(self, user_id: int, reason: str = "") -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        doc = {
            "user_id": user_id,
            "reason": reason.strip(),
            "banned_at": now,
        }
        await self.banned_users.update_one(
            {"user_id": user_id}, {"$set": doc}, upsert=True
        )
        return doc

    async def unban_user(self, user_id: int) -> bool:
        res = await self.banned_users.delete_one({"user_id": user_id})
        return res.deleted_count > 0

    async def is_banned(self, user_id: int) -> bool:
        doc = await self.banned_users.find_one({"user_id": user_id}, {"_id": 1})
        return doc is not None

    async def _is_bot_verified(self, collection: Any, user_id: int) -> bool:
        doc = await collection.find_one({"user_id": user_id}, {"_id": 0})
        if not doc:
            return False
        exp = doc.get("expires_at")
        if exp:
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp > datetime.now(timezone.utc):
                return True
        await collection.delete_one({"user_id": user_id})
        return False

    async def _set_bot_verified(self, collection: Any, user_id: int, hours: int = 12) -> datetime:
        exp = datetime.now(timezone.utc) + timedelta(hours=max(1, hours))
        await collection.update_one(
            {"user_id": user_id},
            {"$set": {"user_id": user_id, "expires_at": exp}},
            upsert=True,
        )
        return exp

    async def is_adult_bot_verified(self, user_id: int) -> bool:
        return await self._is_bot_verified(self.adult_bot_verifications, user_id)

    async def set_adult_bot_verified(self, user_id: int, hours: int = 12) -> datetime:
        return await self._set_bot_verified(self.adult_bot_verifications, user_id, hours)

    async def is_main_bot_verified(self, user_id: int) -> bool:
        return await self._is_bot_verified(self.main_bot_verifications, user_id)

    async def set_main_bot_verified(self, user_id: int, hours: int = 12) -> datetime:
        return await self._set_bot_verified(self.main_bot_verifications, user_id, hours)

    async def get_round_robin_main_shorteners(self) -> list[dict[str, str]]:
        """Return active main-bot shorteners rotated in round-robin order."""
        doc = await self.settings.find_one_and_update(
            {"_id": "global"},
            {"$inc": {"main_shortener_index": 1}},
            upsert=True,
            return_document=ReturnDocument.BEFORE,
        )
        raw = (doc or {}).get("main_shorteners") or []
        active = [
            {"url": str(s.get("url") or "").strip(), "api_key": str(s.get("api_key") or "").strip()}
            for s in raw
            if isinstance(s, dict) and str(s.get("url") or "").strip() and str(s.get("api_key") or "").strip()
        ]
        if not active:
            return []
        idx = int((doc or {}).get("main_shortener_index") or 0) % len(active)
        return active[idx:] + active[:idx]

    async def list_banned_users(self, limit: int = 100) -> list[dict[str, Any]]:
        docs = (
            await self.banned_users.find({})
            .sort("banned_at", DESCENDING)
            .limit(limit)
            .to_list(length=limit)
        )
        for d in docs:
            d.pop("_id", None)
        return docs

    async def increment_ad_clicks(self) -> None:
        await self.settings.update_one(
            {"_id": "global"}, {"$inc": {"ad_banner_clicks": 1}}, upsert=True
        )

    async def create_adult_token(self, ttl_minutes: int = 15) -> str:
        token = secrets.token_urlsafe(10).replace("-", "x").replace("_", "y")
        now = datetime.now(timezone.utc)
        await self.adult_tokens.insert_one(
            {
                "token": token,
                "used": False,
                "created_at": now,
                "expires_at": now + timedelta(minutes=ttl_minutes),
            }
        )
        return token

    async def consume_adult_token(self, token: str) -> bool:
        now = datetime.now(timezone.utc)
        doc = await self.adult_tokens.find_one_and_update(
            {"token": token.strip(), "used": False, "expires_at": {"$gt": now}},
            {"$set": {"used": True}},
            return_document=ReturnDocument.AFTER,
        )
        return doc is not None

    async def get_pinned_files(
        self,
        limit: int = 12,
        exclude_chat_ids: list[int] | None = None,
        exclude_categories: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        excluded_cats = list({"adult", *(exclude_categories or [])})
        query: dict[str, Any] = {
            "hidden": {"$ne": True},
            "category": {"$nin": excluded_cats},
            "pinned": True,
        }
        if exclude_chat_ids:
            query["chat_id"] = {"$nin": exclude_chat_ids}
        per_col = await asyncio.gather(
            *[
                col.find(query, {"_id": 0})
                .sort("message_date", DESCENDING)
                .limit(limit)
                .to_list(length=limit)
                for col in self.file_collections
            ]
        )
        merged = [item for sub in per_col for item in sub]
        merged.sort(
            key=lambda d: d.get("message_date") or datetime.min.replace(tzinfo=timezone.utc),
            reverse=True,
        )
        return merged[:limit]

    async def create_job(self, doc: dict[str, Any]) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        payload = {
            "job_id": doc["job_id"],
            "chat_id": doc["chat_id"],
            "start_msg_id": doc.get("start_msg_id", 1),
            "end_msg_id": doc["end_msg_id"],
            "current_msg_id": doc.get("start_msg_id", 1),
            "indexed_count": 0,
            "skipped_count": 0,
            "status": "running",
            "started_at": now,
            "updated_at": now,
            "error": None,
        }
        await self.index_jobs.insert_one(payload)
        payload.pop("_id", None)
        return payload

    async def update_job(self, job_id: str, updates: dict[str, Any]) -> None:
        updates["updated_at"] = datetime.now(timezone.utc)
        await self.index_jobs.update_one({"job_id": job_id}, {"$set": updates})

    async def get_job(self, job_id: str) -> dict[str, Any] | None:
        return await self.index_jobs.find_one({"job_id": job_id}, {"_id": 0})

    async def list_jobs(self, limit: int = 20) -> list[dict[str, Any]]:
        return (
            await self.index_jobs.find({}, {"_id": 0})
            .sort("started_at", DESCENDING)
            .limit(limit)
            .to_list(length=limit)
        )

    async def add_pending_delete(
        self,
        chat_id: int,
        message_id: int,
        delete_at: datetime,
        bot_kind: str = "main",
    ) -> None:
        await self.pending_deletes.insert_one(
            {
                "chat_id": chat_id,
                "message_id": message_id,
                "delete_at": delete_at,
                "bot_kind": bot_kind,
            }
        )

    async def pop_due_deletes(
        self, now: datetime, bot_kind: str | None = None
    ) -> list[dict[str, Any]]:
        query: dict[str, Any] = {"delete_at": {"$lte": now}}
        if bot_kind == "adult":
            query["bot_kind"] = "adult"
        elif bot_kind == "main":
            query["bot_kind"] = {"$ne": "adult"}
        return await self.pending_deletes.find(query).to_list(length=200)

    async def remove_pending_delete(self, doc_id: Any) -> None:
        await self.pending_deletes.delete_one({"_id": doc_id})

    async def record_main_shortener_hit(self, url: str, ok: bool) -> None:
        safe_key = re.sub(r"[.$]", "_", url.strip())
        if not safe_key:
            return
        field = "hits" if ok else "failures"
        await self.settings.update_one(
            {"_id": "global"},
            {"$inc": {f"main_shortener_stats.{safe_key}.{field}": 1}},
            upsert=True,
        )

    async def list_bot_verifications(self, bot_kind: str, limit: int = 50) -> list[dict[str, Any]]:
        col = self.adult_bot_verifications if bot_kind == "adult" else self.main_bot_verifications
        now = datetime.now(timezone.utc)
        docs = (
            await col.find({"expires_at": {"$gt": now}}, {"_id": 0})
            .sort("expires_at", DESCENDING)
            .limit(limit)
            .to_list(length=limit)
        )
        return docs

    async def revoke_bot_verification(self, bot_kind: str, user_id: int) -> bool:
        col = self.adult_bot_verifications if bot_kind == "adult" else self.main_bot_verifications
        res = await col.delete_one({"user_id": user_id})
        return res.deleted_count > 0

    async def count_bot_verifications(self) -> dict[str, int]:
        now = datetime.now(timezone.utc)
        main_cnt = await self.main_bot_verifications.count_documents({"expires_at": {"$gt": now}})
        adult_cnt = await self.adult_bot_verifications.count_documents({"expires_at": {"$gt": now}})
        return {"main": main_cnt, "adult": adult_cnt}

    async def log_missing_request(
        self, query: str, chat_id: int | None = None, user_id: int | None = None
    ) -> None:
        cleaned = query.strip()
        if not cleaned:
            return
        q_lower = cleaned.lower()
        now = datetime.now(timezone.utc)
        update_doc: dict[str, Any] = {
            "$set": {
                "query": cleaned,
                "query_lower": q_lower,
                "last_requested_at": now,
                "done": False,
                "chat_id": chat_id,
            },
            "$inc": {"count": 1},
        }
        if user_id is not None:
            update_doc["$addToSet"] = {"requester_ids": int(user_id)}
        await self.pending_requests.update_one(
            {"query_lower": q_lower},
            update_doc,
            upsert=True,
        )

    async def list_missing_requests(self, limit: int = 100) -> list[dict[str, Any]]:
        docs = (
            await self.pending_requests.find({}, {"_id": 0})
            .sort([("done", ASCENDING), ("count", DESCENDING), ("last_requested_at", DESCENDING)])
            .limit(limit)
            .to_list(length=limit)
        )
        return docs

    async def mark_missing_request_done(
        self, query_lower: str, done: bool = True
    ) -> dict[str, Any] | None:
        doc = await self.pending_requests.find_one_and_update(
            {"query_lower": query_lower.strip().lower()},
            {"$set": {"done": done}},
            projection={"_id": 0},
            return_document=ReturnDocument.AFTER,
        )
        return doc

    async def delete_missing_request(self, query_lower: str) -> bool:
        res = await self.pending_requests.delete_one({"query_lower": query_lower.strip().lower()})
        return res.deleted_count > 0

    async def count_missing_requests(self) -> int:
        return await self.pending_requests.count_documents({"done": {"$ne": True}})

    async def export_config(self) -> dict[str, Any]:
        settings = await self.get_global_settings()
        channels = await self.list_channels()
        return {"settings": settings, "channels": channels}

    async def import_config(self, data: dict[str, Any]) -> dict[str, int]:
        imported_settings = 0
        imported_channels = 0
        if isinstance(data.get("settings"), dict):
            s = dict(data["settings"])
            s.pop("_id", None)
            if s:
                await self.update_global_settings(s)
                imported_settings = 1
        if isinstance(data.get("channels"), list):
            for ch in data["channels"]:
                if isinstance(ch, dict) and ch.get("chat_id") is not None:
                    await self.upsert_channel(
                        chat_id=int(ch["chat_id"]),
                        title=str(ch.get("title") or "Channel"),
                        username=ch.get("username"),
                        invite_link=ch.get("invite_link"),
                        role=str(ch.get("role") or "index_source"),
                        is_adult=bool(ch.get("is_adult", False)),
                        show_channel_link=bool(ch.get("show_channel_link", True)),
                        show_on_homepage=bool(ch.get("show_on_homepage", True)),
                        show_in_search=bool(ch.get("show_in_search", True)),
                        protect_content=bool(ch.get("protect_content", False)),
                    )
                    imported_channels += 1
        return {"settings": imported_settings, "channels": imported_channels}

    async def scan_duplicates(
        self, mode: str = "exact", keep: str = "newest", limit: int = 100
    ) -> dict[str, Any]:
        """Scan all shards for duplicate files by file_unique_id or (clean_name + file_size)."""
        projection = {
            "_id": 0,
            "short_id": 1,
            "file_name": 1,
            "file_size": 1,
            "file_unique_id": 1,
            "chat_id": 1,
            "channel_title": 1,
            "clicks": 1,
            "message_date": 1,
            "category": 1,
        }
        shard_docs = await asyncio.gather(
            *[col.find({}, projection).to_list(length=200000) for col in self.file_collections]
        )
        all_docs = [d for sub in shard_docs for d in sub]

        buckets: dict[Any, list[dict[str, Any]]] = {}
        for d in all_docs:
            if mode == "name_size":
                sz = int(d.get("file_size") or 0)
                if sz <= 0:
                    continue
                norm = re.sub(r"\.[a-z0-9]{2,5}$", "", (d.get("file_name") or "").lower())
                norm = re.sub(r"[^a-z0-9]+", " ", norm).strip()
                if len(norm) < 3:
                    continue
                key: Any = (norm, sz)
            else:
                fuid = (d.get("file_unique_id") or "").strip()
                if not fuid:
                    continue
                key = fuid
            buckets.setdefault(key, []).append(d)

        def _sort_key(item: dict[str, Any]) -> tuple[Any, ...]:
            dt = item.get("message_date") or datetime.min.replace(tzinfo=timezone.utc)
            clicks = int(item.get("clicks") or 0)
            if keep == "most_clicked":
                return (clicks, dt)
            return (dt,)

        reverse = keep != "oldest"
        groups: list[dict[str, Any]] = []
        all_dup_ids: list[str] = []
        total_duplicates = 0
        recoverable_bytes = 0

        for key, items in buckets.items():
            if len(items) < 2:
                continue
            ordered = sorted(items, key=_sort_key, reverse=reverse)
            kept = ordered[0]
            dups = ordered[1:]
            total_duplicates += len(dups)
            recoverable_bytes += sum(int(x.get("file_size") or 0) for x in dups)
            all_dup_ids.extend(d["short_id"] for d in dups if d.get("short_id"))
            if limit <= 0 or len(groups) < limit:
                groups.append(
                    {
                        "key": str(key),
                        "keep": kept,
                        "duplicates": dups,
                    }
                )

        return {
            "mode": mode,
            "keep": keep,
            "total_groups": sum(1 for v in buckets.values() if len(v) >= 2),
            "total_duplicates": total_duplicates,
            "recoverable_bytes": recoverable_bytes,
            "duplicate_ids": all_dup_ids if limit <= 0 else [],
            "groups": groups,
        }

    async def clean_all_duplicates(
        self, mode: str = "exact", keep: str = "newest"
    ) -> dict[str, int]:
        """Delete ALL duplicate files across all shards, keeping 1 copy per group."""
        scan = await self.scan_duplicates(mode=mode, keep=keep, limit=0)
        dup_ids: list[str] = scan.get("duplicate_ids") or []
        deleted = await self.delete_files_by_ids(dup_ids) if dup_ids else 0
        return {
            "deleted": deleted,
            "total_groups": int(scan.get("total_groups") or 0),
            "recoverable_bytes": int(scan.get("recoverable_bytes") or 0),
        }
