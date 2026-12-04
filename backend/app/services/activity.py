from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.database.models import ActivityLog


def log_activity(
    db: Session,
    *,
    action: str,
    entity_type: str,
    summary: str,
    project_id: Optional[int] = None,
    user_id: Optional[int] = None,
    entity_id: Optional[int] = None,
    metadata: Optional[dict[str, Any]] = None,
) -> ActivityLog:
    entry = ActivityLog(
        project_id=project_id,
        user_id=user_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        summary=summary[:255],
        metadata_json=metadata or {},
    )
    db.add(entry)
    return entry
