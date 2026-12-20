from datetime import datetime, timezone
from types import SimpleNamespace

from app.extractor import (
    build_channel_link,
    categorize_file,
    extract_file_metadata,
    parse_telegram_link,
)


def test_channel_links_public_and_private():
    assert build_channel_link(-1001234567890, 42, None) == "https://t.me/c/1234567890/42"
    assert build_channel_link(-1001234567890, 42, "my_channel") == "https://t.me/my_channel/42"


def test_parse_telegram_link():
    assert parse_telegram_link("https://t.me/c/1234567890/99") == (-1001234567890, 99)
    assert parse_telegram_link("https://t.me/public_chan/55") == ("public_chan", 55)
    assert parse_telegram_link("invalid") is None


def test_categorize_file():
    assert categorize_file("movie.mkv", "video/x-matroska") == "video"
    assert categorize_file("installer.apk", "application/vnd.android.package-archive") == "app"
    assert categorize_file("notes.pdf", "application/pdf") == "document"
    assert categorize_file("pack.7z", "application/x-7z-compressed") == "archive"
    assert categorize_file("track.flac", "audio/flac") == "audio"


def test_extract_file_metadata_document_and_empty():
    msg = SimpleNamespace(
        id=101,
        empty=False,
        date=datetime(2026, 12, 20, tzinfo=timezone.utc),
        caption="Course zip",
        chat=SimpleNamespace(id=-100999, title="Vault", username=None),
        document=SimpleNamespace(
            file_id="fid_1",
            file_unique_id="uniq_1",
            file_name="archive.zip",
            file_size=2048,
            mime_type="application/zip",
        ),
        video=None,
        audio=None,
        animation=None,
        photo=None,
    )
    meta = extract_file_metadata(msg)
    assert meta is not None
    assert meta["category"] == "archive"
    assert meta["file_name"] == "archive.zip"
    assert meta["channel_title"] == "Vault"

    empty_msg = SimpleNamespace(
        id=102,
        empty=True,
        date=datetime(2026, 12, 20, tzinfo=timezone.utc),
        caption=None,
        chat=SimpleNamespace(id=-100999, title="Vault", username=None),
        document=None,
        video=None,
        audio=None,
        animation=None,
        photo=None,
    )
    assert extract_file_metadata(empty_msg) is None
