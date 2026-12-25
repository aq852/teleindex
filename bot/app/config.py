from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    BOT_TOKEN: str = ""
    ADULT_BOT_TOKEN: str = ""
    API_ID: int = 0
    API_HASH: str = ""
    MONGO_URI: str = "mongodb://localhost:27017"
    MONGO_URIS: str = ""
    MONGO_MAX_MB: int = 450
    MONGO_DB: str = "teleindex"
    ADMIN_IDS: str = ""
    ADMIN_API_KEY: str = ""
    ALLOWED_ORIGINS: str = "*"
    PORT: int = 8000
    SESSION_NAME: str = "teleindex_bot"
    TMDB_API_KEY: str = ""
    WEB_URL: str = ""
    MAX_DIRECT_MB: int = 50
    MAX_STREAM_MB: int = 20

    @property
    def admin_id_set(self) -> set[int]:
        if not self.ADMIN_IDS.strip():
            return set()
        return {
            int(item.strip())
            for item in self.ADMIN_IDS.split(",")
            if item.strip().lstrip("-").isdigit()
        }

    @property
    def allowed_origins_list(self) -> list[str]:
        if not self.ALLOWED_ORIGINS.strip():
            return ["*"]
        return [item.strip() for item in self.ALLOWED_ORIGINS.split(",") if item.strip()]

    @property
    def all_mongo_uris(self) -> list[str]:
        uris: list[str] = []
        for raw in [self.MONGO_URI, *self.MONGO_URIS.split(",")]:
            cleaned = raw.strip()
            if cleaned and cleaned not in uris:
                uris.append(cleaned)
        return uris or ["mongodb://localhost:27017"]


@lru_cache
def get_settings() -> Settings:
    return Settings()
