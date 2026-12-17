import random
import secrets
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pymongo import ReturnDocument

from clerk_auth import require_user
from lib.db import db
from lib.push import send_push
from models.friends import INVITE_LIFETIME, LOCATION_MAX_AGE, Friend, FriendInvite, FriendLocation, FriendPatch, InviteAccept, InviteCreate, LocationIn, LocationStatus
from models.missions import Notification

router = APIRouter()
CurrentUser = Annotated[dict, Depends(require_user)]
FRIEND_COLORS = ["#7cc4ff", "#ff7ab0", "#7fd6c2", "#b79cff", "#ffb35c", "#facc15", "#10b981", "#00c2d1"]


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


async def _sharing_with_anyone(user_id: str) -> bool:
    return await db.friends.count_documents({"user_id": user_id, "allow_location": True}, limit=1) > 0


async def _forget_location_if_unshared(user_id: str) -> None:
    """Privacy: once I share with nobody, my last position is deleted rather than kept around."""
    if not await _sharing_with_anyone(user_id):
        await db.locations.delete_one({"user_id": user_id})


@router.get("/location", response_model=LocationStatus)
async def my_location_status(user: CurrentUser):
    doc = await db.locations.find_one({"user_id": user["user_id"]}, {"_id": 0, "updated_at": 1})
    return LocationStatus(sharing=await _sharing_with_anyone(user["user_id"]), updated_at=(doc or {}).get("updated_at"))


@router.put("/location", response_model=LocationStatus)
async def update_my_location(body: LocationIn, user: CurrentUser):
    """Store my latest position — only while at least one friend is allowed to see it."""
    if not await _sharing_with_anyone(user["user_id"]):
        await db.locations.delete_one({"user_id": user["user_id"]})
        return LocationStatus(sharing=False)
    now = datetime.now(timezone.utc)
    await db.locations.update_one({"user_id": user["user_id"]}, {"$set": {**body.model_dump(), "user_id": user["user_id"], "updated_at": now}}, upsert=True)
    return LocationStatus(sharing=True, updated_at=now)


@router.delete("/location", status_code=204)
async def clear_my_location(user: CurrentUser):
    await db.locations.delete_one({"user_id": user["user_id"]})


@router.get("/friends/locations", response_model=list[FriendLocation])
async def friend_locations(user: CurrentUser):
    """Positions of friends who have allowed ME to see their live location (their link to me has allow_location)."""
    me = user["user_id"]
    allowing = await db.friends.find({"friend_user_id": me, "allow_location": True}, {"_id": 0, "user_id": 1}).to_list(500)
    owner_ids = [d["user_id"] for d in allowing]
    if not owner_ids:
        return []
    since = datetime.now(timezone.utc) - LOCATION_MAX_AGE
    positions = {d["user_id"]: d for d in await db.locations.find({"user_id": {"$in": owner_ids}, "updated_at": {"$gte": since}}, {"_id": 0}).to_list(500)}
    links = await db.friends.find({"user_id": me, "friend_user_id": {"$in": list(positions)}}, {"_id": 0}).to_list(500)
    return [FriendLocation(friend_id=link["id"], name=link["name"], color=link["color"], icon=link["icon"], **{k: positions[link["friend_user_id"]][k] for k in ("latitude", "longitude", "accuracy", "updated_at")}) for link in links]


@router.get("/friends", response_model=list[Friend])
async def list_friends(user: CurrentUser):
    return [Friend(**d) for d in await db.friends.find({"user_id": user["user_id"]}, {"_id": 0}).sort("created_at", 1).to_list(500)]


@router.post("/friends/invites", response_model=FriendInvite)
async def create_invite(body: InviteCreate, user: CurrentUser):
    invite = {"token": secrets.token_urlsafe(16), "user_id": user["user_id"], "display_name": body.display_name.strip(), "created_at": datetime.now(timezone.utc), "expires_at": datetime.now(timezone.utc) + INVITE_LIFETIME}
    await db.friend_invites.insert_one(invite)
    return FriendInvite(token=invite["token"], expires_at=invite["expires_at"])


@router.post("/friends/invites/{token}/accept", response_model=Friend)
async def accept_invite(token: str, body: InviteAccept, user: CurrentUser):
    invite = await db.friend_invites.find_one({"token": token}, {"_id": 0})
    if not invite or _as_utc(invite["expires_at"]) < datetime.now(timezone.utc):
        raise HTTPException(status_code=404, detail="This invite link has expired or doesn't exist")
    me, them = user["user_id"], invite["user_id"]
    if me == them:
        raise HTTPException(status_code=400, detail="That's your own invite link — send it to a friend")
    existing = await db.friends.find_one({"user_id": me, "friend_user_id": them}, {"_id": 0})
    if existing:
        return Friend(**existing)
    mine = Friend(user_id=me, friend_user_id=them, name=invite["display_name"], color=random.choice(FRIEND_COLORS))
    theirs = Friend(user_id=them, friend_user_id=me, name=body.display_name.strip(), color=random.choice(FRIEND_COLORS))
    await db.friends.insert_one(mine.model_dump())
    await db.friends.update_one({"user_id": them, "friend_user_id": me}, {"$setOnInsert": theirs.model_dump()}, upsert=True)
    message = f"{theirs.name} accepted your invite — set up how you share with them."
    await db.notifications.insert_one(Notification(user_id=them, mission_id="", title="New friend", message=message, delivery_channel="in_app").model_dump())
    await send_push(them, "New friend on ViceQuest", message, f"friend-{me}")
    return mine


@router.patch("/friends/{friend_id}", response_model=Friend)
async def update_friend(friend_id: str, body: FriendPatch, user: CurrentUser):
    changes = body.model_dump(exclude_unset=True)
    if "name" in changes and changes["name"]:
        changes["name"] = changes["name"].strip()
    updated = await db.friends.find_one_and_update({"id": friend_id, "user_id": user["user_id"]}, {"$set": changes}, projection={"_id": 0}, return_document=ReturnDocument.AFTER)
    if updated is None:
        raise HTTPException(status_code=404, detail="Friend not found")
    if changes.get("allow_location") is False:
        await _forget_location_if_unshared(user["user_id"])
    return Friend(**updated)


@router.delete("/friends/{friend_id}", status_code=204)
async def remove_friend(friend_id: str, user: CurrentUser):
    link = await db.friends.find_one({"id": friend_id, "user_id": user["user_id"]}, {"_id": 0})
    if not link:
        raise HTTPException(status_code=404, detail="Friend not found")
    # Unfriending is mutual: remove both directions of the link.
    await db.friends.delete_many({"$or": [{"user_id": user["user_id"], "friend_user_id": link["friend_user_id"]}, {"user_id": link["friend_user_id"], "friend_user_id": user["user_id"]}]})
    await _forget_location_if_unshared(user["user_id"])
    await _forget_location_if_unshared(link["friend_user_id"])
