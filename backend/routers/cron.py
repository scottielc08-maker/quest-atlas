import hashlib
import hmac
import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException
from pydantic import BaseModel

from lib.db import db
from lib.email import send_deadline_email
from models.missions import Notification

router = APIRouter()
INTERVAL_SECONDS = {"at_deadline": 0, "15m": 900, "1h": 3600, "6h": 21600, "1d": 86400, "3d": 259200, "1w": 604800}
INTERVAL_LABELS = {"at_deadline": "right now", "15m": "in about 15 minutes", "1h": "in about an hour", "6h": "in about 6 hours", "1d": "tomorrow", "3d": "in 3 days", "1w": "next week"}


class CronEnvelope(BaseModel):
    event: str
    schedule_id: str
    run_id: str
    dispatch_time: str
    job_id: str | None = None
    data: dict | None = None


def _casual_message(title: str, category: str, interval: str, mission_id: str) -> str:
    label = INTERVAL_LABELS[interval]
    seed = sum(ord(char) for char in f"{mission_id}:{interval}") % 3
    if "relationship" in category.lower() or "partner" in category.lower():
        variants = [f"hey, if you're still taking them to {title.lower()} {label}, you should get that sorted now!!", f"yo, {title} is {label} — your person will appreciate you not leaving it to the last second.", f"quick reminder: {title} is {label}. lock it in before it turns into a whole thing."]
    elif "food" in category.lower() or "dinner" in category.lower():
        variants = [f"yo, don't forget {title.lower()} {label} — hungry-you will be grateful.", f"hey! {title} is {label}. maybe make the reservation before the good spots disappear.", f"quick one: {title} is {label}. this feels like a food mission, so don't fumble it."]
    else:
        variants = [f"yo, are you still doing {title} {label}? don't forget.", f"hey, quick heads-up: {title} is {label}. probably worth moving it up the list.", f"your future self says: {title} is {label}. go make it happen."]
    return variants[seed]


async def _create_due_notifications() -> None:
    now = datetime.now(timezone.utc)
    horizon = now + timedelta(days=7)
    missions = await db.missions.find({"status": {"$ne": "completed"}, "due_date": {"$ne": None, "$lte": horizon}, "reminder_intervals": {"$exists": True, "$ne": []}}).to_list(5000)
    for mission in missions:
        due = mission.get("due_date")
        if not due:
            continue
        if due.tzinfo is None:
            due = due.replace(tzinfo=timezone.utc)
        remaining = (due - now).total_seconds()
        category = await db.categories.find_one({"id": mission.get("category_id"), "user_id": mission["user_id"]}, {"_id": 0})
        category_name = (category or {}).get("name", "general")
        for interval in mission.get("reminder_intervals", []):
            threshold = INTERVAL_SECONDS.get(interval)
            if threshold is None:
                continue
            in_window = threshold == 0 and remaining <= 900 or threshold > 0 and threshold - 900 < remaining <= threshold
            if not in_window:
                continue
            channels = mission.get("reminder_channels", [])
            if "email" in channels:
                sent = await db.notifications.find_one({"mission_id": mission["id"], "reminder_interval": interval, "delivery_channel": "email"})
                if sent is None:
                    message = _casual_message(mission["title"], category_name, interval, mission["id"])
                    due_label = f"Deadline {INTERVAL_LABELS[interval]} ({due.astimezone().strftime('%a, %b %-d at %-I:%M %p')})"
                    email_id = await send_deadline_email(user_id=mission["user_id"], mission_title=mission["title"], category_name=category_name, message=message, due_label=due_label)
                    if email_id:
                        await db.notifications.insert_one(Notification(user_id=mission["user_id"], mission_id=mission["id"], title=mission["title"], message=message, level="urgent" if threshold <= 3600 else "warning", delivery_channel="email", reminder_interval=interval).model_dump())
            in_app = await db.notifications.find_one({"mission_id": mission["id"], "reminder_interval": interval, "delivery_channel": "in_app"})
            if in_app is None and remaining <= 86400:
                await db.notifications.insert_one(Notification(user_id=mission["user_id"], mission_id=mission["id"], title=mission["title"], message=_casual_message(mission["title"], category_name, interval, mission["id"]), level="overdue" if remaining < 0 else "urgent", delivery_channel="in_app", reminder_interval=interval).model_dump())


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
    await db.cron_runs.insert_one({"id": digest, "run_id": run_id, "created_at": datetime.utcnow()})
    background_tasks.add_task(_create_due_notifications)
    return {"accepted": True, "duplicate": False}