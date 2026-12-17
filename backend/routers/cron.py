import hashlib
import random
import hmac
import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException
from pydantic import BaseModel

from lib.db import db
from lib.email import send_deadline_email
from lib.push import send_push
from lib.schedule import local_label, occurrences
from models.missions import Notification

from routers.shares import remind_unanswered_invites

router = APIRouter()
INTERVAL_SECONDS = {"at_deadline": 0, "15m": 900, "1h": 3600, "6h": 21600, "1d": 86400, "3d": 259200, "1w": 604800}
GRACE = 3600
INTERVAL_LABELS = {"at_deadline": "now", "15m": "in about 15 minutes", "1h": "in about an hour", "6h": "in about 6 hours", "1d": "tomorrow", "3d": "in 3 days", "1w": "next week"}


class CronEnvelope(BaseModel):
    event: str
    schedule_id: str
    run_id: str
    dispatch_time: str
    job_id: str | None = None
    data: dict | None = None


def _casual_message(title: str, category: str, interval: str, date: str, time: str, cost: float | None, partner: str | None) -> str:
    """Short, friend-style text. Picked at random so it reads differently every time."""
    when = INTERVAL_LABELS[interval]
    price = f" it's ${cost:g}," if cost else ""
    at = f"{date}, {time}"
    if partner:
        options = [
            f"if you're taking {partner} to {title} {when} ({at}), sort it out now!!{price} they'll love it",
            f"yo, {title} with {partner} is {when} — {at}.{price} don't leave it to the last second",
            f"{partner} will appreciate this one: {title}, {at}.{price} you got this",
        ]
    elif any(word in category.lower() for word in ("food", "dinner", "eat")):
        options = [f"yo, {title} is {when} ({at}).{price} hungry-you will thank you", f"heads up: {title}, {at}.{price} maybe book it before the good spots go"]
    else:
        options = [
            f"yo, are you still going to {title}? {at}.{price} don't forget",
            f"hey quick one — {title} is {when}, {at}.{price} put it on the list",
            f"reminder from future you: {title}, {at}.{price} go make it happen",
            f"you've got {title} {when} ({at}).{price} don't fumble it",
        ]
    return random.choice(options).replace("  ", " ")


async def _create_due_notifications() -> None:
    now = datetime.now(timezone.utc)
    missions = await db.missions.find({"status": {"$ne": "completed"}, "due_date": {"$ne": None}, "reminder_intervals": {"$exists": True, "$ne": []}}, {"photo": 0}).to_list(5000)
    for mission in missions:
        upcoming = occurrences(mission, now - timedelta(seconds=GRACE), now + timedelta(days=8))
        if not upcoming:
            continue
        category = await db.categories.find_one({"id": mission.get("category_id"), "user_id": mission["user_id"]}, {"_id": 0}) or {}
        profile = await db.profiles.find_one({"id": mission.get("profile_id"), "user_id": mission["user_id"]}, {"_id": 0}) if mission.get("profile_id") else None
        for occurrence in upcoming:
          remaining = (occurrence - now).total_seconds()
          date, time = local_label(occurrence, mission.get("timezone"), mission.get("all_day", False))
          for interval in mission.get("reminder_intervals", []):
              threshold = INTERVAL_SECONDS.get(interval)
              # Fire once the reminder time has passed; the grace window recovers late or skipped cron ticks.
              if threshold is None or not (threshold - GRACE < remaining <= threshold):
                  continue
              message = _casual_message(mission["title"], category.get("name", "general"), interval, date, time, mission.get("cost"), profile["name"] if profile else None)
              channels = ["in_app"] + [c for c in mission.get("reminder_channels", []) if c in ("email", "push")]
              for channel in channels:
                  key = {"mission_id": mission["id"], "reminder_interval": interval, "delivery_channel": channel, "occurrence": occurrence}
                  if await db.notifications.find_one(key):
                      continue
                  delivered = True
                  if channel == "email":
                      delivered = bool(await send_deadline_email(user_id=mission["user_id"], mission_title=mission["title"], category_name=category.get("name", "General"), message=message, due_label=f"{date} at {time}"))
                  elif channel == "push":
                      delivered = await send_push(mission["user_id"], mission["title"], message, f"vq-{mission['id']}-{interval}") > 0
                  if delivered:
                      await db.notifications.insert_one(Notification(user_id=mission["user_id"], mission_id=mission["id"], title=mission["title"], message=message, level="urgent" if threshold <= 3600 else "warning", delivery_channel=channel, reminder_interval=interval, occurrence=occurrence).model_dump())


@router.post("/cron/reminders")
async def reminder_cron(body: CronEnvelope, background_tasks: BackgroundTasks, authorization: str | None = Header(default=None), x_webhook_id: str | None = Header(default=None)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    expected = os.environ.get("WEBHOOK_CRON_SECRET", "")
    token = authorization[7:] if authorization and authorization.lower().startswith("bearer ") else ""
    if not expected or not hmac.compare_digest(token, expected):
        raise HTTPException(status_code=401, detail="Unauthorized")
    run_id = x_webhook_id or body.run_id
    digest = hashlib.sha256(run_id.encode()).hexdigest()
    if await db.cron_runs.find_one({"id": digest}):
        return {"accepted": True, "duplicate": True}
    await db.cron_runs.insert_one({"id": digest, "run_id": run_id, "created_at": datetime.now(timezone.utc)})
    background_tasks.add_task(_create_due_notifications)
    background_tasks.add_task(remind_unanswered_invites)
    return {"accepted": True, "duplicate": False}