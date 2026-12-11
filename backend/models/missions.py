from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import AfterValidator, BaseModel, Field


def _as_utc(value: datetime | None) -> datetime | None:
    # Mongo returns naive UTC datetimes; mark them UTC so the browser never reads them as local time.
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


UtcDatetime = Annotated[datetime, AfterValidator(_as_utc)]


Priority = Literal["low", "medium", "high", "critical"]
MissionStatus = Literal["active", "pending", "completed"]
IconName = Literal["heart", "star", "house", "food", "flame", "zap", "shield", "car", "book", "compass", "trophy", "crosshair"]
ReminderInterval = Literal["at_deadline", "15m", "1h", "6h", "1d", "3d", "1w"]


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=32)
    color: str = Field(default="#ff2a85", pattern=r"^#[0-9a-fA-F]{6}$")
    icon: IconName = "star"
    custom_icon: str | None = Field(default=None, max_length=2_000_000)


class Category(CategoryCreate):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    created_at: UtcDatetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CategoryPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=32)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    icon: IconName | None = None
    custom_icon: str | None = Field(default=None, max_length=2_000_000)


class MissionCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    category_id: str | None = None
    location: str = Field(default="", max_length=160)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    map_x: float = Field(default=50, ge=5, le=95)
    map_y: float = Field(default=50, ge=5, le=95)
    priority: Priority = "medium"
    status: MissionStatus = "active"
    due_date: UtcDatetime | None = None
    reminder_channels: list[Literal["email"]] = Field(default_factory=list)
    reminder_intervals: list[ReminderInterval] = Field(default_factory=list)
    cost: float | None = Field(default=None, ge=0, le=1_000_000)
    poster_image: str | None = None
    # The user's current position, used only to bias address lookup toward their area; never stored.
    near_latitude: float | None = Field(default=None, ge=-90, le=90, exclude=True)
    near_longitude: float | None = Field(default=None, ge=-180, le=180, exclude=True)


class Mission(MissionCreate):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    created_at: UtcDatetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: UtcDatetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class MissionPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    category_id: str | None = None
    location: str | None = Field(default=None, max_length=160)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    map_x: float | None = Field(default=None, ge=5, le=95)
    map_y: float | None = Field(default=None, ge=5, le=95)
    priority: Priority | None = None
    status: MissionStatus | None = None
    due_date: UtcDatetime | None = None
    reminder_channels: list[Literal["email"]] | None = None
    reminder_intervals: list[ReminderInterval] | None = None
    cost: float | None = Field(default=None, ge=0, le=1_000_000)
    poster_image: str | None = None
    near_latitude: float | None = Field(default=None, ge=-90, le=90, exclude=True)
    near_longitude: float | None = Field(default=None, ge=-180, le=180, exclude=True)


class Notification(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    mission_id: str
    title: str
    message: str
    level: Literal["warning", "urgent", "overdue"] = "warning"
    delivery_channel: Literal["in_app", "email"] = "in_app"
    reminder_interval: ReminderInterval | None = None
    created_at: UtcDatetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    read: bool = False


class NotificationPatch(BaseModel):
    read: bool = True


class PosterExtraction(BaseModel):
    title: str = ""
    description: str = ""
    location: str = ""
    event_type: str = ""
    cost: float | None = None
    due_date: UtcDatetime | None = None
    confidence: float = Field(default=0, ge=0, le=1)