import random
import secrets
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pymongo import ReturnDocument

from clerk_auth import require_user
from lib.db import db
from lib.push import send_push
from models.friends import INVITE_LIFETIME, Friend, FriendInvite, FriendPatch, InviteAccept, InviteCreate
from models.missions import Notification

router = APIRouter()
CurrentUser = Annotated[dict, Depends(require_user)]
FRIEND_COLORS = ["#7cc4ff", "#ff7ab0", "#7fd6c2", "#b79cff", "#ffb35c", "#facc15", "#10b981", "#00c2d1"]


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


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
    return Friend(**updated)


@router.delete("/friends/{friend_id}", status_code=204)
async def remove_friend(friend_id: str, user: CurrentUser):
    link = await db.friends.find_one({"id": friend_id, "user_id": user["user_id"]}, {"_id": 0})
    if not link:
        raise HTTPException(status_code=404, detail="Friend not found")
    # Unfriending is mutual: remove both directions of the link.
    await db.friends.delete_many({"$or": [{"user_id": user["user_id"], "friend_user_id": link["friend_user_id"]}, {"user_id": link["friend_user_id"], "friend_user_id": user["user_id"]}]})
