from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field

from models.missions import IconName, Priority, UtcDatetime

ShareKind = Literal["suggest", "invite"]
ShareStatus = Literal["pending", "accepted", "denied"]


class ShareMission(BaseModel):
    """The mission/event details carried by a share (a snapshot, not a live link)."""
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    location: str = Field(default="", max_length=160)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    due_date: UtcDatetime | None = None
    end_date: UtcDatetime | None = None
    all_day: bool = False
    timezone: str = Field(default="UTC", max_length=64)
    cost: float | None = Field(default=None, ge=0, le=1_000_000)
    priority: Priority = "medium"


class ShareCreate(BaseModel):
    kind: ShareKind = "suggest"
    # Adds "+❤ <sender> will appreciate this" to the recipient's copy when accepted.
    appreciate: bool = False
    # Share one of my existing missions…
    mission_id: str | None = None
    # …or send a brand-new one (e.g. from the + on a friend's map).
    mission: ShareMission | None = None
    message: str = Field(default="", max_length=300)
    # Same id on every copy of a group invite, so replies can be shown together.
    group_id: str | None = Field(default=None, max_length=64)


class Share(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid4()))
    sender_id: str
    recipient_id: str
    kind: ShareKind
    appreciate: bool = False
    message: str = ""
    mission: ShareMission
    status: ShareStatus = "pending"
    note: str = ""  # recipient's reply note
    accepted_mission_id: str | None = None
    group_id: str | None = None
    source_mission_id: str | None = None
    reminded_at: UtcDatetime | None = None  # the one "still waiting" nudge
    created_at: UtcDatetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    responded_at: UtcDatetime | None = None


class IncomingShare(BaseModel):
    """A pending share as the recipient sees it, with the sender drawn in MY colours/icon for them."""
    id: str
    kind: ShareKind
    appreciate: bool
    message: str
    mission: ShareMission
    created_at: UtcDatetime
    friend_id: str
    sender_name: str
    sender_color: str
    sender_icon: IconName


class ShareRespond(BaseModel):
    note: str = Field(default="", max_length=500)
    category_id: str | None = None  # accept only; None -> General


class ShareResult(BaseModel):
    status: ShareStatus
    mission_id: str | None = None


class SentShare(BaseModel):
    """A share I sent, with the recipient drawn in MY colours/icon for them and their reply."""
    id: str
    group_id: str | None
    source_mission_id: str | None
    kind: ShareKind
    title: str
    status: ShareStatus
    note: str
    created_at: UtcDatetime
    responded_at: UtcDatetime | None
    friend_id: str | None
    recipient_name: str
    recipient_color: str
    recipient_icon: IconName
