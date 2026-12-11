"""Criterion: deadline countdown correctness depends on due_date always being UTC with
trailing 'Z' so the browser never misreads it as local time."""

from datetime import datetime, timedelta, timezone


def test_due_date_returned_with_trailing_z(auth_client):
    due = (datetime.now(timezone.utc) + timedelta(minutes=2)).isoformat()
    resp = auth_client.post("/missions", json={"title": "tscheck-deadline-utc-zzz", "due_date": due})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["due_date"].endswith("Z"), body["due_date"]
        assert isinstance(body.get("id"), str)
    finally:
        auth_client.delete(f"/missions/{body['id']}")
