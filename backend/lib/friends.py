"""Deliver a share alert from a friend using the recipient's per-friend alert preference."""

import logging

from lib.db import db
from lib.email import send_simple_email
from lib.push import send_push

logger = logging.getLogger(__name__)


async def alert_from_friend(recipient_id: str, sender_id: str, title: str, body: str, tag: str, url: str = "/") -> list[str]:
    """Push and/or email `recipient_id` about something `sender_id` shared. Returns the channels used."""
    link = await db.friends.find_one({"user_id": recipient_id, "friend_user_id": sender_id}, {"_id": 0, "alert": 1})
    pref = (link or {}).get("alert", "push")
    used: list[str] = []
    if pref in ("push", "both") and await send_push(recipient_id, title, body, tag, url):
        used.append("push")
    if pref in ("email", "both") and await send_simple_email(user_id=recipient_id, subject=title, heading=title, detail=body):
        used.append("email")
    return used
