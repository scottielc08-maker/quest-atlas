"""Criterion: reminder cron requires the WEBHOOK_CRON_SECRET bearer, is idempotent per run_id,
and produces casual in-app notifications mentioning the mission title for due windows."""

import os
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


def test_cron_accepts_bearer_and_dedupes_run_id(auth_client):
    assert WEBHOOK_CRON_SECRET, "WEBHOOK_CRON_SECRET missing from backend/.env"

    # Create a mission due in ~5 minutes with an at_deadline email+in_app reminder so the cron
    # has something in-window to notify about.
    due = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
    mission_resp = auth_client.post(
        "/missions",
        json={
            "title": "tscheck-cron-due-soon",
            "due_date": due,
            "reminder_channels": ["email"],
            "reminder_intervals": ["at_deadline"],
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
            first_body = first.json()
            assert first_body["accepted"] is True
            assert first_body["duplicate"] is False

            second = c.post("/cron/reminders", json=_envelope(run_id), headers=headers)
            assert second.status_code == 200, second.text
            assert second.json()["duplicate"] is True

        # background task runs async; poll briefly for the in_app notification mentioning the title
        import time

        found = False
        for _ in range(10):
            notif_resp = auth_client.get("/notifications")
            assert notif_resp.status_code == 200
            notes = notif_resp.json()
            if any(mission["title"] in n["message"] and n["delivery_channel"] == "in_app" for n in notes):
                found = True
                break
            time.sleep(1)
        assert found, "expected an in_app notification mentioning the mission title"
    finally:
        auth_client.delete(f"/missions/{mission['id']}")
