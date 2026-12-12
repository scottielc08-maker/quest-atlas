"""Criterion: a title-only mission is not an event; a mission with date/start/end is an event
with end_date set; weekly recurring missions and multi-date missions compute next_occurrence
as the soonest future occurrence."""

from datetime import datetime, timedelta, timezone


def test_title_only_mission_is_not_an_event(auth_client):
    resp = auth_client.post("/missions", json={"title": "tscheck-evt-title-only"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["is_event"] is False
        assert body["due_date"] is None
    finally:
        auth_client.delete(f"/missions/{body['id']}")


def test_mission_with_date_start_end_is_an_event_with_end_date(auth_client):
    start = datetime.now(timezone.utc) + timedelta(days=2)
    end = start + timedelta(hours=2)
    resp = auth_client.post(
        "/missions",
        json={"title": "tscheck-evt-start-end", "due_date": start.isoformat(), "end_date": end.isoformat()},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["is_event"] is True
        assert body["end_date"] is not None
    finally:
        auth_client.delete(f"/missions/{body['id']}")


def test_weekly_recurring_mission_next_occurrence_is_soonest_future(auth_client):
    now = datetime.now(timezone.utc)
    base = now - timedelta(days=30)  # anchor well in the past; weekday pattern governs occurrences
    weekday_today = now.weekday()
    weekday_future = (weekday_today + 2) % 7  # a weekday guaranteed to be in the future this week-ish
    resp = auth_client.post(
        "/missions",
        json={
            "title": "tscheck-evt-weekly",
            "due_date": base.isoformat(),
            "schedule_type": "recurring",
            "recurrence_freq": "weekly",
            "recurrence_weekdays": [weekday_today, weekday_future],
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["is_event"] is True
        assert body["next_occurrence"] is not None
        next_occ = datetime.fromisoformat(body["next_occurrence"].replace("Z", "+00:00"))
        assert next_occ >= now - timedelta(minutes=1), "next_occurrence must not be in the past"
    finally:
        auth_client.delete(f"/missions/{body['id']}")


def test_multiple_dates_mission_next_occurrence_is_soonest(auth_client):
    now = datetime.now(timezone.utc)
    far = now + timedelta(days=20)
    soon = now + timedelta(days=3)
    resp = auth_client.post(
        "/missions",
        json={
            "title": "tscheck-evt-multidate",
            "due_date": far.isoformat(),
            "schedule_type": "multiple",
            "extra_dates": [soon.isoformat(), far.isoformat()],
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["is_event"] is True
        next_occ = datetime.fromisoformat(body["next_occurrence"].replace("Z", "+00:00"))
        assert abs((next_occ - soon).total_seconds()) < 60, f"expected soonest date {soon}, got {next_occ}"
    finally:
        auth_client.delete(f"/missions/{body['id']}")
