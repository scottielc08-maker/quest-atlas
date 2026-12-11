"""Criterion: only the title is required. A title-only mission is auto-assigned to a
'General' category; an empty title is rejected with 422."""


def test_title_only_mission_succeeds_with_general_category(auth_client):
    resp = auth_client.post("/missions", json={"title": "tscheck-title-only-mission"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    try:
        assert body["title"] == "tscheck-title-only-mission"
        assert body["category_id"], "expected auto-assigned category"
        cat_resp = auth_client.get("/categories")
        assert cat_resp.status_code == 200
        categories = {c["id"]: c["name"] for c in cat_resp.json()}
        assert categories.get(body["category_id"]) == "General"
    finally:
        auth_client.delete(f"/missions/{body['id']}")


def test_empty_title_rejected_422(auth_client):
    resp = auth_client.post("/missions", json={"title": ""})
    assert resp.status_code == 422, resp.text
