from datetime import datetime, timezone
from uuid import uuid4

from pydantic import BaseModel, Field

from models.missions import IconName, UtcDatetime

HEX = r"^#[0-9a-fA-F]{6}$"


def _id() -> str:
    return str(uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class ProfileCreate(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    heart_color: str = Field(default="#ff2a85", pattern=HEX)


class Profile(ProfileCreate):
    id: str = Field(default_factory=_id)
    user_id: str
    created_at: UtcDatetime = Field(default_factory=_now)


class ProfilePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=40)
    heart_color: str | None = Field(default=None, pattern=HEX)


class PlaceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    address: str = Field(default="", max_length=200)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    color: str = Field(default="#ffffff", pattern=HEX)
    # Friend user ids who must never see this item (item-level "Hide from friends").
    hidden_from: list[str] = Field(default_factory=list, max_length=500)


class PlacePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    color: str | None = Field(default=None, pattern=HEX)
    hidden_from: list[str] | None = Field(default=None, max_length=500)


class Place(PlaceCreate):
    id: str = Field(default_factory=_id)
    user_id: str
    created_at: UtcDatetime = Field(default_factory=_now)


class StatCreate(BaseModel):
    name: str = Field(min_length=1, max_length=32)
    icon: IconName = "star"
    color: str = Field(default="#a78bfa", pattern=HEX)
    timer_minutes: int = Field(default=0, ge=0, le=600)


class StatPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=32)
    icon: IconName | None = None
    color: str | None = Field(default=None, pattern=HEX)
    timer_minutes: int | None = Field(default=None, ge=0, le=600)


class Stat(StatCreate):
    id: str = Field(default_factory=_id)
    user_id: str
    completions: int = 0
    thresholds: list[int] = Field(default_factory=list)
    timer_started_at: UtcDatetime | None = None
    paused_remaining: int | None = None  # seconds left when the timer was paused
    last_activity_at: UtcDatetime | None = None
    created_at: UtcDatetime = Field(default_factory=_now)
    # Computed on read.
    level: int = 1
    progress: int = 0
    needed: int = 5


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=1, max_length=200)
    auth: str = Field(min_length=1, max_length=100)


class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000, pattern=r"^https://")
    keys: PushKeys


class PushConfig(BaseModel):
    public_key: str
    subscribed: bool = False
