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


async def _fetch_anilist_metadata(
    title: str, year: int | None = None
) -> dict[str, Any] | None:
    """Fallback lookup via AniList GraphQL API (no key required) for Anime titles."""
    gql = """
    query ($search: String) {
      Media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
        title { english romaji }
        averageScore
        description(asHtml: false)
        seasonYear
        coverImage { extraLarge large }
        bannerImage
      }
    }
    """
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.post(
                "https://graphql.anilist.co",
                json={"query": gql, "variables": {"search": title}},
            )
            if resp.status_code != 200:
                return None
            media = ((resp.json() or {}).get("data") or {}).get("Media")
            if not media:
                return None
            if year and media.get("seasonYear") and abs(int(media["seasonYear"]) - year) > 2:
                return None
            t_obj = media.get("title") or {}
            cover = media.get("coverImage") or {}
            raw_desc = re.sub(r"<[^>]+>", "", media.get("description") or "").strip()
            score = media.get("averageScore")
            return {
                "tmdb_title": t_obj.get("english") or t_obj.get("romaji"),
                "tmdb_rating": round(float(score) / 10.0, 1) if score else None,
                "tmdb_overview": raw_desc[:400] or None,
                "poster_url": cover.get("extraLarge") or cover.get("large"),
                "backdrop_url": media.get("bannerImage"),
            }
    except Exception as exc:
        logger.debug("AniList lookup failed for %s: %s", title, exc)
        return None


async def fetch_tmdb_metadata(
    file_name: str, api_key: str, extra_words: list[str] | None = None
) -> dict[str, Any] | None:
    """Fetch poster, rating, and overview from TMDB (with AniList anime fallback)."""
    title, year = extract_tmdb_query(file_name, extra_words=extra_words)
    cache_key = (title.lower(), year)
    if cache_key in _TMDB_CACHE:
        return _TMDB_CACHE[cache_key]

    try:
        if api_key and api_key.strip():
            async with httpx.AsyncClient(timeout=4.0) as client:
                params: dict[str, Any] = {
                    "api_key": api_key.strip(),
                    "query": title,
                    "include_adult": "false",
                }
                resp = await client.get(
                    "https://api.themoviedb.org/3/search/multi", params=params
                )
                if resp.status_code == 200:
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

                    if picked:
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

        ani = await _fetch_anilist_metadata(title, year=year)
        _TMDB_CACHE[cache_key] = ani
        return ani
    except Exception as exc:
        logger.debug("TMDB/AniList lookup failed for %s: %s", title, exc)
        return None
