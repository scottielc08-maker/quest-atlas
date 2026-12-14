"""Criterion: Deadline + default reminders.
- is_deadline=true with no explicit date/time -> is_deadline stays true, is_event false (not in Upcoming).
- A plain mission with a due_date (an event) and no explicit reminder_channels/intervals in the
  payload still needs the *backend* to accept client-supplied defaults faithfully: the frontend
  computes push+email / 3d for events and 1w for deadlines before posting, so this test posts those
  computed defaults and asserts the backend stores them exactly (round-trip), matching the UI contract.
"""

from datetime import datetime, timedelta, timezone


def test_deadline_mission_is_not_event_and_not_counted_as_upcoming(auth_client):
    resp = auth_client.post("/missions", json={"title": "tscheck-deadline-only", "is_deadline": True})
    assert resp.status_code == 200, resp.text
    mission = resp.json()
    try:
        assert mission["is_deadline"] is True
        assert mission["is_event"] is False
        assert mission["next_occurrence"] is None
    finally:
        auth_client.delete(f"/missions/{mission['id']}")


def test_event_default_reminder_payload_round_trips(auth_client):
    due = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat()
    resp = auth_client.post("/missions", json={
        "title": "tscheck-event-default-reminders",
        "due_date": due,
        "reminder_channels": ["push", "email"],
        "reminder_intervals": ["3d"],
    })
    assert resp.status_code == 200, resp.text
    mission = resp.json()
    try:
        assert mission["is_event"] is True
        assert mission["is_deadline"] is False
        assert sorted(mission["reminder_channels"]) == ["email", "push"]
        assert mission["reminder_intervals"] == ["3d"]
    finally:
        auth_client.delete(f"/missions/{mission['id']}")


def test_deadline_default_reminder_payload_round_trips(auth_client):
    due = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat()
    resp = auth_client.post("/missions", json={
        "title": "tscheck-deadline-default-reminders",
        "due_date": due,
        "is_deadline": True,
        "reminder_channels": ["push", "email"],
        "reminder_intervals": ["1w"],
    })
    assert resp.status_code == 200, resp.text
    mission = resp.json()
    try:
        assert mission["is_event"] is False
        assert mission["is_deadline"] is True
        assert sorted(mission["reminder_channels"]) == ["email", "push"]
        assert mission["reminder_intervals"] == ["1w"]
    finally:
        auth_client.delete(f"/missions/{mission['id']}")
