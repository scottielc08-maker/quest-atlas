import base64
import json
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Annotated

import httpx
from emergentintegrations.llm.chat import ImageContent, LlmChat, StreamDone, TextDelta, UserMessage
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pymongo import ReturnDocument

from clerk_auth import require_user
from lib.db import db
from lib.schedule import is_event, next_occurrence, occurrences
from models.missions import (
    CalendarEntry,
    Category,
    CategoryCreate,
    CategoryPatch,
    Mission,
    MissionCreate,
    MissionPatch,
    MissionPhoto,
    Notification,
    NotificationPatch,
    PosterExtraction,
)

router = APIRouter()
CurrentUser = Annotated[dict, Depends(require_user)]


def _without_id(document: dict | None) -> dict | None:
    if document is None:
        return None
    document.pop("_id", None)
    return document


def _mission_out(doc: dict) -> Mission:
    return Mission(**{**_without_id(doc), "next_occurrence": next_occurrence(doc), "is_event": is_event(doc)})


COMPUTED = {"next_occurrence", "is_event"}
NO_PHOTO = {"_id": 0, "photo": 0}


def _check_photo(photo: str | None) -> None:
    if photo and not re.match(r"^data:image/(jpeg|png|webp);base64,", photo):
        raise HTTPException(status_code=400, detail="Photo must be a JPEG, PNG or WebP image")


def _tidy_schedule(data: dict) -> None:
    if "recurrence_weekdays" in data and data["recurrence_weekdays"] is not None:
        data["recurrence_weekdays"] = sorted({d for d in data["recurrence_weekdays"] if 0 <= d <= 6})
    if "recurrence_month_days" in data and data["recurrence_month_days"] is not None:
        data["recurrence_month_days"] = sorted({d for d in data["recurrence_month_days"] if 1 <= d <= 31})


async def _check_links(data: dict, user_id: str) -> None:
    """Profile and saved place must belong to the user; a saved place supplies the pin."""
    if data.get("profile_id") and not await db.profiles.find_one({"id": data["profile_id"], "user_id": user_id}):
        raise HTTPException(status_code=400, detail="Profile not found")
    if data.get("place_id"):
        place = await db.places.find_one({"id": data["place_id"], "user_id": user_id}, {"_id": 0})
        if place is None:
            raise HTTPException(status_code=400, detail="Saved place not found")
        data["latitude"], data["longitude"] = place["latitude"], place["longitude"]
        data["location"] = data.get("location") or place.get("address") or place["name"]


async def _photon(client: httpx.AsyncClient, location: str, near: tuple[float, float] | None) -> tuple[float, float] | None:
    # Photon (OSM-based, fuzzy) handles "SE"/"Dr" abbreviations, postal codes and business names far better than Nominatim.
    params: dict = {"q": location, "limit": 1}
    if near:
        params.update({"lat": near[0], "lon": near[1]})
    response = await client.get("https://photon.komoot.io/api/", params=params, headers={"User-Agent": os.environ.get("NOMINATIM_USER_AGENT", "ViceQuest/1.0")})
    response.raise_for_status()
    features = response.json().get("features") or []
    if not features:
        return None
    longitude, latitude = features[0]["geometry"]["coordinates"][:2]
    return float(latitude), float(longitude)


async def _nominatim(client: httpx.AsyncClient, location: str, near: tuple[float, float] | None) -> tuple[float, float] | None:
    base = {"q": location, "format": "jsonv2", "limit": 1}
    attempts = []
    if near:
        lat, lon = near
        attempts.append({**base, "viewbox": f"{lon - 0.6},{lat + 0.6},{lon + 0.6},{lat - 0.6}", "bounded": 1})
    attempts.append(base)
    for params in attempts:
        response = await client.get("https://nominatim.openstreetmap.org/search", params=params, headers={"User-Agent": os.environ.get("NOMINATIM_USER_AGENT", "ViceQuest/1.0"), "Accept": "application/json"})
        response.raise_for_status()
        rows = response.json()
        if rows:
            return float(rows[0]["lat"]), float(rows[0]["lon"])
    return None


