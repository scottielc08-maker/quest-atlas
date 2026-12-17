import re
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from clerk_auth import require_user
from lib.db import db
from lib.friends import alert_from_friend
from models.extras import Profile
from models.missions import MissionCreate, Notification
from models.shares import IncomingShare, Share, ShareCreate, ShareMission, ShareRespond, ShareResult
from routers.missions import _geocode, _mission_out, create_mission

router = APIRouter()
CurrentUser = Annotated[dict, Depends(require_user)]
VERB = {"suggest": "suggested", "invite": "invited you to"}


async def _notify(recipient: str, sender: str, title: str, body: str, tag: str) -> None:
    """In-app notification plus push/email per the recipient's alert preference for this friend."""
    await db.notifications.insert_one(Notification(user_id=recipient, mission_id="", title=title, message=body, delivery_channel="in_app").model_dump())
    await alert_from_friend(recipient, sender, title, body, tag)


@router.post("/friends/{friend_id}/shares", response_model=Share)
async def send_share(friend_id: str, body: ShareCreate, user: CurrentUser):
    me = user["user_id"]
    mine = await db.friends.find_one({"id": friend_id, "user_id": me}, {"_id": 0})
    theirs = await db.friends.find_one({"user_id": mine["friend_user_id"], "friend_user_id": me}, {"_id": 0}) if mine else None
    if not mine or not theirs:
        raise HTTPException(status_code=404, detail="Friend not found")
    if not theirs.get("allow_missions"):
        raise HTTPException(status_code=403, detail=f"{mine['name']} isn't accepting missions from friends yet")
    if body.mission_id:
        doc = await db.missions.find_one({"id": body.mission_id, "user_id": me}, {"_id": 0, "photo": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Mission not found")
        m = _mission_out(doc)
        snapshot = ShareMission(title=m.title, description=m.description, location=m.location, latitude=m.latitude, longitude=m.longitude, due_date=m.next_occurrence or m.due_date, end_date=m.end_date, all_day=m.all_day, timezone=m.timezone, cost=m.cost, priority=m.priority)
    elif body.mission:
        snapshot = body.mission
    else:
        raise HTTPException(status_code=400, detail="Pick a mission to share")
    if snapshot.location and (snapshot.latitude is None or snapshot.longitude is None):
        point = await _geocode(snapshot.location, None)
        if point:
            snapshot.latitude, snapshot.longitude = point
    share = Share(sender_id=me, recipient_id=mine["friend_user_id"], kind=body.kind, appreciate=body.appreciate, message=body.message.strip(), mission=snapshot)
    await db.shares.insert_one(share.model_dump())
    sender_name = theirs["name"]  # how the recipient knows me
    await _notify(share.recipient_id, me, f"{sender_name} {VERB[share.kind]} {snapshot.title}", share.message or "Open ViceQuest to accept or deny it.", f"share-{share.id}")
    return share


@router.get("/shares/incoming", response_model=list[IncomingShare])
async def incoming_shares(user: CurrentUser):
    me = user["user_id"]
    shares = await db.shares.find({"recipient_id": me, "status": "pending"}, {"_id": 0}).sort("created_at", -1).to_list(200)
    links = {d["friend_user_id"]: d for d in await db.friends.find({"user_id": me, "friend_user_id": {"$in": [s["sender_id"] for s in shares]}}, {"_id": 0}).to_list(500)}
    # Shares from someone I've since unfriended are dropped.
    return [IncomingShare(id=s["id"], kind=s["kind"], appreciate=s["appreciate"], message=s["message"], mission=ShareMission(**s["mission"]), created_at=s["created_at"],
                          friend_id=links[s["sender_id"]]["id"], sender_name=links[s["sender_id"]]["name"], sender_color=links[s["sender_id"]]["color"], sender_icon=links[s["sender_id"]]["icon"])
            for s in shares if s["sender_id"] in links]


async def _pending(share_id: str, me: str) -> tuple[dict, dict]:
    share = await db.shares.find_one({"id": share_id, "recipient_id": me}, {"_id": 0})
    link = await db.friends.find_one({"user_id": me, "friend_user_id": share["sender_id"]}, {"_id": 0}) if share else None
    if not share or not link:
        raise HTTPException(status_code=404, detail="Shared mission not found")
    if share["status"] != "pending":
        raise HTTPException(status_code=409, detail="You've already answered this one")
    return share, link


@router.post("/shares/{share_id}/accept", response_model=ShareResult)
async def accept_share(share_id: str, body: ShareRespond, user: CurrentUser):
    me = user["user_id"]
    share, link = await _pending(share_id, me)
    # Claim it first so a double tap can't create two missions.
    claimed = await db.shares.update_one({"id": share_id, "status": "pending"}, {"$set": {"status": "accepted", "note": body.note.strip(), "responded_at": datetime.now(timezone.utc)}})
    if claimed.modified_count == 0:
        raise HTTPException(status_code=409, detail="You've already answered this one")
    snap = ShareMission(**share["mission"])
    profile_id = None
    if share["appreciate"]:
        profile = await db.profiles.find_one({"user_id": me, "name": {"$regex": f"^{re.escape(link['name'])}$", "$options": "i"}}, {"_id": 0})
        if not profile:
            profile = Profile(name=link["name"][:40], heart_color=link["color"], user_id=me).model_dump()
            await db.profiles.insert_one(dict(profile))
        profile_id = profile["id"]
    extra = f"{'Invited' if share['kind'] == 'invite' else 'Suggested'} by {link['name']}." + (f" “{share['message']}”" if share["message"] else "")
    description = f"{snap.description}\n\n{extra}".strip() if snap.description else extra
    try:
        mission = await create_mission(MissionCreate(**snap.model_dump(exclude={"description"}), description=description[:2000], category_id=body.category_id or None, profile_id=profile_id), user)
    except HTTPException:
        await db.shares.update_one({"id": share_id}, {"$set": {"status": "pending", "note": "", "responded_at": None}})
        raise
    await db.shares.update_one({"id": share_id}, {"$set": {"accepted_mission_id": mission.id}})
    sender_link = await db.friends.find_one({"user_id": share["sender_id"], "friend_user_id": me}, {"_id": 0, "name": 1})
    who = (sender_link or {}).get("name", "Your friend")
    await _notify(share["sender_id"], me, f"{who} accepted {snap.title}", body.note.strip() or "It's on their map now.", f"share-reply-{share_id}")
    return ShareResult(status="accepted", mission_id=mission.id)


@router.post("/shares/{share_id}/deny", response_model=ShareResult)
async def deny_share(share_id: str, body: ShareRespond, user: CurrentUser):
    me = user["user_id"]
    share, _ = await _pending(share_id, me)
    await db.shares.update_one({"id": share_id, "status": "pending"}, {"$set": {"status": "denied", "note": body.note.strip(), "responded_at": datetime.now(timezone.utc)}})
    sender_link = await db.friends.find_one({"user_id": share["sender_id"], "friend_user_id": me}, {"_id": 0, "name": 1})
    who = (sender_link or {}).get("name", "Your friend")
    await _notify(share["sender_id"], me, f"{who} passed on {share['mission']['title']}", body.note.strip() or "Maybe next time.", f"share-reply-{share_id}")
    return ShareResult(status="denied")
