"""Criterion: cron reminders require the WEBHOOK_CRON_SECRET bearer; for an event ~50 minutes
away with reminder_intervals=['1h'] it creates an in_app notification whose message contains
the title, a date, a time and the cost; duplicate run_id (or a second identical run) does not
duplicate the notification. GET /api/push/config returns a public_key."""

import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import httpx

from tests.conftest import api_url

WEBHOOK_CRON_SECRET = os.environ.get("WEBHOOK_CRON_SECRET", "")


def _envelope(run_id: str) -> dict:
    return {
        "event": "cron.tick",
        "schedule_id": "tscheck-schedule",
        "run_id": run_id,
        "dispatch_time": datetime.now(timezone.utc).isoformat(),
    }


def test_cron_requires_bearer_401():
    with httpx.Client(base_url=api_url(), timeout=30.0) as c:
        resp = c.post("/cron/reminders", json=_envelope(f"tscheck-run-{uuid.uuid4().hex[:8]}"))
    assert resp.status_code == 401, resp.text


def test_event_50min_away_with_1h_reminder_creates_casual_in_app_notification_once(auth_client):
    assert WEBHOOK_CRON_SECRET, "WEBHOOK_CRON_SECRET missing from backend/.env"

    due = datetime.now(timezone.utc) + timedelta(minutes=50)
    mission_resp = auth_client.post(
        "/missions",
        json={
            "title": "tscheck-reminder-msg-event",
            "due_date": due.isoformat(),
            "cost": 42,
            "reminder_channels": ["email"],
            "reminder_intervals": ["1h"],
        },
    )
    assert mission_resp.status_code == 200, mission_resp.text
    mission = mission_resp.json()

    try:
        run_id = f"tscheck-run-{uuid.uuid4().hex[:8]}"
        headers = {"Authorization": f"Bearer {WEBHOOK_CRON_SECRET}"}
        with httpx.Client(base_url=api_url(), timeout=30.0) as c:
            first = c.post("/cron/reminders", json=_envelope(run_id), headers=headers)
            assert first.status_code == 200, first.text
            assert first.json() == {"accepted": True, "duplicate": False}

            # duplicate run_id must not be reprocessed
            second = c.post("/cron/reminders", json=_envelope(run_id), headers=headers)
            assert second.status_code == 200, second.text
            assert second.json()["duplicate"] is True

        matching = None
        for _ in range(10):
            notif_resp = auth_client.get("/notifications")
            assert notif_resp.status_code == 200
            notes = notif_resp.json()
            matches = [n for n in notes if n["mission_id"] == mission["id"] and n["delivery_channel"] == "in_app"]
            if matches:
                matching = matches
                break
            time.sleep(1)
        assert matching, "expected an in_app notification for the ~50min-away event"
        message = matching[0]["message"]
        assert mission["title"] in message, message
        assert "42" in message, message  # cost shown

        # a second identical cron run (new run_id, same mission/interval/occurrence) must not duplicate the notification
        run_id_2 = f"tscheck-run-{uuid.uuid4().hex[:8]}"
        with httpx.Client(base_url=api_url(), timeout=30.0) as c:
            third = c.post("/cron/reminders", json=_envelope(run_id_2), headers=headers)
            assert third.status_code == 200, third.text
        time.sleep(2)
        notif_resp = auth_client.get("/notifications")
        matches_after = [n for n in notif_resp.json() if n["mission_id"] == mission["id"] and n["delivery_channel"] == "in_app"]
        assert len(matches_after) == len(matching), "re-running cron for the same occurrence must not duplicate the notification"
    finally:
        auth_client.delete(f"/missions/{mission['id']}")


def test_push_config_returns_public_key(auth_client):
    resp = auth_client.get("/push/config")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body.get("public_key"), f"expected a non-empty VAPID public_key, got {body}"
