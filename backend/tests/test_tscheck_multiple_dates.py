"""Criterion: Multiple dates with their own times. A mission with schedule_type='multiple'
(the UI's "Several dates") saves extra_dates verbatim, each with its own time, alongside the
primary due_date."""

from datetime import datetime, timedelta, timezone


def test_multiple_dates_each_keep_own_time(auth_client):
    base = datetime.now(timezone.utc) + timedelta(days=5)
    due = base.replace(hour=9, minute=0, second=0, microsecond=0)
    extra1 = (base + timedelta(days=2)).replace(hour=14, minute=30, second=0, microsecond=0)
    extra2 = (base + timedelta(days=4)).replace(hour=20, minute=15, second=0, microsecond=0)

    payload = {
        "title": "tscheck-multi-date-mission",
        "due_date": due.isoformat(),
        "schedule_type": "multiple",
        "extra_dates": [extra1.isoformat(), extra2.isoformat()],
    }
    resp = auth_client.post("/missions", json=payload)
    assert resp.status_code == 200, resp.text
    mission = resp.json()
    try:
        assert mission["schedule_type"] == "multiple"
        assert mission["is_event"] is True
        got_extra = sorted(mission["extra_dates"])
        want_extra = sorted(d.isoformat().replace("+00:00", "Z") for d in (extra1, extra2))
        assert len(got_extra) == 2
        # Compare hour:minute of each stored extra date to what was sent (own time preserved).
        got_times = sorted(d[11:16] for d in got_extra)
        want_times = sorted([extra1.strftime("%H:%M"), extra2.strftime("%H:%M")])
        assert got_times == want_times, f"extra_dates must keep their own times: {got_extra}"
        assert mission["due_date"][11:16] == due.strftime("%H:%M")
    finally:
        auth_client.delete(f"/missions/{mission['id']}")
