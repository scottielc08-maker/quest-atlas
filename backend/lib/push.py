import asyncio
import json
import logging
import os

from pywebpush import WebPushException, webpush

from lib.db import db

logger = logging.getLogger(__name__)


def _send(sub: dict, payload: dict) -> int:
    try:
        webpush(
            subscription_info={"endpoint": sub["endpoint"], "keys": sub["keys"]},
            data=json.dumps(payload),
            vapid_private_key=os.environ["VAPID_PRIVATE_KEY"],
            vapid_claims={"sub": os.environ.get("VAPID_SUBJECT", "mailto:reminders@vicequest.app")},
            ttl=3600,
        )
        return 201
    except WebPushException as exc:
        return exc.response.status_code if exc.response is not None else 500


async def send_push(user_id: str, title: str, body: str, tag: str, url: str = "/") -> int:
    """Send to every device the user subscribed; prune subscriptions the browser has revoked. Returns devices reached."""
    if not os.environ.get("VAPID_PRIVATE_KEY"):
        return 0
    sent = 0
    async for sub in db.push_subscriptions.find({"user_id": user_id}):
        status = await asyncio.to_thread(_send, sub, {"title": title, "body": body, "tag": tag, "url": url})
        if status in (404, 410):
            await db.push_subscriptions.delete_one({"id": sub["id"]})
        elif status < 300:
            sent += 1
        else:
            logger.warning("Push delivery failed with status %s", status)
    return sent
