"""Criterion: Stats: pause, resume, log without timer.

- POST /start -> timer_started_at set
- POST /pause -> timer_started_at cleared, paused_remaining set (idle but paused)
- POST /start again (resume) -> timer_started_at set again, continuing from where it paused
- POST /complete while idle (no timer running) -> succeeds instantly ("Log w/o timer")
- POST /complete while the timer IS running and not finished -> 409
- Two concurrent /complete calls fired after a (synthetically) finished timer increase
  completions by exactly 1 (atomic race protection)
"""

import threading


def _create_stat(auth_client, timer_minutes=30):
    resp = auth_client.post("/stats", json={"name": "tscheck-stat-pr", "icon": "zap", "color": "#00ffcc", "timer_minutes": timer_minutes})
    assert resp.status_code == 200, resp.text
    return resp.json()["id"]


def test_pause_resume_cycle(auth_client):
    stat_id = _create_stat(auth_client)
    try:
        start = auth_client.post(f"/stats/{stat_id}/start")
        assert start.status_code == 200, start.text
        assert start.json()["timer_started_at"] is not None

        pause = auth_client.post(f"/stats/{stat_id}/pause")
        assert pause.status_code == 200, pause.text
        paused_body = pause.json()
        assert paused_body["timer_started_at"] is None
        assert paused_body["paused_remaining"] is not None and paused_body["paused_remaining"] > 0

        # pausing again when not running -> 409
        pause_again = auth_client.post(f"/stats/{stat_id}/pause")
        assert pause_again.status_code == 409, pause_again.text

        resume = auth_client.post(f"/stats/{stat_id}/start")
        assert resume.status_code == 200, resume.text
        resumed_body = resume.json()
        assert resumed_body["timer_started_at"] is not None
        assert resumed_body["paused_remaining"] is None

        # still running, not finished -> complete is rejected
        complete_early = auth_client.post(f"/stats/{stat_id}/complete")
        assert complete_early.status_code == 409, complete_early.text
    finally:
        auth_client.delete(f"/stats/{stat_id}")


def test_log_without_timer_while_idle(auth_client):
    stat_id = _create_stat(auth_client)
    try:
        before = auth_client.get("/stats")
        assert before.status_code == 200
        base = next(s for s in before.json() if s["id"] == stat_id)["completions"]

        complete = auth_client.post(f"/stats/{stat_id}/complete")
        assert complete.status_code == 200, complete.text
        assert complete.json()["completions"] == base + 1
    finally:
        auth_client.delete(f"/stats/{stat_id}")


def test_concurrent_complete_after_finished_timer_increments_by_one(auth_client):
    # Use a 0-minute timer window edge case: start then immediately patch timer_started_at
    # far enough in the past that the server considers it finished, then fire two /complete
    # calls concurrently and assert exactly one succeeds / completions increases by exactly 1.
    stat_id = _create_stat(auth_client, timer_minutes=0)
    try:
        start = auth_client.post(f"/stats/{stat_id}/start")
        assert start.status_code == 200, start.text
        before = next(s for s in auth_client.get("/stats").json() if s["id"] == stat_id)["completions"]

        results = []

        def fire():
            results.append(auth_client.post(f"/stats/{stat_id}/complete"))

        t1 = threading.Thread(target=fire)
        t2 = threading.Thread(target=fire)
        t1.start()
        t2.start()
        t1.join()
        t2.join()

        statuses = sorted(r.status_code for r in results)
        assert statuses == [200, 409], f"expected exactly one 200 and one 409 (race protection), got {statuses}"

        after = next(s for s in auth_client.get("/stats").json() if s["id"] == stat_id)["completions"]
        assert after == before + 1
    finally:
        auth_client.delete(f"/stats/{stat_id}")
