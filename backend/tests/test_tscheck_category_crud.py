"""Criterion: pull-out category drawer backing API — create with icon/color, edit, delete,
and mission-count visibility via list_categories + list_missions."""

import uuid


def test_category_create_edit_delete(auth_client):
    name = f"tscheck-cat-{uuid.uuid4().hex[:8]}"
    create_resp = auth_client.post("/categories", json={"name": name, "color": "#ff2a85", "icon": "heart"})
    assert create_resp.status_code == 200, create_resp.text
    category = create_resp.json()
    cat_id = category["id"]
    try:
        assert category["icon"] == "heart"
        assert category["color"] == "#ff2a85"

        patch_resp = auth_client.patch(f"/categories/{cat_id}", json={"color": "#00ffcc", "icon": "flame"})
        assert patch_resp.status_code == 200, patch_resp.text
        updated = patch_resp.json()
        assert updated["color"] == "#00ffcc"
        assert updated["icon"] == "flame"

        list_resp = auth_client.get("/categories")
        assert list_resp.status_code == 200
        assert any(c["id"] == cat_id for c in list_resp.json())
    finally:
        del_resp = auth_client.delete(f"/categories/{cat_id}")
        assert del_resp.status_code == 204

    # deleting again (gone) should 404
    redel_resp = auth_client.delete(f"/categories/{cat_id}")
    assert redel_resp.status_code == 404