async def _geocode(location: str, near: tuple[float, float] | None = None) -> tuple[float, float] | None:
    normalized = " ".join(location.split()).lower()
    if not normalized:
        return None
    cache_key = f"v2|{normalized}|{round(near[0], 1)},{round(near[1], 1)}" if near else f"v2|{normalized}"
    cached = await db.geocode_cache.find_one({"query": cache_key}, {"_id": 0})
    if cached:
        return float(cached["latitude"]), float(cached["longitude"])
    async with httpx.AsyncClient(timeout=10) as client:
        for lookup in (_photon, _nominatim):
            try:
                point = await lookup(client, location, near)
            except (httpx.HTTPError, KeyError, TypeError, ValueError, IndexError):
                point = None
            if point:
                await db.geocode_cache.update_one({"query": cache_key}, {"$set": {"query": cache_key, "latitude": point[0], "longitude": point[1]}}, upsert=True)
                return point
    return None


def _near(latitude: float | None, longitude: float | None) -> tuple[float, float] | None:
    return (latitude, longitude) if latitude is not None and longitude is not None else None


async def _ensure_default_category(user_id: str) -> Category:
    existing = await db.categories.find_one({"user_id": user_id, "name": "General"}, {"_id": 0})
    if existing:
        return Category(**existing)
    category = Category(name="General", color="#ff2a85", icon="star", user_id=user_id)
    await db.categories.insert_one(category.model_dump())
    return category


@router.get("/categories", response_model=list[Category])
async def list_categories(user: CurrentUser):
    docs = await db.categories.find({"user_id": user["user_id"]}).sort("created_at", 1).to_list(100)
    return [Category(**_without_id(doc)) for doc in docs]


@router.post("/categories", response_model=Category)
async def create_category(body: CategoryCreate, user: CurrentUser):
    name = body.name.strip()
    if await db.categories.find_one({"user_id": user["user_id"], "name": name}):
        raise HTTPException(status_code=409, detail="Section already exists")
    category = Category(name=name, color=body.color, icon=body.icon, custom_icon=body.custom_icon, hidden_from=body.hidden_from, user_id=user["user_id"])
    await db.categories.insert_one(category.model_dump())
    return category


@router.patch("/categories/{category_id}", response_model=Category)
async def update_category(category_id: str, body: CategoryPatch, user: CurrentUser):
    changes = body.model_dump(exclude_unset=True)
    if "name" in changes:
        changes["name"] = changes["name"].strip()
    updated = await db.categories.find_one_and_update({"id": category_id, "user_id": user["user_id"]}, {"$set": changes}, projection=NO_PHOTO, return_document=ReturnDocument.AFTER)
    if updated is None:
        raise HTTPException(status_code=404, detail="Section not found")
    return Category(**updated)


@router.delete("/categories/{category_id}", status_code=204)
async def delete_category(category_id: str, user: CurrentUser):
    count = await db.categories.delete_one({"id": category_id, "user_id": user["user_id"]})
    if count.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Section not found")
    await db.missions.update_many({"category_id": category_id, "user_id": user["user_id"]}, {"$set": {"category_id": None}})


@router.get("/missions", response_model=list[Mission])
async def list_missions(user: CurrentUser):
    docs = await db.missions.find({"user_id": user["user_id"]}, NO_PHOTO).sort([("status", 1), ("due_date", 1)]).to_list(1000)
    # Backfill one missing pin per request (address lookups are rate-limited to ~1/sec).
    missing = next((doc for doc in docs if doc.get("location") and doc.get("latitude") is None and not doc.get("geocode_failed")), None)
    if missing:
        point = await _geocode(missing["location"])
        fields = {"latitude": point[0], "longitude": point[1]} if point else {"geocode_failed": True}
        await db.missions.update_one({"id": missing["id"]}, {"$set": fields})
        missing.update(fields)
    return [_mission_out(doc) for doc in docs]


