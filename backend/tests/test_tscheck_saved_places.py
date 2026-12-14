"""Criterion: Saved places - PATCH /api/places/{id} changes the place colour; a mission at a
saved place within 30 days is linked via place_id (the "own blip hides, place gets ring" UI
behavior is covered by a browser check)."""

from datetime import datetime, timedelta, timezone


def test_patch_place_color(auth_client):
    create = auth_client.post("/places", json={"name": "tscheck-place-color", "latitude": 51.05, "longitude": -114.07, "color": "#ffffff"})
    assert create.status_code == 200, create.text
    place = create.json()
    try:
        patch = auth_client.patch(f"/places/{place['id']}", json={"color": "#ff2a85"})
        assert patch.status_code == 200, patch.text
        assert patch.json()["color"] == "#ff2a85"

        listing = auth_client.get("/places")
        assert listing.status_code == 200
        found = next(p for p in listing.json() if p["id"] == place["id"])
        assert found["color"] == "#ff2a85"
    finally:
        auth_client.delete(f"/places/{place['id']}")


def test_mission_at_saved_place_links_place_id_and_copies_coordinates(auth_client):
    create = auth_client.post("/places", json={"name": "tscheck-place-link", "address": "123 Test Ave", "latitude": 51.1, "longitude": -114.2, "color": "#10b981"})
    assert create.status_code == 200, create.text
    place = create.json()
    due = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    mission_resp = auth_client.post("/missions", json={"title": "tscheck-place-mission", "place_id": place["id"], "due_date": due})
    assert mission_resp.status_code == 200, mission_resp.text
    mission = mission_resp.json()
    try:
        assert mission["place_id"] == place["id"]
        assert mission["latitude"] == place["latitude"]
        assert mission["longitude"] == place["longitude"]
    finally:
        auth_client.delete(f"/missions/{mission['id']}")
        auth_client.delete(f"/places/{place['id']}")
