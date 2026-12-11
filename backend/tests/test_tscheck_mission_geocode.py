"""Criterion: a mission with a typed address is geocoded server-side to lat/lng so it can be
placed on the real map with its category's icon/color."""


def test_mission_with_address_gets_geocoded(auth_client):
    resp = auth_client.post("/missions", json={"title": "tscheck-geocode-cn-tower", "location": "CN Tower, Toronto"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["latitude"] is not None, "expected server-side geocoding to set latitude"
        assert body["longitude"] is not None, "expected server-side geocoding to set longitude"
        # CN Tower Toronto is roughly at 43.64, -79.38
        assert 43.0 < body["latitude"] < 44.0
        assert -80.0 < body["longitude"] < -79.0
    finally:
        auth_client.delete(f"/missions/{body['id']}")
