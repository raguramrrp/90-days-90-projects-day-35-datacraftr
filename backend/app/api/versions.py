from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_project_access
from app.database.models import DatasetVersion, User
from app.database.session import get_db
from app.schemas.workflows import VersionCreate, VersionOut
from app.services.activity import log_activity
from app.services.version_engine import (
    compare_versions,
    create_version_snapshot,
    restore_version_snapshot,
)

router = APIRouter(tags=["versions"])


def _serialize_version(db: Session, ver: DatasetVersion) -> VersionOut:
    creator = db.get(User, ver.created_by_id) if ver.created_by_id else None
    out = VersionOut.model_validate(ver)
    out.created_by_name = creator.full_name if creator else "System"
    return out


@router.get("/projects/{project_id}/versions", response_model=list[VersionOut])
def list_versions(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    project, _ = require_project_access(project_id, None, db, user)
    vers = db.scalars(
        select(DatasetVersion).where(DatasetVersion.project_id == project.id).order_by(DatasetVersion.created_at.desc())
    ).all()
    return [_serialize_version(db, v) for v in vers]


@router.post("/projects/{project_id}/versions", response_model=VersionOut, status_code=status.HTTP_201_CREATED)
def create_version(
    project_id: int,
    payload: VersionCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)
    if payload.version_number:
        dup = db.scalar(
            select(DatasetVersion).where(
                DatasetVersion.project_id == project.id,
                DatasetVersion.version_number == payload.version_number.strip(),
            )
        )
        if dup:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Version number already exists; previous versions cannot be overwritten.",
            )

    ver = create_version_snapshot(
        db,
        project_id=project.id,
        version_number=payload.version_number,
        change_summary=payload.change_summary.strip(),
        user_id=user.id,
    )
    log_activity(
        db,
        project_id=project.id,
        user_id=user.id,
        action="version.create",
        entity_type="dataset_version",
        entity_id=ver.id,
        summary=f"Created dataset version {ver.version_number}",
    )
    db.commit()
    db.refresh(ver)
    return _serialize_version(db, ver)


@router.get("/projects/{project_id}/versions/compare")
def compare_project_versions(
    project_id: int,
    base_id: int = Query(...),
    target_id: int = Query(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, None, db, user)
    v1 = db.get(DatasetVersion, base_id)
    v2 = db.get(DatasetVersion, target_id)
    if v1 is None or v2 is None or v1.project_id != project.id or v2.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Version(s) not found for this project.")
    return compare_versions(v1, v2)


@router.post("/versions/{version_id}/restore")
def restore_version(
    version_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ver = db.get(DatasetVersion, version_id)
    if ver is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset version not found.")
    require_project_access(ver.project_id, {"Administrator", "Project Manager"}, db, user)

    counts = restore_version_snapshot(db, version=ver, user_id=user.id)
    log_activity(
        db,
        project_id=ver.project_id,
        user_id=user.id,
        action="version.restore",
        entity_type="dataset_version",
        entity_id=ver.id,
        summary=f"Restored dataset annotations from {ver.version_number}",
    )
    db.commit()
    return {"restored_version": ver.version_number, **counts}
