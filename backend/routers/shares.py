import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from clerk_auth import require_user
from lib.db import db
from lib.friends import alert_from_friend
from lib.schedule import local_label
from models.extras import Profile
from models.missions import MissionCreate, Notification
from models.shares import IncomingShare, SentShare, Share, ShareCreate, ShareMission, ShareRespond, ShareResult
from routers.missions import _geocode, _mission_out, create_mission

logger = logging.getLogger(__name__)
router = APIRouter()
CurrentUser = Annotated[dict, Depends(require_user)]
def _thing(mission: dict | ShareMission) -> str:
    """A share with a date is an event, otherwise a mission (matches how the app labels them)."""
    due = mission.get("due_date") if isinstance(mission, dict) else mission.due_date
    return "event" if due else "mission"


def _incoming_text(sender: str, kind: str, mission: ShareMission, message: str) -> tuple[str, str]:
    thing = _thing(mission)
    article = "an" if thing == "event" else "a"
    headline = f"{sender} invited you to {article} {thing}: {mission.title}" if kind == "invite" else f"{sender} suggested {article} {thing}: {mission.title}"
    return headline, (f"“{message}” — " if message else "") + "Open ViceQuest to accept or deny it."


def _reply_text(who: str, status: str, mission: dict, note: str) -> tuple[str, str]:
    """e.g. Dale denied your mission: Look for apartments. 'sorry, I'm busy until Monday'"""
    thing = _thing(mission)
    title = f"{who} {status} your {thing}"
    body = f"{who} {status} your {thing}: {mission['title']}." + (f" '{note}'" if note else "")
    return title, body


async def _notify(recipient: str, sender: str, title: str, body: str, tag: str, url: str = "/", share_id: str | None = None) -> None:
    """In-app notification always; push and/or email per the recipient's alert preference for this friend."""
    await db.notifications.insert_one(Notification(user_id=recipient, mission_id="", share_id=share_id, title=title, message=body, delivery_channel="in_app").model_dump())
    try:
        await alert_from_friend(recipient, sender, title, body, tag, url)
    except Exception as exc:  # an alert failure must never undo the share or the reply
        logger.warning("Friend alert failed: %s", exc)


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
    share = Share(sender_id=me, recipient_id=mine["friend_user_id"], kind=body.kind, appreciate=body.appreciate, message=body.message.strip(), mission=snapshot, group_id=body.group_id, source_mission_id=body.mission_id)
    await db.shares.insert_one(share.model_dump())
    sender_name = theirs["name"]  # how the recipient knows me
    title, body_text = _incoming_text(sender_name, share.kind, snapshot, share.message)
    await _notify(share.recipient_id, me, title, body_text, f"share-{share.id}", f"/?share={share.id}", share.id)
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
    await _notify(share["sender_id"], me, *_reply_text(who, "accepted", share["mission"], body.note.strip()), f"share-reply-{share_id}", "/?shares=sent")
    return ShareResult(status="accepted", mission_id=mission.id)


@router.post("/shares/{share_id}/deny", response_model=ShareResult)
async def deny_share(share_id: str, body: ShareRespond, user: CurrentUser):
    me = user["user_id"]
    share, _ = await _pending(share_id, me)
    await db.shares.update_one({"id": share_id, "status": "pending"}, {"$set": {"status": "denied", "note": body.note.strip(), "responded_at": datetime.now(timezone.utc)}})
    sender_link = await db.friends.find_one({"user_id": share["sender_id"], "friend_user_id": me}, {"_id": 0, "name": 1})
    who = (sender_link or {}).get("name", "Your friend")
    await _notify(share["sender_id"], me, *_reply_text(who, "denied", share["mission"], body.note.strip()), f"share-reply-{share_id}", "/?shares=sent")
    return ShareResult(status="denied")


@router.get("/shares/sent", response_model=list[SentShare])
async def sent_shares(user: CurrentUser):
    """Everything I've shared (newest first) with each friend's reply — grouped invites share a group_id."""
    me = user["user_id"]
    shares = await db.shares.find({"sender_id": me}, {"_id": 0}).sort("created_at", -1).to_list(300)
    links = {d["friend_user_id"]: d for d in await db.friends.find({"user_id": me, "friend_user_id": {"$in": list({s["recipient_id"] for s in shares})}}, {"_id": 0}).to_list(500)}
    out = []
    for s in shares:
        link = links.get(s["recipient_id"])
        out.append(SentShare(id=s["id"], group_id=s.get("group_id"), source_mission_id=s.get("source_mission_id"), kind=s["kind"], title=s["mission"]["title"], status=s["status"], note=s.get("note", ""),
                             created_at=s["created_at"], responded_at=s.get("responded_at"), friend_id=link["id"] if link else None,
                             recipient_name=link["name"] if link else "Former friend", recipient_color=link["color"] if link else "#64748b", recipient_icon=link["icon"] if link else "person"))
    return out


async def remind_unanswered_invites() -> int:
    """Cron: once per invite, nudge a friend who hasn't answered when the event is less than a day away.

    Idempotent: `reminded_at` is claimed atomically before sending, so overlapping ticks never double-send.
    """
    now = datetime.now(timezone.utc)
    sent = 0
    due = await db.shares.find({"kind": "invite", "status": "pending", "reminded_at": None,
                                "mission.due_date": {"$gt": now, "$lte": now + timedelta(hours=24)},
                                "created_at": {"$lte": now - timedelta(hours=1)}}, {"_id": 0}).to_list(500)
    for share in due:
        claimed = await db.shares.update_one({"id": share["id"], "reminded_at": None, "status": "pending"}, {"$set": {"reminded_at": now}})
        if claimed.modified_count == 0:
            continue
        link = await db.friends.find_one({"user_id": share["recipient_id"], "friend_user_id": share["sender_id"]}, {"_id": 0, "name": 1})
        if not link:
            continue  # unfriended since; nothing to remind
        mission = share["mission"]
        when_date, when_time = local_label(mission["due_date"], mission.get("timezone"), mission.get("all_day", False))
        title = f"{link['name']} is still waiting on your answer"
        body = f"{link['name']} invited you to {mission['title']} — {when_date}{'' if mission.get('all_day') else f' at {when_time}'}. Accept or deny?"
        await _notify(share["recipient_id"], share["sender_id"], title, body, f"share-remind-{share['id']}", f"/?share={share['id']}", share["id"])
        sent += 1
    return sent