@router.post("/missions", response_model=Mission)
async def create_mission(body: MissionCreate, user: CurrentUser):
    category = await _ensure_default_category(user["user_id"]) if not body.category_id else None
    if body.category_id:
        category_doc = await db.categories.find_one({"id": body.category_id, "user_id": user["user_id"]}, {"_id": 0})
        if category_doc is None:
            raise HTTPException(status_code=400, detail="Section not found")
        category = Category(**category_doc)
    data = body.model_dump(exclude=COMPUTED)
    data["category_id"] = category.id if category else None
    _tidy_schedule(data)
    await _check_links(data, user["user_id"])
    if body.location and (body.latitude is None or body.longitude is None):
        point = await _geocode(body.location, _near(body.near_latitude, body.near_longitude))
        if point:
            data["latitude"], data["longitude"] = point
    _check_photo(body.photo)
    mission = Mission(**data, user_id=user["user_id"], has_photo=bool(body.photo))
    stored = mission.model_dump(exclude=COMPUTED)
    await db.missions.insert_one({**stored, "photo": body.photo or None})
    return _mission_out(stored)


@router.patch("/missions/{mission_id}", response_model=Mission)
async def update_mission(mission_id: str, body: MissionPatch, user: CurrentUser):
    changes = body.model_dump(exclude_unset=True)
    if "photo" in body.model_fields_set:
        _check_photo(body.photo)
        changes["photo"] = body.photo or None
        changes["has_photo"] = bool(body.photo)
    _tidy_schedule(changes)
    await _check_links(changes, user["user_id"])
    if changes.get("category_id"):
        if await db.categories.find_one({"id": changes["category_id"], "user_id": user["user_id"]}) is None:
            raise HTTPException(status_code=400, detail="Section not found")
    if changes.get("location") and (changes.get("latitude") is None or changes.get("longitude") is None):
        point = await _geocode(changes["location"], _near(body.near_latitude, body.near_longitude))
        if point:
            changes["latitude"], changes["longitude"] = point
    if "latitude" in changes or "location" in changes:
        changes["geocode_failed"] = False
    changes["updated_at"] = datetime.now(timezone.utc)
    updated = await db.missions.find_one_and_update({"id": mission_id, "user_id": user["user_id"]}, {"$set": changes}, projection=NO_PHOTO, return_document=ReturnDocument.AFTER)
    if updated is None:
        raise HTTPException(status_code=404, detail="Mission not found")
    if any(key in changes for key in ("due_date", "end_date", "schedule_type", "recurrence_freq", "recurrence_weekdays", "recurrence_month_days", "extra_dates")):
        # Rescheduled: let every reminder fire again for the new dates.
        await db.notifications.delete_many({"user_id": user["user_id"], "mission_id": mission_id, "occurrence": {"$ne": None}})
    return _mission_out(updated)


@router.get("/calendar", response_model=list[CalendarEntry])
async def calendar(user: CurrentUser, start: datetime = Query(...), end: datetime = Query(...)):
    """Every event and deadline occurrence between start and end (at most ~13 months per request)."""
    return await calendar_entries({"user_id": user["user_id"]}, start, end)


async def calendar_entries(scope: dict, start: datetime, end: datetime) -> list[CalendarEntry]:
    """Event/deadline occurrences in [start, end) for missions matching `scope` (an owner + visibility predicate)."""
    start, end = (d if d.tzinfo else d.replace(tzinfo=timezone.utc) for d in (start, end))
    if end <= start or end - start > timedelta(days=400):
        raise HTTPException(status_code=400, detail="Pick a range of up to 13 months")
    docs = await db.missions.find({**scope, "status": {"$ne": "completed"}, "due_date": {"$ne": None}}, NO_PHOTO).to_list(2000)
    entries: list[CalendarEntry] = []
    for doc in docs:
        due, finish = doc.get("due_date"), doc.get("end_date")
        length = (finish - due) if finish and due and finish > due else None
        for at in occurrences(doc, start, end):
            entries.append(CalendarEntry(mission_id=doc["id"], title=doc["title"], at=at, end=at + length if length else None, all_day=bool(doc.get("all_day")), is_deadline=bool(doc.get("is_deadline")), category_id=doc.get("category_id"), priority=doc.get("priority", "medium")))
    return sorted(entries, key=lambda e: e.at)


@router.get("/missions/{mission_id}/photo", response_model=MissionPhoto)
async def get_mission_photo(mission_id: str, user: CurrentUser):
    doc = await db.missions.find_one({"id": mission_id, "user_id": user["user_id"]}, {"_id": 0, "photo": 1})
    if not doc or not doc.get("photo"):
        raise HTTPException(status_code=404, detail="No photo for this mission")
    return MissionPhoto(photo=doc["photo"])


