"""Criterion: multiple email reminder offsets can be saved per mission (e.g. 1d, 3d, 1w, 15m)."""

from datetime import datetime, timedelta, timezone


def test_mission_saves_multiple_reminder_intervals(auth_client):
    due = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat()
    intervals = ["1d", "3d", "1w", "15m"]
    resp = auth_client.post(
        "/missions",
        json={
            "title": "tscheck-reminder-offsets",
            "due_date": due,
            "reminder_channels": ["email"],
            "reminder_intervals": intervals,
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["reminder_channels"] == ["email"]
        assert sorted(body["reminder_intervals"]) == sorted(intervals)
    finally:
        auth_client.delete(f"/missions/{body['id']}")
