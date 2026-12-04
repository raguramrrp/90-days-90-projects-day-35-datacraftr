from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_project_access
from app.core.storage import get_storage
from app.database.models import ExportJob, User
from app.database.session import get_db
from app.schemas.workflows import ExportCreate, ExportJobOut
from app.services.activity import log_activity
from app.services.export_engine import create_export_job

router = APIRouter(tags=["exports"])


@router.get("/projects/{project_id}/exports", response_model=list[ExportJobOut])
def list_exports(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    project, _ = require_project_access(project_id, None, db, user)
    jobs = db.scalars(
        select(ExportJob).where(ExportJob.project_id == project.id).order_by(ExportJob.created_at.desc())
    ).all()
    return [ExportJobOut.model_validate(j) for j in jobs]


@router.post("/projects/{project_id}/exports", response_model=ExportJobOut, status_code=status.HTTP_201_CREATED)
def run_export(
    project_id: int,
    payload: ExportCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager", "Reviewer", "Annotator"}, db, user)
    storage = get_storage()
    try:
        job = create_export_job(
            db,
            storage,
            project=project,
            export_format=payload.format,
            selected_classes=payload.selected_classes,
            selected_splits=payload.selected_splits,
            reviewed_only=payload.reviewed_only,
            include_files=payload.include_files,
            version_id=payload.version_id,
            user_id=user.id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    log_activity(
        db,
        project_id=project.id,
        user_id=user.id,
        action="export.create",
        entity_type="export_job",
        entity_id=job.id,
        summary=f"Exported '{project.name}' as {payload.format} ({job.item_count} items)",
    )
    db.commit()
    db.refresh(job)
    return ExportJobOut.model_validate(job)


@router.get("/exports/{job_id}/download")
def download_export(job_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    job = db.get(ExportJob, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Export job not found.")
    require_project_access(job.project_id, None, db, user)
    storage = get_storage()
    try:
        data = storage.read_bytes(job.storage_key)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Export artifact not found on disk.") from exc

    ext = job.storage_key.split(".")[-1]
    media_map = {
        "zip": "application/zip",
        "json": "application/json",
        "jsonl": "application/x-ndjson",
        "csv": "text/csv",
    }
    filename = f"datacraftr_project_{job.project_id}_{job.format}_{job.id}.{ext}"
    return Response(
        content=data,
        media_type=media_map.get(ext, "application/octet-stream"),
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
