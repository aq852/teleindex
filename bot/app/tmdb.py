import logging
import re
from typing import Any

import httpx

logger = logging.getLogger(__name__)

_YEAR_RE = re.compile(r"\b((?:19|20)\d{2})\b")
_SEASON_RE = re.compile(r"\bS\d{1,2}(?:\s*E\d{1,3})?\b", re.I)
_CUT_RE = re.compile(
    r"\b(2160p|4k|1080p|720p|540p|480p|360p|web-?dl|webrip|bluray|bdrip|hdrip|dvdrip|hdtv|amzn|nf|jhs|ds4k|hevc|x265|x264|h\.?265|h\.?264|av1|10bit|8bit|complete|combined|hindi|english|tamil|telugu|malayalam|kannada|dual\s*audio|multi\s*audio)\b",
    re.I,
)
_PROMO_PREFIX_RE = re.compile(
    r"^(?:@[A-Za-z0-9_]+(?:\s+(?:4x|team|hub|club|world|movies?|channel|links?|network|official))*\s*[-_|:•]*\s*|(?:https?://\S+|www\.[A-Za-z0-9.-]+\.[a-z]{2,5})\s*[-_|:•]*\s*)",
    re.I,
)
_BRACKET_PROMO_RE = re.compile(
    r"(?:\[[^\]]*(?:@|t\.me|http|join|team|hub|world|club|movies?)[^\]]*\]|\([^\)]*(?:@|t\.me|http|join)[^\)]*\)|【[^】]*】)",
    re.I,
)
_MENTION_RE = re.compile(r"@[A-Za-z0-9_]{2,}")

_TMDB_CACHE: dict[tuple[str, int | None], dict[str, Any] | None] = {}


def clear_tmdb_cache() -> None:
    _TMDB_CACHE.clear()


def clean_release_title(
    file_name: str, extra_words: list[str] | None = None
) -> str:
    """Strip channel mentions, promo brackets, URLs, and custom clutter from a filename."""
    base = re.sub(r"\.[a-z0-9]{2,5}$", "", file_name, flags=re.I)
    if extra_words:
        for word in extra_words:
            w = word.strip()
            if w:
                base = re.sub(re.escape(w), " ", base, flags=re.I)
    base = _BRACKET_PROMO_RE.sub(" ", base)
    base = _PROMO_PREFIX_RE.sub("", base)
    base = _MENTION_RE.sub(" ", base)
    base = re.sub(r"[._]+", " ", base)
    base = re.sub(r"\s+", " ", base).strip(" -_|:•~")
    return base or file_name


def extract_tmdb_query(
    file_name: str, extra_words: list[str] | None = None
) -> tuple[str, int | None]:
    """Extract clean (title, year) from a release filename for TMDB search."""
    base = clean_release_title(file_name, extra_words=extra_words)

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
    file_name: str, api_key: str, extra_words: list[str] | None = None
) -> dict[str, Any] | None:
    """Fetch poster, rating, and overview from TMDB with in-memory caching."""
    if not api_key or not api_key.strip():
        return None

    title, year = extract_tmdb_query(file_name, extra_words=extra_words)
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
