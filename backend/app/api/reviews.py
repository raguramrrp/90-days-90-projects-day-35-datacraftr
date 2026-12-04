from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_project_access
from app.database.models import (
    DatasetFile,
    ImageAnnotation,
    Project,
    ProjectMember,
    ReviewRecord,
    TextAnnotation,
    User,
)
from app.database.session import get_db
from app.schemas.workflows import BulkReviewIn, ReviewDecisionIn, ReviewRecordOut
from app.services.activity import log_activity

router = APIRouter(prefix="/reviews", tags=["reviews"])


@router.get("/queue")
def list_review_queue(
    project_id: Optional[int] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    annotator_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[dict[str, Any]]:
    stmt = select(DatasetFile).order_by(DatasetFile.updated_at.desc())
    if project_id is not None:
        require_project_access(project_id, None, db, user)
        stmt = stmt.where(DatasetFile.project_id == project_id)
    elif user.global_role != "Administrator":
        member_pids = select(ProjectMember.project_id).where(ProjectMember.user_id == user.id)
        owned_pids = select(Project.id).where(Project.created_by_id == user.id)
        stmt = stmt.where((DatasetFile.project_id.in_(member_pids)) | (DatasetFile.project_id.in_(owned_pids)))

    if status_filter:
        stmt = stmt.where(DatasetFile.annotation_status == status_filter)
    else:
        stmt = stmt.where(DatasetFile.annotation_status.in_(["annotated", "reviewed", "rejected"]))

    files = db.scalars(stmt).all()
    project_names = {p.id: p.name for p in db.scalars(select(Project)).all()}
    user_names = {u.id: u.full_name for u in db.scalars(select(User)).all()}

    items: list[dict[str, Any]] = []
    for f in files:
        img_anns = db.scalars(select(ImageAnnotation).where(ImageAnnotation.file_id == f.id)).all()
        txt_anns = db.scalars(select(TextAnnotation).where(TextAnnotation.file_id == f.id)).all()
        all_anns = list(img_anns) + list(txt_anns)
        if not all_anns and f.annotation_status == "unannotated":
            continue
        creator_ids = {a.created_by_id for a in all_anns if a.created_by_id is not None}
        if annotator_id is not None and annotator_id not in creator_ids:
            continue

        latest_rec = db.scalar(
            select(ReviewRecord)
            .where(ReviewRecord.file_id == f.id)
            .order_by(ReviewRecord.created_at.desc())
        )
        annotator_name = user_names.get(next(iter(creator_ids)), "Unknown") if creator_ids else "—"
        items.append({
            "file_id": f.id,
            "filename": f.filename,
            "modality": f.modality,
            "project_id": f.project_id,
            "project_name": project_names.get(f.project_id, f"Project #{f.project_id}"),
            "annotation_status": f.annotation_status,
            "annotation_count": len(all_anns),
            "annotator_name": annotator_name,
            "last_comment": latest_rec.comment if latest_rec else None,
            "last_decision": latest_rec.decision if latest_rec else None,
            "updated_at": f.updated_at.isoformat(),
        })
    return items


def _apply_file_review(
    db: Session,
    *,
    df: DatasetFile,
    reviewer: User,
    decision: str,
    comment: Optional[str],
) -> ReviewRecord:
    prev_status = df.annotation_status
    new_ann_status = "approved" if decision == "approved" else ("rejected" if decision == "rejected" else "needs_correction")
    new_file_status = "reviewed" if decision == "approved" else ("rejected" if decision == "rejected" else "in_progress")

    img_anns = db.scalars(select(ImageAnnotation).where(ImageAnnotation.file_id == df.id)).all()
    txt_anns = db.scalars(select(TextAnnotation).where(TextAnnotation.file_id == df.id)).all()
    for a in img_anns:
        a.review_status = new_ann_status
    for a in txt_anns:
        a.review_status = new_ann_status

    df.annotation_status = new_file_status
    rec = ReviewRecord(
        project_id=df.project_id,
        file_id=df.id,
        reviewer_id=reviewer.id,
        decision=decision,
        previous_status=prev_status,
        comment=comment,
    )
    db.add(rec)
    log_activity(
        db,
        project_id=df.project_id,
        user_id=reviewer.id,
        action=f"review.{decision}",
        entity_type="dataset_file",
        entity_id=df.id,
        summary=f"{decision.replace('_', ' ').title()} annotations on '{df.filename}'",
    )
    return rec


@router.post("/files/{file_id}/decide", response_model=ReviewRecordOut)
def decide_file_review(
    file_id: int,
    payload: ReviewDecisionIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    df = db.get(DatasetFile, file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    require_project_access(df.project_id, {"Administrator", "Project Manager", "Reviewer"}, db, user)

    rec = _apply_file_review(db, df=df, reviewer=user, decision=payload.decision, comment=payload.comment)
    db.commit()
    db.refresh(rec)
    out = ReviewRecordOut.model_validate(rec)
    out.reviewer_name = user.full_name
    return out


@router.post("/bulk", response_model=list[ReviewRecordOut])
def bulk_review(
    payload: BulkReviewIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not payload.file_ids:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No file_ids selected.")
    records: list[ReviewRecord] = []
    for fid in payload.file_ids:
        df = db.get(DatasetFile, fid)
        if df is None:
            continue
        require_project_access(df.project_id, {"Administrator", "Project Manager", "Reviewer"}, db, user)
        records.append(_apply_file_review(db, df=df, reviewer=user, decision=payload.decision, comment=payload.comment))
    db.commit()
    out: list[ReviewRecordOut] = []
    for r in records:
        db.refresh(r)
        item = ReviewRecordOut.model_validate(r)
        item.reviewer_name = user.full_name
        out.append(item)
    return out


@router.get("/files/{file_id}/history", response_model=list[ReviewRecordOut])
def file_review_history(file_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    df = db.get(DatasetFile, file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    require_project_access(df.project_id, None, db, user)
    rows = db.scalars(select(ReviewRecord).where(ReviewRecord.file_id == file_id).order_by(ReviewRecord.created_at.desc())).all()
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    res = []
    for r in rows:
        item = ReviewRecordOut.model_validate(r)
        item.reviewer_name = users.get(r.reviewer_id or 0, "System")
        res.append(item)
    return res
