"""Criterion: address pins (customer-reported bug). Two real addresses that previously failed
to geocode must now resolve to the correct lat/lon via the server-side geocoder (Photon then
Nominatim), biased toward the user's live position in Calgary."""

CALGARY = (51.0447, -114.0719)


def test_airdrie_address_geocodes_correctly(auth_client):
    resp = auth_client.post(
        "/missions",
        json={
            "title": "tscheck-addr-airdrie",
            "location": "289 Big Springs Dr SE, Airdrie, AB, T4A 1C5",
            "near_latitude": CALGARY[0],
            "near_longitude": CALGARY[1],
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    mission_id = body["id"]
    try:
        assert body["latitude"] is not None and body["longitude"] is not None, "address failed to geocode"
        assert abs(body["latitude"] - 51.2756) < 0.05, body["latitude"]
        assert abs(body["longitude"] - (-113.998)) < 0.05, body["longitude"]
    finally:
        auth_client.delete(f"/missions/{mission_id}")


def test_dragon_city_mall_address_geocodes_correctly(auth_client):
    resp = auth_client.post(
        "/missions",
        json={
            "title": "tscheck-addr-dragon-city-mall",
            "location": "Dragon City Mall, 328 Centre St SE, Calgary, AB",
            "near_latitude": CALGARY[0],
            "near_longitude": CALGARY[1],
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    mission_id = body["id"]
    try:
        assert body["latitude"] is not None and body["longitude"] is not None, "address failed to geocode"
        assert abs(body["latitude"] - 51.0496) < 0.05, body["latitude"]
        assert abs(body["longitude"] - (-114.062)) < 0.05, body["longitude"]
    finally:
        auth_client.delete(f"/missions/{mission_id}")
