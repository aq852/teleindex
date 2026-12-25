import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_PRIVATE_LINK_RE = re.compile(r"https?://t\.me/c/(\d+)/(\d+)")
_PUBLIC_LINK_RE = re.compile(r"https?://t\.me/([A-Za-z0-9_]{3,})/(\d+)")
_URL_RE = re.compile(r"https?://[^\s<>()\[\]\"']+")
_SIZE_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB)\b", re.I)
_QUALITY_RE = re.compile(r"\b(2160p|4k|uhd|1080p|720p|480p)\b", re.I)

_IGNORED_URL_HOSTS = {
    "t.me",
    "telegram.me",
    "youtube.com",
    "www.youtube.com",
    "youtu.be",
    "imdb.com",
    "www.imdb.com",
    "themoviedb.org",
    "www.themoviedb.org",
}

_HOST_LABELS = {
    "gdflix": "GDFlix",
    "hubcloud": "HubCloud",
    "hubdrive": "HubDrive",
    "hblinks": "HBLinks",
    "gdtot": "GDTot",
    "filepress": "FilePress",
    "pixeldrain": "Pixeldrain",
    "gofile": "GoFile",
    "buzzheavier": "Buzzheavier",
    "mediafire": "MediaFire",
    "mega.nz": "MEGA",
    "drive.google": "Google Drive",
    "googleusercontent": "Direct Google",
}

