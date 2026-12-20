from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


FileCategory = Literal[
    "video", "document", "archive", "audio", "image", "app", "other"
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


class BackfillIn(BaseModel):
    chat_id: int
    end_msg_id: int = Field(gt=0)
    start_msg_id: int = Field(default=1, ge=1)


class SettingsUpdateIn(BaseModel):
    auto_delete_seconds: int | None = Field(default=None, ge=0, le=86400)
    site_title: str | None = Field(default=None, min_length=1, max_length=80)
    site_subtitle: str | None = Field(default=None, max_length=200)


class FileUpdateIn(BaseModel):
    hidden: bool | None = None
    file_name: str | None = Field(default=None, min_length=1, max_length=255)
