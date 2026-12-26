from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field, model_validator


FileCategory = Literal[
    "video", "document", "archive", "audio", "image", "app", "direct_link", "adult", "other"
]
ChannelRole = Literal["index_source", "force_join", "both"]


class FileOut(BaseModel):
    short_id: str
    chat_id: int
    message_id: int
    channel_title: str | None = None
    channel_username: str | None = None
    file_name: str
    file_size: int = 0
    mime_type: str | None = None
    category: FileCategory = "other"
    caption: str | None = None
    message_date: datetime
    indexed_at: datetime
    hidden: bool = False
    clicks: int = 0
    bot_link: str = ""
    channel_link: str = ""


class ChannelIn(BaseModel):
    chat_id: int
    title: str = ""
    username: str | None = None
    invite_link: str | None = None
    role: ChannelRole = "index_source"
    is_adult: bool = False
    show_channel_link: bool = True
    show_on_homepage: bool = True
    show_in_search: bool = True
    protect_content: bool = False

    @model_validator(mode="after")
    def validate_channel_links(self) -> "ChannelIn":
        if self.invite_link:
            if not self.invite_link.startswith(("https://", "http://", "tg://")):
                raise ValueError("invite_link must start with https://, http://, or tg://")
        if self.role in ("force_join", "both") and not (
            (self.invite_link and self.invite_link.strip())
            or (self.username and self.username.strip())
        ):
            raise ValueError(
                "force_join channels must provide either invite_link or username"
            )
        return self


class ChannelUpdateIn(BaseModel):
    title: str | None = None
    username: str | None = None
    invite_link: str | None = None
    role: ChannelRole | None = None
    is_adult: bool | None = None
    show_channel_link: bool | None = None
    show_on_homepage: bool | None = None
    show_in_search: bool | None = None
    protect_content: bool | None = None


class BackfillIn(BaseModel):
    chat_id: int
    end_msg_id: int = Field(gt=0)
    start_msg_id: int = Field(default=1, ge=1)

    @model_validator(mode="after")
    def validate_range(self) -> "BackfillIn":
        if self.start_msg_id > self.end_msg_id:
            raise ValueError("start_msg_id must be <= end_msg_id")
        return self


class MainShortenerIn(BaseModel):
    url: str = Field(min_length=1, max_length=300)
    api_key: str = Field(min_length=1, max_length=200)


class SettingsUpdateIn(BaseModel):
    auto_delete_seconds: int | None = Field(default=None, ge=0, le=86400)
    premium_auto_delete_seconds: int | None = Field(default=None, ge=0, le=604800)
    request_group_auto_delete_seconds: int | None = Field(default=None, ge=0, le=86400)
    rate_limit_seconds: int | None = Field(default=None, ge=0, le=300)
    site_title: str | None = Field(default=None, min_length=1, max_length=80)
    site_subtitle: str | None = Field(default=None, max_length=200)
    welcome_message: str | None = Field(default=None, max_length=1500)
    web_url: str | None = Field(default=None, max_length=300)
    request_group_url: str | None = Field(default=None, max_length=300)
    premium_channel_enabled: bool | None = None
    premium_url: str | None = Field(default=None, max_length=300)
    tmdb_api_key: str | None = Field(default=None, max_length=120)
    log_channel_id: int | None = None
    digest_chat_id: int | None = None
    digest_enabled: bool | None = None
    digest_auto_delete_hours: int | None = Field(default=None, ge=0, le=168)
    digest_delete_previous: bool | None = None
    digest_use_poster: bool | None = None
    digest_clickable_links: bool | None = None
    digest_show_request_btn: bool | None = None
    shortener_enabled: bool | None = None
    shortener_url: str | None = Field(default=None, max_length=300)
    shortener_api_key: str | None = Field(default=None, max_length=200)
    full_season_enabled: bool | None = None
    full_season_vip_only: bool | None = None
    stream_enabled: bool | None = None
    maintenance_mode: bool | None = None
    maintenance_message: str | None = Field(default=None, max_length=500)
    ad_banner_enabled: bool | None = None
    ad_banner_text: str | None = Field(default=None, max_length=300)
    ad_banner_image_url: str | None = Field(default=None, max_length=500)
    ad_banner_link: str | None = Field(default=None, max_length=500)
    popup_ad_enabled: bool | None = None
    popup_ad_title: str | None = Field(default=None, max_length=120)
    popup_ad_text: str | None = Field(default=None, max_length=400)
    popup_ad_image_url: str | None = Field(default=None, max_length=500)
    popup_ad_link: str | None = Field(default=None, max_length=500)
    adult_verifier_enabled: bool | None = None
    adult_bot_verifier_enabled: bool | None = None
    adult_protect_content: bool | None = None
    adult_unlock_hours: int | None = Field(default=None, ge=1, le=168)
    adult_backup_pin: str | None = Field(default=None, max_length=32)
    main_bot_verifier_enabled: bool | None = None
    main_unlock_hours: int | None = Field(default=None, ge=1, le=720)
    main_shorteners: list[MainShortenerIn] | None = None
    bot_notice_enabled: bool | None = None
    bot_notice_text: str | None = Field(default=None, max_length=1000)
    skip_duplicates: bool | None = None
    verify_min_seconds: int | None = Field(default=None, ge=0, le=120)
    autopost_enabled: bool | None = None
    autopost_chat_id: int | None = None
    clean_words: str | None = Field(default=None, max_length=1000)
    hidden_categories: list[str] | None = None


class FileUpdateIn(BaseModel):
    hidden: bool | None = None
    pinned: bool | None = None
    poster_url: str | None = Field(default=None, max_length=500)
    file_name: str | None = Field(default=None, min_length=1, max_length=255)
    category: FileCategory | None = None


class VerificationGrantIn(BaseModel):
    user_id: int
    bot_kind: Literal["main", "adult"] = "main"
    hours: int = Field(default=12, ge=1, le=720)


class ConfigImportIn(BaseModel):
    settings: dict[str, Any] | None = None
    channels: list[dict[str, Any]] | None = None


class BulkDeleteIn(BaseModel):
    short_ids: list[str] = Field(..., min_length=1, max_length=500)


class PremiumUserIn(BaseModel):
    user_id: int
    days: int = Field(ge=1, le=3650)
    note: str = Field(default="", max_length=120)


class BroadcastIn(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)


class RedeemCodeCreateIn(BaseModel):
    days: int = Field(default=30, ge=1, le=3650)
    count: int = Field(default=1, ge=1, le=50)
    note: str = Field(default="", max_length=120)


class BanUserIn(BaseModel):
    user_id: int
    reason: str = Field(default="", max_length=200)


class AdultStartVerifyIn(BaseModel):
    return_url: str = Field(..., min_length=1, max_length=500)


class AdultVerifyIn(BaseModel):
    token: str | None = Field(default=None, max_length=120)
    pin: str | None = Field(default=None, max_length=64)
