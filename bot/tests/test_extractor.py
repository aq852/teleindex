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


def test_extract_direct_link_posts():
    post_text = (
        "There's blood in the water.\n"
        "Mutiny (2026) 1080p BluRay x265 HEVC 10bit [Hindi AMZN DDP 2.0 + English DDP 7.1 Atmos] ESubs (r00t-Qiro).mkv - [4.74 GB]\n"
        "https://gdflix.dev/file/JfPsNmMKikHyWjJ\n"
        "Audio - 4kHdHub"
    )
    msg = SimpleNamespace(
        id=201,
        empty=False,
        date=datetime(2026, 12, 20, tzinfo=timezone.utc),
        text=post_text,
        caption=None,
        entities=[],
        caption_entities=[],
        chat=SimpleNamespace(id=-100999, title="Direct links", username=None),
        document=None,
        video=None,
        audio=None,
        animation=None,
        photo=None,
    )
    meta = extract_file_metadata(msg)
    assert meta is not None
    assert meta["category"] == "direct_link"
    assert meta["file_name"].startswith("Mutiny (2026) 1080p")
    assert meta["quality"] == "1080P"
    assert "Hindi" in meta["audio_tags"]
    assert len(meta["direct_links"]) == 1
    assert meta["direct_links"][0]["label"] == "GDFlix"
    assert meta["direct_links"][0]["size"] == "4.74 GB"
    assert meta["direct_links"][0]["url"] == "https://gdflix.dev/file/JfPsNmMKikHyWjJ"

    multi_post = (
        "The Rookie S01 COMPLETE 720p 10bit AMZN WEBRip HEVC x265 [AMZN Hindi DDP5.1 + English AAC2.0] [5.51 GB]\n"
        "https://hubcloud.mov/drive/1wqdkfaf8z8uu14\n"
        "The Rookie S01 COMPLETE 1080p 10bit AMZN WEBRip HEVC x265 [22.21 GB]\n"
        "https://hubcloud.mov/drive/euedludndobzxee"
    )
    msg2 = SimpleNamespace(
        id=202,
        empty=False,
        date=datetime(2026, 12, 20, tzinfo=timezone.utc),
        text=multi_post,
        caption=None,
        entities=[],
        caption_entities=[],
        chat=SimpleNamespace(id=-100999, title="Direct links", username=None),
        document=None,
        video=None,
        audio=None,
        animation=None,
        photo=None,
    )
    meta2 = extract_file_metadata(msg2)
    assert meta2 is not None
    assert len(meta2["direct_links"]) == 2
    assert meta2["direct_links"][0]["size"] == "5.51 GB"
    assert meta2["direct_links"][1]["size"] == "22.21 GB"


def test_extract_video_thumbnail_file_id():
    msg = SimpleNamespace(
        id=301,
        empty=False,
        date=datetime(2026, 12, 20, tzinfo=timezone.utc),
        caption=None,
        chat=SimpleNamespace(id=-100999, title="18+ Vault", username=None),
        document=None,
        video=SimpleNamespace(
            file_id="vid_123",
            file_unique_id="uvid_123",
            file_name="Clip.mp4",
            file_size=123456,
            mime_type="video/mp4",
            thumbs=[
                SimpleNamespace(file_id="thumb_small"),
                SimpleNamespace(file_id="thumb_large"),
            ],
        ),
        audio=None,
        animation=None,
        photo=None,
    )
    meta = extract_file_metadata(msg)
    assert meta is not None
    assert meta["thumb_file_id"] == "thumb_large"
