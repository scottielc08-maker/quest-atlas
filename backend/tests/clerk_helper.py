"""Helpers to mint short-lived Clerk session JWTs for backend tests without a browser.

Uses the Clerk Backend API (dev-instance-only `/v1/sessions` endpoint) to create a session
for a given user_id, then mints a JWT from that session. Requires CLERK_SECRET_KEY in env.
"""

import os
import time

import requests

CLERK_BACKEND_API = "https://api.clerk.com/v1"


def _secret_key() -> str:
    key = os.environ.get("CLERK_SECRET_KEY", "")
    if not key:
        raise RuntimeError("CLERK_SECRET_KEY not set in backend env")
    return key


def find_user_id_by_email(email: str) -> str | None:
    resp = requests.get(
        f"{CLERK_BACKEND_API}/users",
        params={"email_address": email},
        headers={"Authorization": f"Bearer {_secret_key()}"},
        timeout=15,
    )
    resp.raise_for_status()
    rows = resp.json()
    return rows[0]["id"] if rows else None


def create_test_user(email: str, password: str, first_name: str = "TSCheck") -> str:
    resp = requests.post(
        f"{CLERK_BACKEND_API}/users",
        headers={"Authorization": f"Bearer {_secret_key()}", "Content-Type": "application/json"},
        json={"email_address": [email], "password": password, "first_name": first_name, "skip_password_checks": True},
        timeout=15,
    )
    resp.raise_for_status()
    return resp.json()["id"]


def delete_user(user_id: str) -> None:
    requests.delete(
        f"{CLERK_BACKEND_API}/users/{user_id}",
        headers={"Authorization": f"Bearer {_secret_key()}"},
        timeout=15,
    )


def mint_session_token(user_id: str, expires_in_seconds: int = 3600) -> str:
    """Create a session for user_id (dev-instance-only Backend API) and mint a JWT."""
    session_resp = requests.post(
        f"{CLERK_BACKEND_API}/sessions",
        headers={"Authorization": f"Bearer {_secret_key()}", "Content-Type": "application/json"},
        json={"user_id": user_id},
        timeout=15,
    )
    session_resp.raise_for_status()
    session_id = session_resp.json()["id"]
    token_resp = requests.post(
        f"{CLERK_BACKEND_API}/sessions/{session_id}/tokens",
        headers={"Authorization": f"Bearer {_secret_key()}", "Content-Type": "application/json"},
        json={"expires_in_seconds": expires_in_seconds},
        timeout=15,
    )
    token_resp.raise_for_status()
    return token_resp.json()["jwt"]


def qa_user_token() -> str:
    user_id = find_user_id_by_email("vicequest.qa+preview@example.com")
    if not user_id:
        raise RuntimeError("QA preview user not found in Clerk")
    return mint_session_token(user_id)


def mint_sign_in_ticket(user_id: str, expires_in_seconds: int = 300) -> str:
    """Create a single-use sign_in_token for user_id. Returns the raw token to use as
    /sign-in?__clerk_ticket=<token>. Tickets are single-use and short-lived -- mint a fresh
    one immediately before each UI sign-in, never reuse a previously consumed ticket."""
    resp = requests.post(
        f"{CLERK_BACKEND_API}/sign_in_tokens",
        headers={"Authorization": f"Bearer {_secret_key()}", "Content-Type": "application/json"},
        json={"user_id": user_id, "expires_in_seconds": expires_in_seconds},
        timeout=15,
    )
    resp.raise_for_status()
    return resp.json()["token"]


def qa_user_sign_in_ticket() -> str:
    user_id = find_user_id_by_email("vicequest.qa+preview@example.com")
    if not user_id:
        raise RuntimeError("QA preview user not found in Clerk")
    return mint_sign_in_ticket(user_id)


if __name__ == "__main__":
    import sys

    if len(sys.argv) > 1 and sys.argv[1] == "ticket":
        print(qa_user_sign_in_ticket())
    elif len(sys.argv) > 1 and sys.argv[1] == "token":
        print(qa_user_token())
