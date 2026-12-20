import logging
import re
from typing import Any

import httpx

logger = logging.getLogger(__name__)

_YEAR_RE = re.compile(r"\b((?:19|20)\d{2})\b")
_SEASON_RE = re.compile(r"\bS\d{1,2}(?:E\d{1,3})?\b", re.I)
_CUT_RE = re.compile(
    r"\b(2160p|4k|1080p|720p|480p|360p|web-?dl|webrip|bluray|bdrip|hdrip|dvdrip|hdtv|amzn|nf|jhs|ds4k|hevc|x265|x264|h\.?265|h\.?264|av1|10bit|8bit|complete|combined)\b",
    re.I,
)

_TMDB_CACHE: dict[tuple[str, int | None], dict[str, Any] | None] = {}


def extract_tmdb_query(file_name: str) -> tuple[str, int | None]:
    """Extract clean (title, year) from a release filename for TMDB search."""
    base = re.sub(r"\.[a-z0-9]{2,5}$", "", file_name, flags=re.I)
    base = re.sub(r"[._]+", " ", base).strip()

    year: int | None = None
    ym = _YEAR_RE.search(base)
    if ym:
        year = int(ym.group(1))
        base = base[: ym.start()].strip()

    sm = _SEASON_RE.search(base)
    if sm:
        base = base[: sm.start()].strip()

    cm = _CUT_RE.search(base)
    if cm and cm.start() > 2:
        base = base[: cm.start()].strip()

    base = re.sub(r"[\[\(\-\s]+$", "", base).strip()
    return base or file_name, year


async def fetch_tmdb_metadata(
    file_name: str, api_key: str
) -> dict[str, Any] | None:
    """Fetch poster, rating, and overview from TMDB with in-memory caching."""
    if not api_key or not api_key.strip():
        return None

    title, year = extract_tmdb_query(file_name)
    cache_key = (title.lower(), year)
    if cache_key in _TMDB_CACHE:
        return _TMDB_CACHE[cache_key]

    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            params: dict[str, Any] = {
                "api_key": api_key.strip(),
                "query": title,
                "include_adult": "false",
            }
            resp = await client.get(
                "https://api.themoviedb.org/3/search/multi", params=params
            )
            if resp.status_code != 200:
                _TMDB_CACHE[cache_key] = None
                return None

            results = resp.json().get("results") or []
            picked = None
            for item in results:
                if item.get("media_type") not in ("movie", "tv"):
                    continue
                if year:
                    rel = item.get("release_date") or item.get("first_air_date") or ""
                    if rel.startswith(str(year)):
                        picked = item
                        break
                if picked is None:
                    picked = item

            if not picked:
                _TMDB_CACHE[cache_key] = None
                return None

            poster = picked.get("poster_path")
            backdrop = picked.get("backdrop_path")
            data = {
                "tmdb_title": picked.get("title") or picked.get("name"),
                "tmdb_rating": round(float(picked["vote_average"]), 1)
                if picked.get("vote_average")
                else None,
                "tmdb_overview": (picked.get("overview") or "")[:400] or None,
                "poster_url": f"https://image.tmdb.org/t/p/w500{poster}" if poster else None,
                "backdrop_url": f"https://image.tmdb.org/t/p/w780{backdrop}" if backdrop else None,
            }
            _TMDB_CACHE[cache_key] = data
            return data
    except Exception as exc:
        logger.debug("TMDB lookup failed for %s: %s", title, exc)
        return None
