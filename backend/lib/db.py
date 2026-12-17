"""Shared Mongo handle — import `client`/`db` from here (server.py, routers, seed.py)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent.parent / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

logger = logging.getLogger(__name__)

# One entry per collection: every field a route filters, sorts, or dedupes on. Applied by ensure_indexes() at startup.
INDEXES: dict[str, list[IndexModel]] = {
    "status_checks": [IndexModel([("timestamp", DESCENDING)], name="timestamp_desc")],
    "categories": [IndexModel([("id", ASCENDING)], name="category_id", unique=True), IndexModel([("user_id", ASCENDING), ("name", ASCENDING)], name="category_user_name", unique=True)],
    "missions": [IndexModel([("id", ASCENDING)], name="mission_id", unique=True), IndexModel([("user_id", ASCENDING), ("due_date", ASCENDING)], name="mission_user_due")],
    "notifications": [IndexModel([("id", ASCENDING)], name="notification_id", unique=True), IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="notification_user_created")],
    "cron_runs": [IndexModel([("id", ASCENDING)], name="cron_run_id", unique=True)],
    "profiles": [IndexModel([("user_id", ASCENDING)], name="profile_user")],
    "places": [IndexModel([("user_id", ASCENDING)], name="place_user")],
    "stats": [IndexModel([("user_id", ASCENDING)], name="stat_user")],
    "push_subscriptions": [IndexModel([("id", ASCENDING)], name="push_id", unique=True), IndexModel([("user_id", ASCENDING)], name="push_user")],
    "friends": [IndexModel([("id", ASCENDING)], name="friend_id", unique=True), IndexModel([("user_id", ASCENDING), ("friend_user_id", ASCENDING)], name="friend_pair", unique=True), IndexModel([("friend_user_id", ASCENDING), ("allow_location", ASCENDING)], name="friend_target_location")],
    "shares": [IndexModel([("id", ASCENDING)], name="share_id", unique=True), IndexModel([("recipient_id", ASCENDING), ("status", ASCENDING)], name="share_recipient_status")],
    "locations": [IndexModel([("user_id", ASCENDING)], name="location_user", unique=True)],
    "friend_invites": [IndexModel([("token", ASCENDING)], name="invite_token", unique=True), IndexModel([("expires_at", ASCENDING)], name="invite_ttl", expireAfterSeconds=0)],
    "geocode_cache": [IndexModel([("query", ASCENDING)], name="geocode_query", unique=True)],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)
