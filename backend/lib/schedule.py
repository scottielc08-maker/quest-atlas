"""Occurrence maths for single, recurring and multi-date missions, in the mission's own timezone."""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo


def _utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _zone(name: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except Exception:
        return ZoneInfo("UTC")


def is_event(mission: dict) -> bool:
    return mission.get("due_date") is not None and not mission.get("is_deadline")


def occurrences(mission: dict, start: datetime, end: datetime) -> list[datetime]:
    """Start times (UTC) of every occurrence that is still running at `start` or begins before `end`."""
    base = _utc(mission.get("due_date"))
    if base is None:
        return []
    duration = (_utc(mission.get("end_date")) - base) if mission.get("end_date") else timedelta(0)
    duration = max(duration, timedelta(0))
    kind = mission.get("schedule_type", "single")
    if kind == "recurring" and mission.get("recurrence_freq"):
        tz = _zone(mission.get("timezone"))
        local_base = base.astimezone(tz)
        day = max(local_base.date(), (start - duration).astimezone(tz).date())
        last = end.astimezone(tz).date()
        weekdays, month_days = set(mission.get("recurrence_weekdays") or []), set(mission.get("recurrence_month_days") or [])
        found = []
        while day <= last and len(found) < 400:
            hit = day.weekday() in weekdays if mission["recurrence_freq"] == "weekly" else day.day in month_days
            if hit:
                found.append(datetime.combine(day, local_base.timetz().replace(tzinfo=None), tz).astimezone(timezone.utc))
            day += timedelta(days=1)
    else:
        found = [base] + ([_utc(d) for d in mission.get("extra_dates") or []] if kind == "multiple" else [])
    return sorted(o for o in found if o + duration >= start and o < end)


def next_occurrence(mission: dict, now: datetime | None = None) -> datetime | None:
    now = now or datetime.now(timezone.utc)
    upcoming = occurrences(mission, now, now + timedelta(days=400))
    if upcoming:
        return upcoming[0]
    # A finished one-off event keeps its date so it can still show as overdue.
    return _utc(mission.get("due_date")) if mission.get("schedule_type", "single") == "single" else None


def local_label(moment: datetime, tz_name: str | None, all_day: bool = False) -> tuple[str, str]:
    local = moment.astimezone(_zone(tz_name))
    return local.strftime("%a %b %-d"), ("all day" if all_day else local.strftime("%-I:%M %p").lower())
