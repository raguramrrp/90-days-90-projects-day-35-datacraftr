from __future__ import annotations

import json
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_project_access
from app.core.config import get_settings
from app.core.storage import get_storage
from app.database.models import (
    Dataset,
    DatasetFile,
    ImageAnnotation,
    TextAnnotation,
    User,
)
from app.database.session import get_db
from app.schemas.dataset import DatasetFileOut, DatasetFileUpdate, DatasetOut, ImportResultOut
from app.services.activity import log_activity
from app.services.importer import import_uploaded_files, preview_tabular_bytes

router = APIRouter(tags=["datasets"])


def _serialize_file(db: Session, df: DatasetFile) -> DatasetFileOut:
    img_cnt = db.scalar(select(func.count(ImageAnnotation.id)).where(ImageAnnotation.file_id == df.id)) or 0
    txt_cnt = db.scalar(select(func.count(TextAnnotation.id)).where(TextAnnotation.file_id == df.id)) or 0
    out = DatasetFileOut.model_validate(df)
    out.annotation_count = img_cnt + txt_cnt
    return out


@router.post("/datasets/preview")
async def preview_file(
    file: UploadFile = File(...),
    _user: User = Depends(get_current_user),
):
    raw = await file.read()
    try:
        return preview_tabular_bytes(file.filename or "upload.csv", raw)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/projects/{project_id}/datasets/import", response_model=ImportResultOut, status_code=status.HTTP_201_CREATED)
async def import_dataset_files(
    project_id: int,
    files: list[UploadFile] = File(...),
    dataset_name: str = Form(default="Imported Dataset"),
    default_split: str = Form(default="train"),
    column_mapping_json: str = Form(default="{}"),
    skip_duplicates: bool = Form(default=True),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)
    settings = get_settings()
    max_bytes = settings.UPLOAD_MAX_SIZE_MB * 1024 * 1024

    try:
        col_mapping = json.loads(column_mapping_json) if column_mapping_json else {}
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid column_mapping_json.") from exc

    file_tuples: list[tuple[str, bytes]] = []
    for f in files:
        raw = await f.read()
        if len(raw) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File '{f.filename}' exceeds max upload size ({settings.UPLOAD_MAX_SIZE_MB} MB).",
            )
        file_tuples.append((f.filename or "file", raw))

    storage = get_storage()
    try:
        res = import_uploaded_files(
            db,
            storage,
            project_id=project.id,
            dataset_name=dataset_name,
            files=file_tuples,
            default_split=default_split if default_split in {"train", "val", "test", "unassigned"} else "train",
            column_mapping=col_mapping,
            skip_duplicates=skip_duplicates,
            user_id=user.id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    imported_files = res["imported_files"]
    log_activity(
        db,
        project_id=project.id,
        user_id=user.id,
        action="dataset.import",
        entity_type="dataset",
        entity_id=res["dataset"].id,
        summary=f"Imported {len(imported_files)} sample(s) into '{res['dataset'].name}'",
        metadata={"duplicates": res["duplicate_count"], "errors": len(res["errors"])},
    )
    db.commit()

    return ImportResultOut(
        dataset_id=res["dataset"].id,
        imported_count=len(imported_files),
        duplicate_count=res["duplicate_count"],
        rejected_count=len(res["errors"]),
        imported_files=[_serialize_file(db, df) for df in imported_files],
        errors=res["errors"],
    )


@router.get("/projects/{project_id}/datasets", response_model=list[DatasetOut])
def list_datasets(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    project, _ = require_project_access(project_id, None, db, user)
    datasets = db.scalars(select(Dataset).where(Dataset.project_id == project.id).order_by(Dataset.created_at.desc())).all()
    out: list[DatasetOut] = []
    for ds in datasets:
        cnt = db.scalar(select(func.count(DatasetFile.id)).where(DatasetFile.dataset_id == ds.id)) or 0
        item = DatasetOut.model_validate(ds)
        item.file_count = cnt
        out.append(item)
    return out


@router.get("/projects/{project_id}/files", response_model=list[DatasetFileOut])
def list_project_files(
    project_id: int,
    modality: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    split: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, None, db, user)
    stmt = select(DatasetFile).where(DatasetFile.project_id == project.id).order_by(DatasetFile.id.asc())
    if modality:
        stmt = stmt.where(DatasetFile.modality == modality)
    if status_filter:
        stmt = stmt.where(DatasetFile.annotation_status == status_filter)
    if split:
        stmt = stmt.where(DatasetFile.split == split)
    if search:
        stmt = stmt.where(DatasetFile.filename.ilike(f"%{search.strip()}%"))

    files = db.scalars(stmt).all()
    return [_serialize_file(db, f) for f in files]


@router.get("/files/{file_id}", response_model=DatasetFileOut)
def get_file_detail(file_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    df = db.get(DatasetFile, file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    require_project_access(df.project_id, None, db, user)
    return _serialize_file(db, df)


@router.get("/files/{file_id}/raw")
def get_file_raw(
    file_id: int,
    thumb: bool = Query(default=False),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    df = db.get(DatasetFile, file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    require_project_access(df.project_id, None, db, user)
    storage = get_storage()
    key = df.thumbnail_key if (thumb and df.thumbnail_key) else df.storage_key
    try:
        data = storage.read_bytes(key)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file bytes missing.") from exc
    media_type = "image/jpeg" if (thumb and df.thumbnail_key) else df.mime_type
    return Response(content=data, media_type=media_type)


@router.patch("/files/{file_id}", response_model=DatasetFileOut)
def update_file(
    file_id: int,
    payload: DatasetFileUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    df = db.get(DatasetFile, file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    require_project_access(df.project_id, {"Administrator", "Project Manager", "Annotator", "Reviewer"}, db, user)
    if payload.split is not None:
        df.split = payload.split
    if payload.annotation_status is not None:
        df.annotation_status = payload.annotation_status
    db.commit()
    db.refresh(df)
    return _serialize_file(db, df)


@router.delete("/files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_file(
    file_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    df = db.get(DatasetFile, file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    require_project_access(df.project_id, {"Administrator", "Project Manager"}, db, user)
    storage = get_storage()
    storage.delete(df.storage_key)
    if df.thumbnail_key:
        storage.delete(df.thumbnail_key)
    db.delete(df)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
