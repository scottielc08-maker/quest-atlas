"""Criterion: title-only + optional cost. Title-only save works, a positive cost is stored
and returned as-is for the UI to format as currency, and a negative cost is rejected with a
422 validation error (never silently accepted)."""


def test_title_only_mission_saves(auth_client):
    resp = auth_client.post("/missions", json={"title": "tscheck-cost-title-only"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["title"] == "tscheck-cost-title-only"
        assert body.get("cost") is None
    finally:
        auth_client.delete(f"/missions/{body['id']}")


def test_positive_cost_is_saved(auth_client):
    resp = auth_client.post("/missions", json={"title": "tscheck-cost-positive", "cost": 85})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["cost"] == 85
    finally:
        auth_client.delete(f"/missions/{body['id']}")


def test_negative_cost_is_rejected(auth_client):
    resp = auth_client.post("/missions", json={"title": "tscheck-cost-negative", "cost": -5})
    assert resp.status_code == 422, resp.text
