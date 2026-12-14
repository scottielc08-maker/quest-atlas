import hashlib
import os
import random
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pymongo import ReturnDocument

from clerk_auth import require_user
from lib.db import db
from lib.push import send_push
from models.extras import Place, PlaceCreate, PlacePatch, Profile, ProfileCreate, ProfilePatch, PushConfig, PushSubscriptionIn, Stat, StatCreate, StatPatch

router = APIRouter()
CurrentUser = Annotated[dict, Depends(require_user)]
DEFAULT_STATS = [("Strength", "heart", "#e9a6c4"), ("Focus", "eye", "#b79cff")]


def _clean(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


async def _patch(collection, item_id: str, user_id: str, changes: dict, label: str) -> dict:
    updated = await collection.find_one_and_update({"id": item_id, "user_id": user_id}, {"$set": changes}, projection={"_id": 0}, return_document=ReturnDocument.AFTER)
    if updated is None:
        raise HTTPException(status_code=404, detail=f"{label} not found")
    return updated


async def _delete(collection, item_id: str, user_id: str, label: str) -> None:
    if (await collection.delete_one({"id": item_id, "user_id": user_id})).deleted_count == 0:
        raise HTTPException(status_code=404, detail=f"{label} not found")


# --- Profiles ("Sam will appreciate this") ---
@router.get("/profiles", response_model=list[Profile])
async def list_profiles(user: CurrentUser):
    return [Profile(**_clean(d)) for d in await db.profiles.find({"user_id": user["user_id"]}).sort("created_at", 1).to_list(100)]


@router.post("/profiles", response_model=Profile)
async def create_profile(body: ProfileCreate, user: CurrentUser):
    profile = Profile(**body.model_dump(), user_id=user["user_id"])
    await db.profiles.insert_one(profile.model_dump())
    return profile


@router.patch("/profiles/{profile_id}", response_model=Profile)
async def update_profile(profile_id: str, body: ProfilePatch, user: CurrentUser):
    return Profile(**await _patch(db.profiles, profile_id, user["user_id"], body.model_dump(exclude_unset=True), "Profile"))


@router.delete("/profiles/{profile_id}", status_code=204)
async def delete_profile(profile_id: str, user: CurrentUser):
    await _delete(db.profiles, profile_id, user["user_id"], "Profile")
    await db.missions.update_many({"user_id": user["user_id"], "profile_id": profile_id}, {"$set": {"profile_id": None}})


# --- Saved places ---
@router.get("/places", response_model=list[Place])
async def list_places(user: CurrentUser):
    return [Place(**_clean(d)) for d in await db.places.find({"user_id": user["user_id"]}).sort("created_at", 1).to_list(300)]


@router.post("/places", response_model=Place)
async def create_place(body: PlaceCreate, user: CurrentUser):
    place = Place(**body.model_dump(), user_id=user["user_id"])
    await db.places.insert_one(place.model_dump())
    return place


@router.patch("/places/{place_id}", response_model=Place)
async def update_place(place_id: str, body: PlacePatch, user: CurrentUser):
    return Place(**await _patch(db.places, place_id, user["user_id"], body.model_dump(exclude_unset=True), "Place"))


@router.delete("/places/{place_id}", status_code=204)
async def delete_place(place_id: str, user: CurrentUser):
    await _delete(db.places, place_id, user["user_id"], "Place")
    await db.missions.update_many({"user_id": user["user_id"], "place_id": place_id}, {"$set": {"place_id": None}})


# --- Stats: completions level you up; each level needs a random 5-8 completions ---
def _with_level(doc: dict) -> tuple[Stat, bool]:
    thresholds, changed = list(doc.get("thresholds") or []), False
    remaining, level = doc.get("completions", 0), 1
    while True:
        if len(thresholds) < level:
            thresholds.append(random.randint(5, 8))
            changed = True
        if remaining < thresholds[level - 1]:
            break
        remaining -= thresholds[level - 1]
        level += 1
    doc["thresholds"] = thresholds
    return Stat(**{**_clean(doc), "level": level, "progress": remaining, "needed": thresholds[level - 1]}), changed


WEEK = timedelta(days=7)


async def _stat_out(doc: dict) -> Stat:
    # Lose one progress point for every full week with nothing logged.
    since = doc.get("last_activity_at") or doc.get("created_at")
    if since is not None:
        since = since.replace(tzinfo=timezone.utc) if since.tzinfo is None else since
        weeks = int((datetime.now(timezone.utc) - since) / WEEK)
        if weeks > 0:
            doc["completions"] = max(0, doc.get("completions", 0) - weeks)
            doc["last_activity_at"] = since + weeks * WEEK
            await db.stats.update_one({"id": doc["id"]}, {"$set": {"completions": doc["completions"], "last_activity_at": doc["last_activity_at"]}})
    stat, changed = _with_level(doc)
    if changed:
        await db.stats.update_one({"id": stat.id}, {"$set": {"thresholds": stat.thresholds}})
    return stat


@router.get("/stats", response_model=list[Stat])
async def list_stats(user: CurrentUser):
    docs = await db.stats.find({"user_id": user["user_id"]}).sort("created_at", 1).to_list(100)
    if not docs and not await db.stat_seeded.find_one({"user_id": user["user_id"]}):
        await db.stat_seeded.insert_one({"user_id": user["user_id"]})
        for name, icon, color in DEFAULT_STATS:
            await db.stats.insert_one(Stat(name=name, icon=icon, color=color, timer_minutes=30 if name == "Strength" else 25, user_id=user["user_id"]).model_dump(exclude={"level", "progress", "needed"}))
        docs = await db.stats.find({"user_id": user["user_id"]}).sort("created_at", 1).to_list(100)
    return [await _stat_out(d) for d in docs]


@router.post("/stats", response_model=Stat)
async def create_stat(body: StatCreate, user: CurrentUser):
    stat = Stat(**body.model_dump(), user_id=user["user_id"])
    await db.stats.insert_one(stat.model_dump(exclude={"level", "progress", "needed"}))
    return await _stat_out(stat.model_dump())


@router.patch("/stats/{stat_id}", response_model=Stat)
async def update_stat(stat_id: str, body: StatPatch, user: CurrentUser):
    return await _stat_out(await _patch(db.stats, stat_id, user["user_id"], body.model_dump(exclude_unset=True), "Stat"))


@router.delete("/stats/{stat_id}", status_code=204)
async def delete_stat(stat_id: str, user: CurrentUser):
    await _delete(db.stats, stat_id, user["user_id"], "Stat")


async def _stat_doc(stat_id: str, user_id: str) -> dict:
    doc = await db.stats.find_one({"id": stat_id, "user_id": user_id}, {"_id": 0})
    if doc is None:
        raise HTTPException(status_code=404, detail="Stat not found")
    return doc


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


@router.post("/stats/{stat_id}/start", response_model=Stat)
async def start_stat_timer(stat_id: str, user: CurrentUser):
    """Start, or resume a paused timer from where it stopped."""
    doc = await _stat_doc(stat_id, user["user_id"])
    elapsed = doc["timer_minutes"] * 60 - doc["paused_remaining"] if doc.get("paused_remaining") is not None else 0
    started = datetime.now(timezone.utc) - timedelta(seconds=max(0, elapsed))
    return await _stat_out(await _patch(db.stats, stat_id, user["user_id"], {"timer_started_at": started, "paused_remaining": None}, "Stat"))


@router.post("/stats/{stat_id}/pause", response_model=Stat)
async def pause_stat_timer(stat_id: str, user: CurrentUser):
    doc = await _stat_doc(stat_id, user["user_id"])
    if not doc.get("timer_started_at"):
        raise HTTPException(status_code=409, detail="Timer isn't running")
    left = doc["timer_minutes"] * 60 - (datetime.now(timezone.utc) - _aware(doc["timer_started_at"])).total_seconds()
    return await _stat_out(await _patch(db.stats, stat_id, user["user_id"], {"timer_started_at": None, "paused_remaining": max(1, int(left))}, "Stat"))


@router.post("/stats/{stat_id}/cancel", response_model=Stat)
async def cancel_stat_timer(stat_id: str, user: CurrentUser):
    return await _stat_out(await _patch(db.stats, stat_id, user["user_id"], {"timer_started_at": None, "paused_remaining": None}, "Stat"))


@router.post("/stats/{stat_id}/complete", response_model=Stat)
async def complete_stat(stat_id: str, user: CurrentUser):
    """Log one completion. A running timer must have run out; with no timer running, it logs straight away."""
    doc = await _stat_doc(stat_id, user["user_id"])
    now = datetime.now(timezone.utc)
    match: dict = {"id": stat_id, "user_id": user["user_id"]}
    started = doc.get("timer_started_at")
    if started is not None:
        if (now - _aware(started)).total_seconds() < doc["timer_minutes"] * 60 - 2:
            raise HTTPException(status_code=409, detail="The timer hasn't run out yet")
        match["timer_started_at"] = started  # atomic: only the first caller for this timer session counts
    updated = await db.stats.find_one_and_update(match, {"$inc": {"completions": 1}, "$set": {"timer_started_at": None, "paused_remaining": None, "last_activity_at": now}}, projection={"_id": 0}, return_document=ReturnDocument.AFTER)
    if updated is None:
        raise HTTPException(status_code=409, detail="Already logged")
    await db.stat_logs.insert_one({"stat_id": stat_id, "user_id": user["user_id"], "completed_at": now})
    return await _stat_out(updated)


# --- Phone notifications (Web Push) ---
@router.get("/push/config", response_model=PushConfig)
async def push_config(user: CurrentUser):
    subscribed = await db.push_subscriptions.find_one({"user_id": user["user_id"]}) is not None
    return PushConfig(public_key=os.environ.get("VAPID_PUBLIC_KEY", ""), subscribed=subscribed)


@router.post("/push/subscriptions", response_model=PushConfig)
async def save_push_subscription(body: PushSubscriptionIn, user: CurrentUser):
    sub_id = hashlib.sha256(body.endpoint.encode()).hexdigest()
    now = datetime.now(timezone.utc)
    await db.push_subscriptions.update_one({"id": sub_id}, {"$set": {"id": sub_id, "user_id": user["user_id"], "endpoint": body.endpoint, "keys": body.keys.model_dump(), "last_seen_at": now}, "$setOnInsert": {"created_at": now}}, upsert=True)
    return PushConfig(public_key=os.environ.get("VAPID_PUBLIC_KEY", ""), subscribed=True)


@router.post("/push/test")
async def push_test(user: CurrentUser):
    sent = await send_push(user["user_id"], "ViceQuest", "yo, notifications are working. you're all set 👊", "vq-test")
    return {"sent": sent}
