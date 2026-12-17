from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field

from models.extras import Place
from models.missions import Category, IconName, Mission, UtcDatetime

HEX = r"^#[0-9a-fA-F]{6}$"
AlertPref = Literal["push", "email", "both", "none"]


def _now() -> datetime:
    return datetime.now(timezone.utc)


class FriendSettings(BaseModel):
    """How I see a friend, and what I let them see / send. Every privacy switch starts off."""
    name: str = Field(min_length=1, max_length=40)
    color: str = Field(default="#7cc4ff", pattern=HEX)
    icon: IconName = "person"
    allow_map: bool = False
    allow_location: bool = False
    allow_calendar: bool = False
    allow_missions: bool = False
    alert: AlertPref = "push"


class Friend(FriendSettings):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    friend_user_id: str
    setup_done: bool = False
    created_at: UtcDatetime = Field(default_factory=_now)


class FriendPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=40)
    color: str | None = Field(default=None, pattern=HEX)
    icon: IconName | None = None
    allow_map: bool | None = None
    allow_location: bool | None = None
    allow_calendar: bool | None = None
    allow_missions: bool | None = None
    alert: AlertPref | None = None
    setup_done: bool | None = None


class InviteCreate(BaseModel):
    display_name: str = Field(default="A friend", min_length=1, max_length=40)


class FriendInvite(BaseModel):
    token: str
    expires_at: UtcDatetime


class InviteAccept(BaseModel):
    display_name: str = Field(default="A friend", min_length=1, max_length=40)


INVITE_LIFETIME = timedelta(days=7)


class LocationIn(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy: float | None = Field(default=None, ge=0, le=100_000)


class LocationStatus(BaseModel):
    """Whether my position is being shared with at least one friend."""
    sharing: bool
    updated_at: UtcDatetime | None = None


class FriendLocation(BaseModel):
    friend_id: str  # my friend-link id, so the UI can open their profile
    name: str
    color: str
    icon: IconName
    latitude: float
    longitude: float
    accuracy: float | None = None
    updated_at: UtcDatetime


LOCATION_MAX_AGE = timedelta(hours=12)


class FriendView(BaseModel):
    """A friend's page as I'm allowed to see it. Lists are already filtered by their toggles and hide-from lists."""
    friend: Friend  # my link to them (my name/colour/icon for them)
    can_map: bool
    can_calendar: bool
    can_send: bool = False  # they accept missions/events from me
    categories: list[Category] = Field(default_factory=list)
    missions: list[Mission] = Field(default_factory=list)
    places: list[Place] = Field(default_factory=list)