_EXT_MAP = {
    "video": {".mp4", ".mkv", ".avi", ".mov", ".webm", ".flv", ".m4v", ".ts"},
    "document": {".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".txt", ".md", ".epub", ".csv"},
    "archive": {".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz", ".iso"},
    "audio": {".mp3", ".flac", ".wav", ".aac", ".ogg", ".m4a", ".opus"},
    "image": {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".svg"},
    "app": {".apk", ".xapk", ".exe", ".msi", ".dmg", ".pkg", ".deb", ".appimage"},
}


def categorize_file(file_name: str, mime_type: str | None = None) -> str:
    """Categorize a file by extension first, then MIME type."""
    normalized = re.sub(r"\.\d{3}$", "", file_name)
    ext = Path(normalized).suffix.lower() or Path(file_name).suffix.lower()
    for category, exts in _EXT_MAP.items():
        if ext in exts:
            return category

    if mime_type:
        mime = mime_type.lower()
        if "android.package-archive" in mime or "x-msdownload" in mime:
            return "app"
        if mime.startswith("video/"):
            return "video"
        if mime.startswith("audio/"):
            return "audio"
        if mime.startswith("image/"):
            return "image"
        if any(tok in mime for tok in ("zip", "rar", "7z", "tar", "compressed")):
            return "archive"
        if any(tok in mime for tok in ("pdf", "document", "text/", "msword", "officedocument")):
            return "document"

    return "other"


def build_channel_link(chat_id: int, message_id: int, username: str | None) -> str:
    """Build a direct Telegram message link for public or private channels."""
    if username:
        return f"https://t.me/{username.lstrip('@')}/{message_id}"
    internal_id = str(chat_id)
    if internal_id.startswith("-100"):
        internal_id = internal_id[4:]
    elif internal_id.startswith("-"):
        internal_id = internal_id[1:]
    return f"https://t.me/c/{internal_id}/{message_id}"


def parse_telegram_link(link: str) -> tuple[str | int, int] | None:
    """Parse a Telegram message URL into (chat_id_or_username, message_id)."""
    text = link.strip()
    priv = _PRIVATE_LINK_RE.search(text)
    if priv:
        return int(f"-100{priv.group(1)}"), int(priv.group(2))
    pub = _PUBLIC_LINK_RE.search(text)
    if pub:
        return pub.group(1), int(pub.group(2))
    return None


_PROMO_LINK_RE = re.compile(r"(?:https?://\S+|t\.me/\S+|@[A-Za-z0-9_]{2,})", re.IGNORECASE)


def strip_promo_links(text: str | None) -> str | None:
    """Remove Telegram/URL promo links and mentions from captions or filenames."""
    if not text:
        return None
    cleaned_lines: list[str] = []
    for line in text.splitlines():
        cleaned = _PROMO_LINK_RE.sub("", line)
        cleaned = re.sub(r"[ \t]{2,}", " ", cleaned).strip(" \t|-•")
        if cleaned:
            cleaned_lines.append(cleaned)
    result = "\n".join(cleaned_lines).strip()
    return result or None


def extract_file_metadata(message: Any) -> dict[str, Any] | None:
    """Extract normalized media metadata from a Telegram message, or None if not indexable."""
    if not message or getattr(message, "empty", False):
        return None

    media = None
    default_name = None
    for attr, fallback_name in (
        ("document", "document"),
        ("video", "video.mp4"),
        ("audio", "audio.mp3"),
        ("animation", "animation.mp4"),
    ):
        candidate = getattr(message, attr, None)
        if candidate is not None:
            media = candidate
            default_name = fallback_name
            break

    if media is None:
        return _extract_direct_link_metadata(message)

    raw_file_name = getattr(media, "file_name", None) or default_name or f"file_{message.id}"
    file_name = strip_promo_links(raw_file_name) or raw_file_name
    cleaned_caption = strip_promo_links(getattr(message, "caption", None))
    mime_type = getattr(media, "mime_type", None)
    chat = getattr(message, "chat", None)
    msg_date = getattr(message, "date", None) or datetime.now(timezone.utc)
    if msg_date.tzinfo is None:
        msg_date = msg_date.astimezone(timezone.utc)
    else:
        msg_date = msg_date.astimezone(timezone.utc)

    thumbs = getattr(media, "thumbs", None) or []
    thumb_obj = thumbs[-1] if thumbs else getattr(media, "thumb", None)
    thumb_file_id = getattr(thumb_obj, "file_id", None) if thumb_obj else None

    return {
        "chat_id": getattr(chat, "id", 0),
        "message_id": message.id,
        "channel_title": getattr(chat, "title", None) or getattr(chat, "first_name", None),
        "channel_username": getattr(chat, "username", None),
        "file_id": getattr(media, "file_id", ""),
        "file_unique_id": getattr(media, "file_unique_id", ""),
        "thumb_file_id": thumb_file_id,
        "file_name": file_name,
        "file_size": getattr(media, "file_size", 0) or 0,
        "mime_type": mime_type,
        "category": categorize_file(file_name, mime_type),
        "caption": cleaned_caption,
        "message_date": msg_date,
    }


def _host_label(url: str) -> tuple[str, str]:
    host = re.sub(r"^https?://", "", url).split("/", 1)[0].lower()
    host = host.removeprefix("www.")
    for key, label in _HOST_LABELS.items():
        if key in host:
            return host, label
    base = host.split(".")[0] or "Download"
    return host, base.capitalize()


def _parse_size_bytes(size_str: str | None) -> int:
    if not size_str:
        return 0
    m = _SIZE_RE.search(size_str)
    if not m:
        return 0
    val = float(m.group(1))
    unit = m.group(2).upper()
    mult = {"KB": 1024, "MB": 1024**2, "GB": 1024**3, "TB": 1024**4}.get(unit, 1)
    return int(val * mult)


def _extract_audio_tags(text: str) -> list[str]:
    tags: list[str] = []
    if re.search(r"\bhindi\b", text, re.I):
        tags.append("Hindi")
    if re.search(r"\benglish\b", text, re.I):
        tags.append("English")
    if re.search(r"\bdual[\s.\-_]?audio\b", text, re.I):
        tags.append("Dual Audio")
    if re.search(r"\btamil\b", text, re.I):
        tags.append("Tamil")
    if re.search(r"\btelugu\b", text, re.I):
        tags.append("Telugu")
    return tags


def _extract_direct_link_metadata(message: Any) -> dict[str, Any] | None:
    """Extract direct-download links (GDFlix, HubCloud, HubDrive, etc.) from text/caption posts."""
    raw_text = (getattr(message, "text", None) or getattr(message, "caption", None) or "").strip()
    if not raw_text:
        return None

    candidates: list[tuple[str, str | None]] = []
    seen_urls: set[str] = set()

    # 1. Text-link entities (e.g. clickable "GDFLIX" button/text links in Telegram)
    entities = list(getattr(message, "entities", None) or []) + list(
        getattr(message, "caption_entities", None) or []
    )
    for ent in entities:
        ent_url = getattr(ent, "url", None)
        if ent_url and ent_url.startswith("http") and ent_url not in seen_urls:
            offset = getattr(ent, "offset", 0)
            length = getattr(ent, "length", 0)
            anchor = raw_text[offset : offset + length].strip() if length else None
            seen_urls.add(ent_url)
            candidates.append((ent_url, anchor))

    # 2. Plain URLs in message body
    for m in _URL_RE.finditer(raw_text):
        u = m.group(0).rstrip(".,;)")
        if u not in seen_urls:
            seen_urls.add(u)
            candidates.append((u, None))

    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    direct_links: list[dict[str, Any]] = []

    for url, anchor in candidates:
        host, default_label = _host_label(url)
        if host in _IGNORED_URL_HOSTS:
            continue

        # Walk backwards from the URL line until another URL is encountered to grab its closest size/quality
        ctx_lines: list[str] = []
        for idx, ln in enumerate(lines):
            if url in ln or (anchor and anchor in ln):
                for j in range(idx, max(-1, idx - 4), -1):
                    if j < idx and _URL_RE.search(lines[j]):
                        break
                    ctx_lines.append(lines[j])
                break
        ctx_lines.reverse()
        ctx_text = " ".join(ctx_lines) if ctx_lines else raw_text
        size_matches = list(_SIZE_RE.finditer(ctx_text))
        qual_matches = list(_QUALITY_RE.finditer(ctx_text))
        size_m = size_matches[-1] if size_matches else None
        qual_m = qual_matches[-1] if qual_matches else None
        size_str = f"{size_m.group(1)} {size_m.group(2).upper()}" if size_m else None
        qual_str = qual_m.group(1).upper() if qual_m else None
        if qual_str == "2160P":
            qual_str = "4K"

        ep_m = re.search(r"\bS(\d{1,2})[\s.\-_]*E(\d{1,3})\b|\bEp?\.?\s*(\d{1,3})\b", ctx_text, re.I)
        episode_tag: str | None = None
        if ep_m:
            if ep_m.group(1) and ep_m.group(2):
                episode_tag = f"S{int(ep_m.group(1)):02d}E{int(ep_m.group(2)):02d}"
            elif ep_m.group(3):
                episode_tag = f"E{int(ep_m.group(3)):02d}"

        label = anchor.lstrip("▸•► ").strip() if anchor and len(anchor) <= 28 else default_label
        if not label or label.startswith("http") or not re.search(r"[A-Za-z0-9]", label):
            label = default_label

        direct_links.append(
            {
                "label": label,
                "host": host,
                "url": url,
                "size": size_str,
                "quality": qual_str,
                "episode_tag": episode_tag,
            }
        )

    if not direct_links:
        return None

    # Pick cleanest release title line (prefer line with year/season/quality/mkv/zip, not bare URL or credit)
    title_line = ""
    for ln in lines:
        if ln.startswith("http") or ln.startswith("@") or ln.lower().startswith("audio -"):
            continue
        if re.search(r"\b(19|20)\d{2}\b|\bS\d{2}\b|1080p|720p|2160p|\.mkv|\.mp4|\.zip", ln, re.I):
            title_line = ln.lstrip("🔆🎬🎥 ").strip()
            break
    if not title_line:
        for ln in lines:
            if not ln.startswith("http") and not ln.startswith("@"):
                title_line = ln.lstrip("🔆🎬🎥 ").strip()
                break
    if not title_line:
        title_line = f"Direct Links Post #{message.id}"

    max_bytes = max((_parse_size_bytes(dl.get("size")) for dl in direct_links), default=0)
    qual_m = _QUALITY_RE.search(raw_text)
    quality = qual_m.group(1).upper() if qual_m else None
    if quality == "2160P":
        quality = "4K"

    chat = getattr(message, "chat", None)
    msg_date = getattr(message, "date", None) or datetime.now(timezone.utc)
    msg_date = msg_date.astimezone(timezone.utc) if msg_date.tzinfo else msg_date.replace(tzinfo=timezone.utc)

    return {
        "chat_id": getattr(chat, "id", 0),
        "message_id": message.id,
        "channel_title": getattr(chat, "title", None) or getattr(chat, "first_name", None),
        "channel_username": getattr(chat, "username", None),
        "file_id": "",
        "file_unique_id": f"direct_{getattr(chat, 'id', 0)}_{message.id}",
        "file_name": title_line[:240],
        "file_size": max_bytes,
        "mime_type": "text/x-direct-links",
        "category": "direct_link",
        "caption": raw_text[:1500],
        "direct_links": direct_links,
        "quality": quality,
        "audio_tags": _extract_audio_tags(raw_text),
        "message_date": msg_date,
    }
