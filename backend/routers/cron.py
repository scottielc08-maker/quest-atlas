import hashlib
import hmac
import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException
from pydantic import BaseModel

from lib.db import db
from models.missions import Notification

router = APIRouter()


class CronEnvelope(BaseModel):
    event: str
    schedule_id: str
    run_id: str
    dispatch_time: str
    job_id: str | None = None
    data: dict | None = None


async def _create_due_notifications() -> None:
    now = datetime.now(timezone.utc)
    soon = now + timedelta(hours=24)
    missions = await db.missions.find({"status": {"$ne": "completed"}, "due_date": {"$ne": None, "$lte": soon}}).to_list(5000)
    for mission in missions:
        due = mission.get("due_date")
        if not due:
            continue
        if due.tzinfo is None:
            due = due.replace(tzinfo=timezone.utc)
        remaining = due - now
        if remaining.total_seconds() < 0:
            level, message = "overdue", "Deadline passed — decide whether to reschedule or close this op."
        elif remaining.total_seconds() <= 3600:
            level, message = "urgent", "Less than one hour remains. Move now."
        else:
            level, message = "warning", "Deadline is inside the next 24 hours."
        recent = await db.notifications.find_one({"mission_id": mission["id"], "level": level, "created_at": {"$gte": now - timedelta(hours=20)}})
        if recent is None:
            await db.notifications.insert_one(Notification(user_id=mission["user_id"], mission_id=mission["id"], title=mission["title"], message=message, level=level).model_dump())


@router.post("/cron/reminders")
async def reminder_cron(
    body: CronEnvelope,
    background_tasks: BackgroundTasks,
    authorization: str | None = Header(default=None),
    x_webhook_id: str | None = Header(default=None),
):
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
