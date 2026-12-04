from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_project_access
from app.database.models import DatasetFile, QualityIssue, User
from app.database.session import get_db
from app.schemas.workflows import QualityIssueOut, QualitySummaryOut
from app.services.activity import log_activity
from app.services.quality_engine import compute_quality_summary, run_quality_checks

router = APIRouter(tags=["quality"])


def _serialize_summary(db: Session, summary: dict) -> QualitySummaryOut:
    fmap = {f.id: f.filename for f in db.scalars(select(DatasetFile).where(DatasetFile.project_id == summary["project_id"])).all()}
    issues_out = []
    for issue in summary["issues"]:
        out = QualityIssueOut.model_validate(issue)
        out.filename = fmap.get(issue.file_id) if issue.file_id else None
        issues_out.append(out)
    return QualitySummaryOut(
        project_id=summary["project_id"],
        quality_score=summary["quality_score"],
        formula_explanation=summary["formula_explanation"],
        checks=summary["checks"],
        open_high=summary["open_high"],
        open_medium=summary["open_medium"],
        open_low=summary["open_low"],
        total_open=summary["total_open"],
        issues=issues_out,
    )


@router.get("/projects/{project_id}/quality", response_model=QualitySummaryOut)
def get_quality_summary(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    project, _ = require_project_access(project_id, None, db, user)
    summary = compute_quality_summary(db, project.id)
    return _serialize_summary(db, summary)


@router.post("/projects/{project_id}/quality/check", response_model=QualitySummaryOut)
def trigger_quality_check(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager", "Annotator", "Reviewer"}, db, user)
    issues = run_quality_checks(db, project.id)
    log_activity(
        db,
        project_id=project.id,
        user_id=user.id,
        action="quality.check",
        entity_type="project",
        entity_id=project.id,
        summary=f"Quality inspection ran on '{project.name}' ({len(issues)} issue(s) found)",
    )
    db.commit()
    summary = compute_quality_summary(db, project.id)
    return _serialize_summary(db, summary)


@router.post("/quality/issues/{issue_id}/resolve", response_model=QualityIssueOut)
def resolve_issue(issue_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    issue = db.get(QualityIssue, issue_id)
    if issue is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quality issue not found.")
    require_project_access(issue.project_id, {"Administrator", "Project Manager", "Reviewer"}, db, user)
    issue.status = "resolved"
    issue.resolved_by_id = user.id
    db.commit()
    db.refresh(issue)
    return QualityIssueOut.model_validate(issue)


@router.post("/quality/issues/{issue_id}/dismiss", response_model=QualityIssueOut)
def dismiss_issue(issue_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    issue = db.get(QualityIssue, issue_id)
    if issue is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quality issue not found.")
    require_project_access(issue.project_id, {"Administrator", "Project Manager", "Reviewer"}, db, user)
    issue.status = "dismissed"
    issue.resolved_by_id = user.id
    db.commit()
    db.refresh(issue)
    return QualityIssueOut.model_validate(issue)
