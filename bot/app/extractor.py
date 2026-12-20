import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_PRIVATE_LINK_RE = re.compile(r"https?://t\.me/c/(\d+)/(\d+)")
_PUBLIC_LINK_RE = re.compile(r"https?://t\.me/([A-Za-z0-9_]{3,})/(\d+)")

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
    ext = Path(file_name).suffix.lower()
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
        return None

    file_name = getattr(media, "file_name", None) or default_name or f"file_{message.id}"
    mime_type = getattr(media, "mime_type", None)
    chat = getattr(message, "chat", None)
    msg_date = getattr(message, "date", None) or datetime.now(timezone.utc)
    if msg_date.tzinfo is None:
        msg_date = msg_date.astimezone(timezone.utc)
    else:
        msg_date = msg_date.astimezone(timezone.utc)

    return {
        "chat_id": getattr(chat, "id", 0),
        "message_id": message.id,
        "channel_title": getattr(chat, "title", None) or getattr(chat, "first_name", None),
        "channel_username": getattr(chat, "username", None),
        "file_id": getattr(media, "file_id", ""),
        "file_unique_id": getattr(media, "file_unique_id", ""),
        "file_name": file_name,
        "file_size": getattr(media, "file_size", 0) or 0,
        "mime_type": mime_type,
        "category": categorize_file(file_name, mime_type),
        "caption": getattr(message, "caption", None),
        "message_date": msg_date,
    }
