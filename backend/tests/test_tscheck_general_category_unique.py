"""Criterion: Only one 'General' category exists server-side, and a mission that resolves
to the default category is actually linked to that real category (not just visible in
"All missions" without a category_id)."""


def test_only_one_general_category_and_mission_links_to_it(auth_client):
    before = auth_client.get("/categories")
    assert before.status_code == 200, before.text
    generals_before = [c for c in before.json() if c["name"].strip().lower() == "general"]
    assert len(generals_before) <= 1, f"expected at most one General category, found {len(generals_before)}: {generals_before}"

    # Creating a mission with no category_id must resolve to (or create) that single General category.
    resp = auth_client.post("/missions", json={"title": "tscheck-general-link"})
    assert resp.status_code == 200, resp.text
    mission = resp.json()
    try:
        assert mission["category_id"], "mission with no category_id must be linked to a real General category id"

        after = auth_client.get("/categories")
        assert after.status_code == 200
        generals_after = [c for c in after.json() if c["name"].strip().lower() == "general"]
        assert len(generals_after) == 1, f"expected exactly one General category after auto-linking, found {generals_after}"
        assert mission["category_id"] == generals_after[0]["id"], "mission's category_id must be the real General category id, not a placeholder"

        # Trying to create a second category literally named "General" is rejected (case preserved from first).
        dup = auth_client.post("/categories", json={"name": "General", "color": "#123456", "icon": "star"})
        assert dup.status_code == 409, dup.text
    finally:
        auth_client.delete(f"/missions/{mission['id']}")
