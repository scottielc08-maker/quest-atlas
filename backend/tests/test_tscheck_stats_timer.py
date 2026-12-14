"""Criterion: stats with a timer enforce the timer server-side (409 if completed too early
while the timer IS running); "Log w/o timer" (complete while idle, timer not started) always
succeeds instantly per the current spec. Stats with no timer (timer_minutes=0) complete
instantly and level up once completions reach their random per-level threshold (5-8)."""


def test_timed_stat_logs_without_timer_but_rejects_complete_while_running_too_early(auth_client):
    resp = auth_client.post("/stats", json={"name": "tscheck-stat-timed", "icon": "zap", "color": "#00ffcc", "timer_minutes": 30})
    assert resp.status_code == 200, resp.text
    stat = resp.json()
    stat_id = stat["id"]
    try:
        # "Log w/o timer": completing while idle (timer never started) succeeds instantly
        complete_idle = auth_client.post(f"/stats/{stat_id}/complete")
        assert complete_idle.status_code == 200, complete_idle.text
        assert complete_idle.json()["completions"] == 1

        start_resp = auth_client.post(f"/stats/{stat_id}/start")
        assert start_resp.status_code == 200, start_resp.text
        assert start_resp.json()["timer_started_at"] is not None

        # timer just started (30 min) -> completing immediately while running must be rejected
        complete_too_early = auth_client.post(f"/stats/{stat_id}/complete")
        assert complete_too_early.status_code == 409, complete_too_early.text
    finally:
        auth_client.delete(f"/stats/{stat_id}")


def test_untimed_stat_completes_instantly_and_levels_up_after_threshold(auth_client):
    resp = auth_client.post("/stats", json={"name": "tscheck-stat-untimed", "icon": "star", "color": "#ff2a85", "timer_minutes": 0})
    assert resp.status_code == 200, resp.text
    stat = resp.json()
    stat_id = stat["id"]
    assert stat["level"] == 1
    try:
        last = stat
        # thresholds are random 5-8; completing 8 times guarantees at least one level-up regardless of roll
        for _ in range(8):
            complete = auth_client.post(f"/stats/{stat_id}/complete")
            assert complete.status_code == 200, complete.text
            last = complete.json()
        assert last["level"] >= 2, f"expected at least one level-up after 8 completions, got {last}"
    finally:
        auth_client.delete(f"/stats/{stat_id}")