@router.delete("/missions/{mission_id}", status_code=204)
async def delete_mission(mission_id: str, user: CurrentUser):
    result = await db.missions.delete_one({"id": mission_id, "user_id": user["user_id"]})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Mission not found")
    await db.notifications.delete_many({"mission_id": mission_id, "user_id": user["user_id"]})


@router.get("/geocode/reverse")
async def reverse_geocode(user: CurrentUser, latitude: float = Query(..., ge=-90, le=90), longitude: float = Query(..., ge=-180, le=180)):
    user_agent = os.environ.get("NOMINATIM_USER_AGENT", "ViceQuest/1.0 (+https://quest-atlas-6--41gqyfbz.preview.emergentagent.com)")
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get("https://nominatim.openstreetmap.org/reverse", params={"lat": latitude, "lon": longitude, "format": "jsonv2"}, headers={"User-Agent": user_agent, "Accept": "application/json"})
        response.raise_for_status()
        payload = response.json()
        return {"location": payload.get("display_name", f"{latitude:.5f}, {longitude:.5f}"), "latitude": latitude, "longitude": longitude}
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Location lookup is temporarily unavailable") from exc


@router.get("/notifications", response_model=list[Notification])
async def list_notifications(user: CurrentUser):
    docs = await db.notifications.find({"user_id": user["user_id"]}).sort("created_at", -1).to_list(50)
    return [Notification(**_without_id(doc)) for doc in docs]


@router.patch("/notifications/{notification_id}", response_model=Notification)
async def mark_notification(notification_id: str, body: NotificationPatch, user: CurrentUser):
    updated = await db.notifications.find_one_and_update({"id": notification_id, "user_id": user["user_id"]}, {"$set": body.model_dump()}, projection={"_id": 0}, return_document=ReturnDocument.AFTER)
    if updated is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    return Notification(**updated)


def _parse_json(text: str) -> dict:
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    candidate = fenced.group(1) if fenced else text[text.find("{") : text.rfind("}") + 1]
    if not candidate:
        raise ValueError("No JSON returned")
    return json.loads(candidate)


@router.post("/scanner/extract", response_model=PosterExtraction)
async def extract_poster(user: CurrentUser, image: UploadFile = File(...)):
    if image.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="Upload a JPG, PNG, or WEBP image")
    contents = await image.read()
    if not contents or len(contents) > 12_000_000:
        raise HTTPException(status_code=413, detail="Image must be between 1 byte and 12 MB")
    key = os.environ.get("EMERGENT_LLM_KEY", "")
    if not key:
        raise HTTPException(status_code=503, detail="Poster scanner is not configured yet")
    today = datetime.now(timezone.utc).strftime("%A %Y-%m-%d")
    prompt = (
        f"Today is {today}. Read this event poster/screenshot and return ONLY valid JSON with keys: "
        "title, description, location (venue name plus full street address if shown), event_type, "
        "date (YYYY-MM-DD exactly as printed; if the year is missing use the next future occurrence), "
        "start_time and end_time (24-hour HH:MM, local time exactly as printed - never convert timezones; "
        "a range like '12-8 PM' means 12:00 to 20:00, '7-11' for an evening event means 19:00 to 23:00; empty string if not shown), "
        "cost (number, entry/ticket price; 0 if 'free'; null if not shown), confidence (0-1). "
        "Read every line of small text carefully, including dates and times at the bottom. Never invent facts."
    )
    chat = LlmChat(api_key=key, session_id=f"poster-scan-{user['user_id']}-{datetime.now().timestamp()}", system_message=prompt).with_model("openai", "gpt-5.6-terra")
    image_content = ImageContent(image_base64=base64.b64encode(contents).decode("ascii"))
    output: list[str] = []
    async for event in chat.stream_message(UserMessage(text=prompt, file_contents=[image_content])):
        if isinstance(event, TextDelta):
            output.append(event.content)
        elif isinstance(event, StreamDone):
            break
    try:
        return PosterExtraction(**_parse_json("".join(output)))
    except (ValueError, json.JSONDecodeError, TypeError) as exc:
        raise HTTPException(status_code=502, detail="The poster could not be read. Try a clearer image.") from exc