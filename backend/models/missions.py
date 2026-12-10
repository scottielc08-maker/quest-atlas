from datetime import datetime
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field


Priority = Literal["low", "medium", "high", "critical"]
MissionStatus = Literal["active", "pending", "completed"]


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=32)
    color: str = Field(default="#ff2a85", pattern=r"^#[0-9a-fA-F]{6}$")


class Category(CategoryCreate):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    created_at: datetime = Field(default_factory=lambda: datetime.utcnow())


class MissionCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    category_id: str
    location: str = Field(default="Unknown sector", max_length=160)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    map_x: float = Field(default=50, ge=5, le=95)
    map_y: float = Field(default=50, ge=5, le=95)
    priority: Priority = "medium"
    status: MissionStatus = "active"
    due_date: datetime | None = None
    poster_image: str | None = None


class Mission(MissionCreate):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    created_at: datetime = Field(default_factory=lambda: datetime.utcnow())
    updated_at: datetime = Field(default_factory=lambda: datetime.utcnow())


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
    due_date: datetime | None = None
    poster_image: str | None = None


class Notification(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid4()))
    user_id: str
    mission_id: str
    title: str
    message: str
    level: Literal["warning", "urgent", "overdue"] = "warning"
    created_at: datetime = Field(default_factory=lambda: datetime.utcnow())
    read: bool = False


class NotificationPatch(BaseModel):
    read: bool = True


class PosterExtraction(BaseModel):
    title: str = ""
    description: str = ""
    location: str = ""
    event_type: str = ""
    due_date: datetime | None = None
    confidence: float = Field(default=0, ge=0, le=1)
