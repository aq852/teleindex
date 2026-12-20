import pytest

from app.tmdb import extract_tmdb_query, fetch_tmdb_metadata


def test_extract_tmdb_query():
    assert extract_tmdb_query("Oggarane.2014.1080p.AMZN.WEB-DL.mkv") == ("Oggarane", 2014)
    assert extract_tmdb_query("Mutiny (2026) 720p 10bit BluRay HEVC.mkv") == ("Mutiny", 2026)
    assert extract_tmdb_query("The Rookie S01 COMPLETE 720p AMZN.zip") == ("The Rookie", None)
    assert extract_tmdb_query("@The 4x Team The Suicide Squad 2021 1080p.mkv") == ("The Suicide Squad", 2021)
    assert extract_tmdb_query("@The 4x Team Ms Marvel S01 E06 720p.mkv") == ("Ms Marvel", None)
    assert extract_tmdb_query("4kHdHub - Pushpa 2 2024 1080p.mkv", extra_words=["4kHdHub"]) == ("Pushpa 2", 2024)


@pytest.mark.asyncio
async def test_fetch_tmdb_metadata_uses_cache_and_parses_result(monkeypatch):
    calls = 0

    class FakeResponse:
        status_code = 200

        def json(self):
            return {
                "results": [
                    {
                        "media_type": "movie",
                        "title": "Mutiny",
                        "release_date": "2026-06-01",
                        "vote_average": 7.5,
                        "overview": "Action thriller",
                        "poster_path": "/abc.jpg",
                        "backdrop_path": "/bg.jpg",
                    }
                ]
            }

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url, params=None):
            nonlocal calls
            calls += 1
            return FakeResponse()

    import httpx
    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)

    res1 = await fetch_tmdb_metadata("Mutiny (2026) 1080p.mkv", api_key="test-key")
    res2 = await fetch_tmdb_metadata("Mutiny (2026) 720p.mkv", api_key="test-key")
    assert res1 is not None
    assert res1["poster_url"] == "https://image.tmdb.org/t/p/w500/abc.jpg"
    assert res1["tmdb_rating"] == 7.5
    assert res2 == res1
    assert calls == 1  # cached!
