"""Criterion: /api/missions requires auth (401 without a token) and is isolated per Clerk user
— a second test user cannot see the first user's missions."""

import httpx

from tests.clerk_helper import create_test_user, delete_user, mint_session_token
from tests.conftest import api_url


def test_missions_requires_auth_401():
    with httpx.Client(base_url=api_url(), timeout=30.0) as c:
        resp = c.get("/missions")
    assert resp.status_code == 401, resp.text


def test_second_user_cannot_see_first_users_mission(auth_client):
    create_resp = auth_client.post("/missions", json={"title": "tscheck-isolation-owner-mission"})
    assert create_resp.status_code == 200, create_resp.text
    mission = create_resp.json()

    second_email = f"tscheck-isolation-{create_resp.json()['id'][:8]}@example.com"
    second_user_id = None
    try:
        second_user_id = create_test_user(second_email, "Tscheck-Pass-2026!")
        second_token = mint_session_token(second_user_id)
        with httpx.Client(base_url=api_url(), timeout=30.0, headers={"Authorization": f"Bearer {second_token}"}) as c2:
            list_resp = c2.get("/missions")
            assert list_resp.status_code == 200
            ids = [m["id"] for m in list_resp.json()]
            assert mission["id"] not in ids, "second user must not see the first user's mission"
    finally:
        auth_client.delete(f"/missions/{mission['id']}")
        if second_user_id:
            delete_user(second_user_id)
