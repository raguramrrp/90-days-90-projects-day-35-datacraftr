from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.storage import get_storage
from app.database.models import DatasetFile, ImageAnnotation, Project, TextAnnotation, User
from app.database.session import get_db
from app.services.ai_engine import get_ai_status

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("/system")
def system_settings_info(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    storage = get_storage()
    usage_bytes = storage.total_usage_bytes()

    total_projects = db.scalar(select(func.count(Project.id))) or 0
    total_files = db.scalar(select(func.count(DatasetFile.id))) or 0
    total_img_anns = db.scalar(select(func.count(ImageAnnotation.id))) or 0
    total_txt_anns = db.scalar(select(func.count(TextAnnotation.id))) or 0

    return {
        "storage": {
            "backend": settings.STORAGE_BACKEND,
            "local_root": str(settings.resolved_storage_root),
            "usage_bytes": usage_bytes,
            "usage_mb": round(usage_bytes / (1024 * 1024), 2),
            "max_upload_mb": settings.UPLOAD_MAX_SIZE_MB,
        },
        "database": {
            "dialect": "sqlite" if settings.resolved_database_url.startswith("sqlite") else "postgresql",
            "projects": total_projects,
            "files": total_files,
            "annotations": total_img_anns + total_txt_anns,
        },
        "ai": get_ai_status(),
        "shortcuts": [
            {"key": "B", "action": "Bounding Box tool"},
            {"key": "P", "action": "Polygon tool"},
            {"key": "K", "action": "Keypoint tool"},
            {"key": "C", "action": "Image Classification"},
            {"key": "M", "action": "Segmentation Mask"},
            {"key": "Ctrl+Z", "action": "Undo annotation edit"},
            {"key": "Ctrl+Y", "action": "Redo annotation edit"},
            {"key": "Ctrl+S", "action": "Save / commit changes"},
            {"key": "Left / Right", "action": "Previous / Next sample"},
            {"key": "+ / - / 0", "action": "Zoom in / Zoom out / Fit screen"},
            {"key": "Delete", "action": "Delete selected annotation"},
        ],
        "user_role": user.global_role,
    }
