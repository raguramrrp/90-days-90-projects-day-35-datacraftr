from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_project_access
from app.core.storage import get_storage
from app.database.models import (
    AISuggestion,
    DatasetFile,
    ImageAnnotation,
    Label,
    TextAnnotation,
    User,
)
from app.database.session import get_db
from app.schemas.workflows import AIRunRequest, AIRunResponse, AISuggestionOut
from app.services.activity import log_activity
from app.services.ai_engine import get_ai_status, run_ai_suggestions

router = APIRouter(tags=["ai"])


def _serialize_suggestion(db: Session, sugg: AISuggestion) -> AISuggestionOut:
    df = db.get(DatasetFile, sugg.file_id)
    out = AISuggestionOut.model_validate(sugg)
    out.filename = df.filename if df else None
    return out


@router.get("/ai/status")
def ai_status(_user: User = Depends(get_current_user)):
    return get_ai_status()


@router.get("/projects/{project_id}/ai/suggestions", response_model=list[AISuggestionOut])
def list_suggestions(
    project_id: int,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    file_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, None, db, user)
    stmt = select(AISuggestion).where(AISuggestion.project_id == project.id).order_by(AISuggestion.created_at.desc())
    if status_filter:
        stmt = stmt.where(AISuggestion.status == status_filter)
    if file_id is not None:
        stmt = stmt.where(AISuggestion.file_id == file_id)
    items = db.scalars(stmt).all()
    return [_serialize_suggestion(db, s) for s in items]


@router.post("/projects/{project_id}/ai/suggest", response_model=AIRunResponse)
def generate_suggestions(
    project_id: int,
    payload: AIRunRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)
    stmt = select(DatasetFile).where(DatasetFile.project_id == project.id)
    if payload.file_ids:
        stmt = stmt.where(DatasetFile.id.in_(payload.file_ids))
    else:
        stmt = stmt.where(DatasetFile.annotation_status == "unannotated").limit(20)
    files = db.scalars(stmt).all()
    if not files:
        return AIRunResponse(
            status="completed",
            model_name="none",
            message="No target dataset files selected or remaining unannotated.",
            suggestions_created=0,
            suggestions=[],
        )

    storage = get_storage()
    res = run_ai_suggestions(
        db,
        storage,
        project_id=project.id,
        files=list(files),
        task_mode=payload.task_mode,
        confidence_threshold=payload.confidence_threshold,
    )
    if res["suggestions_created"] > 0:
        log_activity(
            db,
            project_id=project.id,
            user_id=user.id,
            action="ai.suggest",
            entity_type="ai_suggestion",
            summary=f"Generated {res['suggestions_created']} AI suggestions ({res['model_name']})",
        )
    db.commit()
    return AIRunResponse(
        status=res["status"],
        model_name=res["model_name"],
        message=res["message"],
        suggestions_created=res["suggestions_created"],
        suggestions=[_serialize_suggestion(db, s) for s in res["suggestions"]],
    )


@router.post("/ai/suggestions/{suggestion_id}/accept", response_model=AISuggestionOut)
def accept_suggestion(
    suggestion_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    sugg = db.get(AISuggestion, suggestion_id)
    if sugg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="AI suggestion not found.")
    require_project_access(sugg.project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)

    if sugg.status != "pending":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Suggestion is already {sugg.status}.")

    # Find or create matching project label
    lbl = db.scalar(
        select(Label).where(Label.project_id == sugg.project_id, Label.name.ilike(sugg.suggested_label_name))
    )
    if lbl is None:
        palette = ["#28C7E8", "#7955F5", "#20D6B0", "#318BFF", "#28D69A", "#F59E0B"]
        existing_cnt = len(db.scalars(select(Label.id).where(Label.project_id == sugg.project_id)).all())
        lbl = Label(
            project_id=sugg.project_id,
            name=sugg.suggested_label_name[:80],
            color=palette[existing_cnt % len(palette)],
        )
        db.add(lbl)
        db.flush()

    df = db.get(DatasetFile, sugg.file_id)
    if sugg.modality == "image":
        ann = ImageAnnotation(
            file_id=sugg.file_id,
            project_id=sugg.project_id,
            label_id=lbl.id,
            tool_type=sugg.tool_or_type,
            geometry_json=sugg.payload_json,
            color=lbl.color,
            review_status="pending",  # Never auto-approved as human review!
            is_ai_generated=True,
            confidence=sugg.confidence,
            created_by_id=user.id,
        )
        db.add(ann)
    else:
        p = sugg.payload_json or {}
        ann = TextAnnotation(
            file_id=sugg.file_id,
            project_id=sugg.project_id,
            label_id=lbl.id,
            annotation_type=sugg.tool_or_type,
            start_offset=p.get("start_offset"),
            end_offset=p.get("end_offset"),
            selected_text=p.get("selected_text"),
            sentiment_value=p.get("sentiment_value"),
            review_status="pending",
            is_ai_generated=True,
            confidence=sugg.confidence,
            created_by_id=user.id,
        )
        db.add(ann)

    if df and df.annotation_status == "unannotated":
        df.annotation_status = "annotated"

    sugg.status = "accepted"
    sugg.reviewed_by_id = user.id
    log_activity(
        db,
        project_id=sugg.project_id,
        user_id=user.id,
        action="ai.suggestion.accept",
        entity_type="ai_suggestion",
        entity_id=sugg.id,
        summary=f"Accepted AI suggestion '{sugg.suggested_label_name}' into pending review",
    )
    db.commit()
    db.refresh(sugg)
    return _serialize_suggestion(db, sugg)


@router.post("/ai/suggestions/{suggestion_id}/reject", response_model=AISuggestionOut)
def reject_suggestion(
    suggestion_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    sugg = db.get(AISuggestion, suggestion_id)
    if sugg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="AI suggestion not found.")
    require_project_access(sugg.project_id, {"Administrator", "Project Manager", "Annotator", "Reviewer"}, db, user)

    if sugg.status != "pending":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Suggestion is already {sugg.status}.")

    sugg.status = "rejected"
    sugg.reviewed_by_id = user.id
    db.commit()
    db.refresh(sugg)
    return _serialize_suggestion(db, sugg)
