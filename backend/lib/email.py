import html
import ipaddress
import logging
import os
import re
from html.parser import HTMLParser
from urllib.parse import urlparse

import httpx
from dotenv import load_dotenv

from lib.db import db

load_dotenv()
logger = logging.getLogger(__name__)
EMAIL_BASE_URL = "https://integrations.emergentagent.com"
_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = ("reply with your password", "reply with the code", "send your password", "cvv", "send us your password", "enter your password below", "confirm your card number", "your full card number", "seed phrase", "recovery phrase", "verify your card", "social security number", "confirm your bank details")
_HOSTISH = re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", re.I)


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == shortener or host.endswith("." + shortener) for shortener in _SHORTENERS)


def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)


class _EmailScan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags: set[str] = set()
        self.urls: list[str] = []
        self.anchors: list[tuple[str, str]] = []
        self._href: str | None = None
        self._text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]):
        self.tags.add(tag.lower())
        self.urls += [value for key, value in attrs if key.lower() in ("href", "src") and value]
        if tag.lower() == "a":
            self._href = dict((key.lower(), value) for key, value in attrs).get("href")
            self._text = []

    def handle_data(self, data: str):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag: str):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []


def _assert_safe_email(subject: str, body: str) -> None:
    scan = _EmailScan()
    scan.feed(body)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email")
    text = f"{subject}\n{body}".lower()
    for phrase in _CRED_ASK:
        if phrase in text:
            raise ValueError(f"Email asks for credentials: {phrase!r}")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://"):
            raise ValueError(f"Email links/assets must be absolute https: {url!r}")
        parsed = urlparse(low)
        if not _host_ok(parsed.hostname or "") or parsed.username is not None:
            raise ValueError(f"Unsafe email URL: {url!r}")
    for href, anchor_text in scan.anchors:
        real = urlparse(href.strip().lower()).hostname or ""
        for match in _HOSTISH.finditer(anchor_text):
            if not _same_site(match.group(1).lower(), real):
                raise ValueError("Anchor text does not match its link")


async def get_verified_email(user_id: str) -> str | None:
    secret = os.environ.get("CLERK_SECRET_KEY", "")
    if not secret:
        return None
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(f"https://api.clerk.com/v1/users/{user_id}", headers={"Authorization": f"Bearer {secret}", "User-Agent": "ViceQuest"})
    if response.status_code >= 400:
        logger.warning("Could not read verified Clerk email for reminder recipient: %s", response.status_code)
        return None
    data = response.json()
    for address in data.get("email_addresses", []):
        if address.get("id") == data.get("primary_email_address_id") and address.get("verification", {}).get("status") == "verified":
            return address.get("email_address")
    return None


async def send_deadline_email(*, user_id: str, mission_title: str, category_name: str, message: str, due_label: str) -> str | None:
    email_key = os.environ.get("EMERGENT_EMAIL_KEY", "")
    from_name = os.environ.get("EMAIL_FROM_NAME", "ViceQuest")
    recipient = await get_verified_email(user_id)
    if not email_key or not recipient:
        logger.warning("Email reminder skipped: managed email key or verified recipient unavailable")
        return None
    subject = f"{mission_title} — a quick ViceQuest reminder"
    body = f"<table role=\"presentation\" width=\"100%\"><tr><td style=\"padding:24px;font-family:Arial,sans-serif;background:#110e1a;color:#f8f4fb\"><p style=\"color:#ff2a85;font-size:12px;letter-spacing:2px;text-transform:uppercase\">ViceQuest / {html.escape(category_name)}</p><h1 style=\"font-size:22px;margin:12px 0\">{html.escape(message)}</h1><p style=\"color:#c4bfc9\">{html.escape(due_label)}</p><p style=\"font-size:12px;color:#888\">A friendly reminder from ViceQuest. No reply needed.</p></td></tr></table>"
    _assert_safe_email(subject, body)
    payload = {"to": [recipient], "subject": subject, "html": body, "from_name": from_name}
    reply_to = os.environ.get("EMAIL_REPLY_TO")
    if reply_to:
        payload["contact_email"] = reply_to
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.post(f"{EMAIL_BASE_URL}/api/v1/email/send", headers={"X-Email-Key": email_key}, json=payload)
        response.raise_for_status()
        return response.json().get("id")
    except httpx.HTTPStatusError as exc:
        logger.warning("Email reminder failed: %s", exc.response.status_code)
        return None
    except Exception as exc:
        logger.warning("Email reminder failed: %s", exc)
        return None

async def send_simple_email(*, user_id: str, subject: str, heading: str, detail: str, label: str = "Friends") -> str | None:
    """A short branded ViceQuest email to the user's verified address (used for friend share alerts)."""
    email_key = os.environ.get("EMERGENT_EMAIL_KEY", "")
    recipient = await get_verified_email(user_id)
    if not email_key or not recipient:
        logger.warning("Email skipped: managed email key or verified recipient unavailable")
        return None
    body = f"<table role=\"presentation\" width=\"100%\"><tr><td style=\"padding:24px;font-family:Arial,sans-serif;background:#110e1a;color:#f8f4fb\"><p style=\"color:#ff2a85;font-size:12px;letter-spacing:2px;text-transform:uppercase\">ViceQuest / {html.escape(label)}</p><h1 style=\"font-size:22px;margin:12px 0\">{html.escape(heading)}</h1><p style=\"color:#c4bfc9\">{html.escape(detail)}</p><p style=\"font-size:12px;color:#888\">Sent by ViceQuest. No reply needed.</p></td></tr></table>"
    _assert_safe_email(subject, body)
    payload = {"to": [recipient], "subject": subject, "html": body, "from_name": os.environ.get("EMAIL_FROM_NAME", "ViceQuest")}
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.post(f"{EMAIL_BASE_URL}/api/v1/email/send", headers={"X-Email-Key": email_key}, json=payload)
        response.raise_for_status()
        return response.json().get("id")
    except Exception as exc:
        logger.warning("Email failed: %s", exc)
        return None
