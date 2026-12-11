"""Criterion: new missions auto-pin accurately. A mission created with only a title + a
location string near the user's live position ("Scotiabank Arena" near Toronto
43.6455,-79.3807) should geocode to the correct nearby coordinates, editing the address
should re-geocode, and an address Nominatim cannot find should leave the mission unpinned
(geocode_failed) rather than erroring."""


def test_mission_geocodes_near_user_position_and_regeocodes_on_edit(auth_client):
    resp = auth_client.post(
        "/missions",
        json={
            "title": "tscheck-autopin-scotiabank",
            "location": "Scotiabank Arena",
            "near_latitude": 43.6455,
            "near_longitude": -79.3807,
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    mission_id = body["id"]
    try:
        assert body["latitude"] is not None and body["longitude"] is not None
        # Scotiabank Arena, Toronto is ~43.643,-79.379 -- allow a reasonable radius
        assert abs(body["latitude"] - 43.643) < 0.05, body["latitude"]
        assert abs(body["longitude"] - (-79.379)) < 0.05, body["longitude"]

        # editing the address re-geocodes to a different (still Toronto-area) location
        patch = auth_client.patch(
            f"/missions/{mission_id}",
            json={"location": "CN Tower, Toronto", "near_latitude": 43.6455, "near_longitude": -79.3807},
        )
        assert patch.status_code == 200, patch.text
        patched = patch.json()
        assert patched["latitude"] is not None and patched["longitude"] is not None
        assert 43.0 < patched["latitude"] < 44.0
        assert -80.0 < patched["longitude"] < -79.0
    finally:
        auth_client.delete(f"/missions/{mission_id}")


def test_mission_with_unfindable_address_is_left_unpinned(auth_client):
    resp = auth_client.post(
        "/missions",
        json={"title": "tscheck-autopin-unfindable", "location": "zzzz9q8w7e unfindable nonsense place xk"},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    mission_id = body["id"]
    try:
        assert body["latitude"] is None, "unfindable address should not get coordinates"
        # placing it on the map manually (simulating a map tap) should succeed
        patch = auth_client.patch(f"/missions/{mission_id}", json={"latitude": 43.65, "longitude": -79.38})
        assert patch.status_code == 200, patch.text
        assert patch.json()["latitude"] == 43.65
    finally:
        auth_client.delete(f"/missions/{mission_id}")
