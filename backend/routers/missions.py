import base64
import json
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Annotated

from emergentintegrations.llm.chat import ImageContent, LlmChat, StreamDone, TextDelta, UserMessage
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pymongo import ReturnDocument

from clerk_auth import require_user
from lib.db import db
from models.missions import (
    Category,
    CategoryCreate,
    Mission,
    MissionCreate,
    MissionPatch,
    Notification,
    NotificationPatch,
    PosterExtraction,
)

router = APIRouter()
CurrentUser = Annotated[dict, Depends(require_user)]


def _without_id(document: dict | None) -> dict | None:
    if document is None:
        return None
    document.pop("_id", None)
    return document


@router.get("/categories", response_model=list[Category])
async def list_categories(user: CurrentUser):
    docs = await db.categories.find({"user_id": user["user_id"]}).sort("created_at", 1).to_list(100)
    return [Category(**_without_id(doc)) for doc in docs]


@router.post("/categories", response_model=Category)
async def create_category(body: CategoryCreate, user: CurrentUser):
    existing = await db.categories.find_one({"user_id": user["user_id"], "name": body.name.strip()})
    if existing:
        raise HTTPException(status_code=409, detail="Section already exists")
    category = Category(name=body.name.strip(), color=body.color, user_id=user["user_id"])
    await db.categories.insert_one(category.model_dump())
    return category


@router.delete("/categories/{category_id}", status_code=204)
async def delete_category(category_id: str, user: CurrentUser):
    count = await db.categories.delete_one({"id": category_id, "user_id": user["user_id"]})
    if count.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Section not found")


@router.get("/missions", response_model=list[Mission])
async def list_missions(user: CurrentUser):
    docs = await db.missions.find({"user_id": user["user_id"]}).sort([("status", 1), ("due_date", 1)]).to_list(1000)
    return [Mission(**_without_id(doc)) for doc in docs]


@router.post("/missions", response_model=Mission)
async def create_mission(body: MissionCreate, user: CurrentUser):
    category = await db.categories.find_one({"id": body.category_id, "user_id": user["user_id"]})
    if category is None:
        raise HTTPException(status_code=400, detail="Create or select one of your sections first")
    mission = Mission(**body.model_dump(), user_id=user["user_id"])
    await db.missions.insert_one(mission.model_dump())
    return mission


@router.patch("/missions/{mission_id}", response_model=Mission)
async def update_mission(mission_id: str, body: MissionPatch, user: CurrentUser):
    changes = body.model_dump(exclude_unset=True)
    if "category_id" in changes:
        category = await db.categories.find_one({"id": changes["category_id"], "user_id": user["user_id"]})
        if category is None:
            raise HTTPException(status_code=400, detail="Section not found")
    changes["updated_at"] = datetime.utcnow()
    updated = await db.missions.find_one_and_update(
        {"id": mission_id, "user_id": user["user_id"]},
        {"$set": changes},
        projection={"_id": 0},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="Mission not found")
    return Mission(**updated)


@router.delete("/missions/{mission_id}", status_code=204)
async def delete_mission(mission_id: str, user: CurrentUser):
    result = await db.missions.delete_one({"id": mission_id, "user_id": user["user_id"]})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Mission not found")
    await db.notifications.delete_many({"mission_id": mission_id, "user_id": user["user_id"]})


@router.get("/notifications", response_model=list[Notification])
async def list_notifications(user: CurrentUser):
    docs = await db.notifications.find({"user_id": user["user_id"]}).sort("created_at", -1).to_list(50)
    return [Notification(**_without_id(doc)) for doc in docs]


@router.patch("/notifications/{notification_id}", response_model=Notification)
async def mark_notification(notification_id: str, body: NotificationPatch, user: CurrentUser):
    updated = await db.notifications.find_one_and_update(
        {"id": notification_id, "user_id": user["user_id"]},
        {"$set": body.model_dump()},
        projection={"_id": 0},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    return Notification(**updated)


def _parse_json(text: str) -> dict:
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    candidate = fenced.group(1) if fenced else text[text.find("{") : text.rfind("}") + 1]
    if not candidate:
        raise ValueError("No JSON returned")
    return json.loads(candidate)


@router.post("/scanner/extract", response_model=PosterExtraction)
async def extract_poster(user: CurrentUser, image: UploadFile = File(...)):
    if image.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="Upload a JPG, PNG, or WEBP image")
    contents = await image.read()
    if not contents or len(contents) > 12_000_000:
        raise HTTPException(status_code=413, detail="Image must be between 1 byte and 12 MB")
    key = os.environ.get("EMERGENT_LLM_KEY", "")
    if not key:
        raise HTTPException(status_code=503, detail="Poster scanner is not configured yet")
    prompt = (
        "Read this event poster and return ONLY valid JSON with these keys: "
        "title (string), description (string), location (string), event_type (string), "
        "due_date (ISO-8601 datetime with timezone if visible, otherwise null), "
        "confidence (number 0 to 1). Never invent missing facts; use empty strings or null."
    )
    chat = LlmChat(api_key=key, session_id=f"poster-scan-{user['user_id']}-{datetime.now().timestamp()}", system_message=prompt).with_model("openai", "gpt-5.6-terra")
    image_content = ImageContent(image_base64=base64.b64encode(contents).decode("ascii"))
    output: list[str] = []
    async for event in chat.stream_message(UserMessage(text=prompt, file_contents=[image_content])):
        if isinstance(event, TextDelta):
            output.append(event.content)
        elif isinstance(event, StreamDone):
            break
    try:
        return PosterExtraction(**_parse_json("".join(output)))
    except (ValueError, json.JSONDecodeError, TypeError) as exc:
        raise HTTPException(status_code=502, detail="The poster could not be read. Try a clearer image.") from exc
