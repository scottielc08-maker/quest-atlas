from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import AfterValidator, BaseModel, Field, StringConstraints


def _as_utc(value: datetime | None) -> datetime | None:
    # Mongo returns naive UTC datetimes; mark them UTC so the browser never reads them as local time.
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


UtcDatetime = Annotated[datetime, AfterValidator(_as_utc)]


Priority = Literal["low", "medium", "high", "critical"]
MissionStatus = Literal["active", "pending", "completed"]
BuiltInIcon = Literal["heart", "star", "house", "food", "flame", "zap", "shield", "car", "book", "compass", "trophy", "crosshair", "money", "disco", "person", "appointment", "eye"]
# A built-in glyph, or custom letters written as "txt:AB" (1–3 characters).
IconName = BuiltInIcon | Annotated[str, StringConstraints(pattern=r"^txt:[\w&!?#+.]{1,3}$")]
ReminderInterval = Literal["at_deadline", "15m", "1h", "6h", "1d", "3d", "1w"]
ScheduleType = Literal["single", "recurring", "multiple"]
Channel = Literal["email", "push"]


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=32)
    color: str = Field(default="#ff2a85", pattern=r"^#[0-9a-fA-F]{6}$")
    icon: IconName = "star"
    custom_icon: str | None = Field(default=None, max_length=2_000_000)
    # Friend user ids who must never see this item (item-level "Hide from friends").
    hidden_from: list[str] = Field(default_factory=list, max_length=500)


class Category(CategoryCreate):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    created_at: UtcDatetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CategoryPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=32)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    icon: IconName | None = None
    custom_icon: str | None = Field(default=None, max_length=2_000_000)
    hidden_from: list[str] | None = Field(default=None, max_length=500)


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
    end_date: UtcDatetime | None = None
    all_day: bool = False
    timezone: str = Field(default="UTC", max_length=64)
    schedule_type: ScheduleType = "single"
    recurrence_freq: Literal["weekly", "monthly"] | None = None
    recurrence_weekdays: list[int] = Field(default_factory=list)  # 0 = Monday
    recurrence_month_days: list[int] = Field(default_factory=list)
    extra_dates: list[UtcDatetime] = Field(default_factory=list, max_length=60)
    profile_id: str | None = None
    place_id: str | None = None
    include_in_upcoming: bool = True
    is_deadline: bool = False  # a "due by" date: a regular mission, not an event
    reminder_channels: list[Channel] = Field(default_factory=list)
    reminder_intervals: list[ReminderInterval] = Field(default_factory=list)
    cost: float | None = Field(default=None, ge=0, le=1_000_000)
    poster_image: str | None = None
    # Friend user ids who must never see this item (item-level "Hide from friends").
    hidden_from: list[str] = Field(default_factory=list, max_length=500)
    # A mission photo (compressed data URL). Stored on the document but never sent in mission lists — fetch via /missions/{id}/photo.
    photo: str | None = Field(default=None, max_length=3_000_000, exclude=True)
    # The user's current position, used only to bias address lookup toward their area; never stored.
    near_latitude: float | None = Field(default=None, ge=-90, le=90, exclude=True)
    near_longitude: float | None = Field(default=None, ge=-180, le=180, exclude=True)


class Mission(MissionCreate):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    # Computed on read, never stored.
    next_occurrence: UtcDatetime | None = None
    is_event: bool = False
    has_photo: bool = False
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
    end_date: UtcDatetime | None = None
    all_day: bool | None = None
    timezone: str | None = Field(default=None, max_length=64)
    schedule_type: ScheduleType | None = None
    recurrence_freq: Literal["weekly", "monthly"] | None = None
    recurrence_weekdays: list[int] | None = None
    recurrence_month_days: list[int] | None = None
    extra_dates: list[UtcDatetime] | None = Field(default=None, max_length=60)
    profile_id: str | None = None
    place_id: str | None = None
    include_in_upcoming: bool | None = None
    is_deadline: bool | None = None
    reminder_channels: list[Channel] | None = None
    reminder_intervals: list[ReminderInterval] | None = None
    cost: float | None = Field(default=None, ge=0, le=1_000_000)
    poster_image: str | None = None
    hidden_from: list[str] | None = Field(default=None, max_length=500)
    photo: str | None = Field(default=None, max_length=3_000_000, exclude=True)  # "" removes the photo
    near_latitude: float | None = Field(default=None, ge=-90, le=90, exclude=True)
    near_longitude: float | None = Field(default=None, ge=-180, le=180, exclude=True)


class MissionPhoto(BaseModel):
    photo: str


class Notification(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    mission_id: str
    share_id: str | None = None  # set for friend-share alerts; tapping opens Accept/Deny
    title: str
    message: str
    level: Literal["warning", "urgent", "overdue"] = "warning"
    delivery_channel: Literal["in_app", "email", "push"] = "in_app"
    reminder_interval: ReminderInterval | None = None
    occurrence: UtcDatetime | None = None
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
    date: str = ""  # YYYY-MM-DD as printed on the poster
    start_time: str = ""  # HH:MM 24h local
    end_time: str = ""
    due_date: UtcDatetime | None = None
    confidence: float = Field(default=0, ge=0, le=1)

class CalendarEntry(BaseModel):
    mission_id: str
    title: str
    at: UtcDatetime
    end: UtcDatetime | None = None
    all_day: bool = False
    is_deadline: bool = False
    category_id: str | None = None
    priority: str = "medium"
