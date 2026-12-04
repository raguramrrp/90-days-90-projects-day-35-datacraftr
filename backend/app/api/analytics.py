from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_project_access
from app.database.models import (
    ActivityLog,
    AnnotationTask,
    DatasetFile,
    ImageAnnotation,
    Label,
    Project,
    ProjectMember,
    QualityIssue,
    ReviewRecord,
    TextAnnotation,
    User,
)
from app.database.session import get_db
from app.services.quality_engine import compute_quality_summary

router = APIRouter(tags=["analytics"])


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _accessible_project_ids(db: Session, user: User) -> list[int]:
    if user.global_role == "Administrator":
        return list(db.scalars(select(Project.id)).all())
    member_pids = set(db.scalars(select(ProjectMember.project_id).where(ProjectMember.user_id == user.id)).all())
    owned_pids = set(db.scalars(select(Project.id).where(Project.created_by_id == user.id)).all())
    return sorted(member_pids | owned_pids)


@router.get("/dashboard/overview")
def dashboard_overview(
    days: int = Query(default=7, ge=1, le=365),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    pids = _accessible_project_ids(db, user)
    if not pids:
        return {
            "total_projects": 0,
            "total_samples": 0,
            "annotated_samples": 0,
            "reviewed_samples": 0,
            "quality_score": None,
            "pending_review_count": 0,
            "quality_checks": {
                "valid_annotations": True,
                "no_duplicates": True,
                "balanced_classes": True,
                "no_missing_labels": True,
            },
            "progress_series": [],
            "class_distribution": [],
            "recent_projects": [],
            "pending_tasks": [],
            "recent_activity": [],
        }

    projects = db.scalars(
        select(Project).where(Project.id.in_(pids)).order_by(Project.updated_at.desc())
    ).all()
    files = db.scalars(select(DatasetFile).where(DatasetFile.project_id.in_(pids))).all()
    img_anns = db.scalars(select(ImageAnnotation).where(ImageAnnotation.project_id.in_(pids))).all()
    txt_anns = db.scalars(select(TextAnnotation).where(TextAnnotation.project_id.in_(pids))).all()
    labels = db.scalars(select(Label).where(Label.project_id.in_(pids))).all()

    total_samples = len(files)
    annotated_samples = sum(1 for f in files if f.annotation_status in ("annotated", "reviewed"))
    reviewed_samples = sum(1 for f in files if f.annotation_status == "reviewed")
    pending_review_count = sum(1 for f in files if f.annotation_status == "annotated")

    # Weighted quality score across projects with files
    scores = []
    agg_checks = {
        "valid_annotations": True,
        "no_duplicates": True,
        "balanced_classes": True,
        "no_missing_labels": True,
    }
    for p in projects:
        q = compute_quality_summary(db, p.id)
        if q["quality_score"] is not None:
            scores.append(q["quality_score"])
        for k, v in q["checks"].items():
            if not v:
                agg_checks[k] = False
    overall_quality = round(sum(scores) / len(scores), 1) if scores else None

    # Class distribution from real annotations
    lbl_map = {lbl.id: (lbl.name, lbl.color) for lbl in labels}
    cls_counts: Counter[str] = Counter()
    cls_colors: dict[str, str] = {}
    for a in list(img_anns) + list(txt_anns):
        if a.label_id and a.label_id in lbl_map:
            name, color = lbl_map[a.label_id]
            cls_counts[name] += 1
            cls_colors[name] = color
        elif getattr(a, "sentiment_value", None):
            name = str(a.sentiment_value).title()
            cls_counts[name] += 1
            cls_colors.setdefault(name, "#28C7E8")

    total_cls_anns = sum(cls_counts.values())
    class_distribution = [
        {
            "name": name,
            "count": cnt,
            "percentage": round((cnt / total_cls_anns) * 100, 1) if total_cls_anns else 0.0,
            "color": cls_colors.get(name, "#7955F5"),
        }
        for name, cnt in cls_counts.most_common(6)
    ]

    # Time series over last N days from real annotation & review timestamps
    now = datetime.now(timezone.utc)
    start_day = (now - timedelta(days=days - 1)).date()
    ann_by_day: dict[str, int] = defaultdict(int)
    rev_by_day: dict[str, int] = defaultdict(int)

    for a in list(img_anns) + list(txt_anns):
        d = a.created_at.date() if a.created_at else now.date()
        if d >= start_day:
            ann_by_day[d.isoformat()] += 1

    reviews = db.scalars(select(ReviewRecord).where(ReviewRecord.project_id.in_(pids))).all()
    for r in reviews:
        d = r.created_at.date() if r.created_at else now.date()
        if d >= start_day and r.decision == "approved":
            rev_by_day[d.isoformat()] += 1

    progress_series = []
    if total_samples > 0 or img_anns or txt_anns or reviews:
        for offset in range(days):
            cur = start_day + timedelta(days=offset)
            iso = cur.isoformat()
            label_str = cur.strftime("%a") if days <= 7 else cur.strftime("%b %d")
            progress_series.append({
                "date": iso,
                "label": label_str,
                "annotated": ann_by_day.get(iso, 0),
                "reviewed": rev_by_day.get(iso, 0),
            })

    # Recent projects (top 3 active/recent)
    files_by_proj: dict[int, list[DatasetFile]] = defaultdict(list)
    for f in files:
        files_by_proj[f.project_id].append(f)

    recent_projects = []
    for p in projects[:3]:
        pfiles = files_by_proj.get(p.id, [])
        preview_id = next((f.id for f in pfiles if f.modality == "image"), None)
        recent_projects.append({
            "id": p.id,
            "name": p.name,
            "project_type": p.project_type,
            "status": p.status,
            "item_count": len(pfiles),
            "annotated_count": sum(1 for f in pfiles if f.annotation_status in ("annotated", "reviewed")),
            "preview_file_id": preview_id,
        })

    # Pending tasks
    tasks = db.scalars(
        select(AnnotationTask)
        .where(AnnotationTask.project_id.in_(pids), AnnotationTask.status != "completed")
        .order_by(AnnotationTask.due_date.asc().nullslast(), AnnotationTask.created_at.desc())
        .limit(4)
    ).all()
    proj_map = {p.id: p.name for p in projects}
    pending_tasks = []
    for t in tasks:
        first_file_id = t.file_ids_json[0] if t.file_ids_json else None
        pending_tasks.append({
            "id": t.id,
            "project_id": t.project_id,
            "project_name": proj_map.get(t.project_id, f"Project #{t.project_id}"),
            "title": t.title,
            "priority": t.priority,
            "status": t.status,
            "due_date": t.due_date.isoformat() if t.due_date else None,
            "preview_file_id": first_file_id,
        })

    logs = db.scalars(
        select(ActivityLog)
        .where((ActivityLog.project_id.in_(pids)) | (ActivityLog.project_id.is_(None)))
        .order_by(ActivityLog.created_at.desc())
        .limit(10)
    ).all()
    users_map = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    recent_activity = [
        {
            "id": log_item.id,
            "action": log_item.action,
            "summary": log_item.summary,
            "user_name": users_map.get(log_item.user_id or 0, "System"),
            "project_id": log_item.project_id,
            "created_at": log_item.created_at.isoformat(),
        }
        for log_item in logs
    ]

    return {
        "total_projects": len(projects),
        "total_samples": total_samples,
        "annotated_samples": annotated_samples,
        "reviewed_samples": reviewed_samples,
        "quality_score": overall_quality,
        "pending_review_count": pending_review_count,
        "quality_checks": agg_checks,
        "progress_series": progress_series,
        "class_distribution": class_distribution,
        "recent_projects": recent_projects,
        "pending_tasks": pending_tasks,
        "recent_activity": recent_activity,
    }


@router.get("/analytics/summary")
def full_analytics(
    project_id: Optional[int] = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    label_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    if project_id is not None:
        require_project_access(project_id, None, db, user)
        pids = [project_id]
    else:
        pids = _accessible_project_ids(db, user)

    if not pids:
        return {
            "completion": {"total": 0, "annotated": 0, "reviewed": 0, "rejected": 0, "rate": 0.0},
            "activity_over_time": [],
            "class_distribution": [],
            "annotator_performance": [],
            "quality_trends": [],
            "project_comparison": [],
            "dataset_growth": [],
        }

    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    projects = db.scalars(select(Project).where(Project.id.in_(pids))).all()
    file_stmt = select(DatasetFile).where(DatasetFile.project_id.in_(pids))
    if status_filter:
        file_stmt = file_stmt.where(DatasetFile.annotation_status == status_filter)
    files = db.scalars(file_stmt).all()

    img_stmt = select(ImageAnnotation).where(ImageAnnotation.project_id.in_(pids), ImageAnnotation.created_at >= cutoff)
    txt_stmt = select(TextAnnotation).where(TextAnnotation.project_id.in_(pids), TextAnnotation.created_at >= cutoff)
    if label_id is not None:
        img_stmt = img_stmt.where(ImageAnnotation.label_id == label_id)
        txt_stmt = txt_stmt.where(TextAnnotation.label_id == label_id)

    img_anns = db.scalars(img_stmt).all()
    txt_anns = db.scalars(txt_stmt).all()
    all_anns = list(img_anns) + list(txt_anns)

    total = len(files)
    annotated = sum(1 for f in files if f.annotation_status in ("annotated", "reviewed"))
    reviewed = sum(1 for f in files if f.annotation_status == "reviewed")
    rejected = sum(1 for f in files if f.annotation_status == "rejected")

    # Class counts
    labels = db.scalars(select(Label).where(Label.project_id.in_(pids))).all()
    lbl_map = {lbl.id: (lbl.name, lbl.color) for lbl in labels}
    cls_counts: Counter[str] = Counter()
    cls_colors: dict[str, str] = {}
    for a in all_anns:
        if a.label_id and a.label_id in lbl_map:
            n, c = lbl_map[a.label_id]
            cls_counts[n] += 1
            cls_colors[n] = c

    class_distribution = [
        {"name": n, "samples": c, "color": cls_colors.get(n, "#28C7E8")}
        for n, c in cls_counts.most_common()
    ]

    # Activity over time & Dataset growth
    ann_day: Counter[str] = Counter()
    growth_day: Counter[str] = Counter()
    for a in all_anns:
        ann_day[a.created_at.date().isoformat()] += 1
    for f in files:
        if _as_utc(f.created_at) >= cutoff:
            growth_day[f.created_at.date().isoformat()] += 1

    all_dates = sorted(set(ann_day.keys()) | set(growth_day.keys()))
    cumulative = 0
    activity_over_time = []
    dataset_growth = []
    for d in all_dates:
        cumulative += growth_day.get(d, 0)
        activity_over_time.append({"date": d, "annotations": ann_day.get(d, 0)})
        dataset_growth.append({"date": d, "added": growth_day.get(d, 0), "cumulative": cumulative})

    # Annotator performance & Review acceptance
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    ann_by_user: dict[int, dict[str, int]] = defaultdict(lambda: {"total": 0, "approved": 0, "rejected": 0})
    for a in all_anns:
        uid = a.created_by_id or 0
        ann_by_user[uid]["total"] += 1
        if a.review_status == "approved":
            ann_by_user[uid]["approved"] += 1
        elif a.review_status == "rejected":
            ann_by_user[uid]["rejected"] += 1

    annotator_performance = [
        {
            "user_id": uid,
            "name": users.get(uid, "Unknown"),
            "annotations": st["total"],
            "approved": st["approved"],
            "rejected": st["rejected"],
            "acceptance_rate": round((st["approved"] / max(st["approved"] + st["rejected"], 1)) * 100, 1)
            if (st["approved"] + st["rejected"]) > 0
            else None,
        }
        for uid, st in ann_by_user.items()
    ]

    # Quality issue breakdown
    q_issues = db.scalars(select(QualityIssue).where(QualityIssue.project_id.in_(pids))).all()
    q_by_sev: Counter[str] = Counter(q.severity for q in q_issues if q.status == "open")
    q_by_type: Counter[str] = Counter(q.issue_type for q in q_issues)
    quality_trends = [
        {"category": k.replace("_", " ").title(), "count": v}
        for k, v in q_by_type.most_common()
    ]

    # Project comparison
    f_by_p: dict[int, list[DatasetFile]] = defaultdict(list)
    for f in files:
        f_by_p[f.project_id].append(f)
    project_comparison = []
    for p in projects:
        pf = f_by_p.get(p.id, [])
        qsum = compute_quality_summary(db, p.id)
        project_comparison.append({
            "project_id": p.id,
            "name": p.name,
            "total_files": len(pf),
            "annotated_files": sum(1 for f in pf if f.annotation_status in ("annotated", "reviewed")),
            "reviewed_files": sum(1 for f in pf if f.annotation_status == "reviewed"),
            "quality_score": qsum["quality_score"] or 0.0,
        })

    return {
        "completion": {
            "total": total,
            "annotated": annotated,
            "reviewed": reviewed,
            "rejected": rejected,
            "rate": round((annotated / total) * 100, 1) if total else 0.0,
        },
        "activity_over_time": activity_over_time,
        "class_distribution": class_distribution,
        "annotator_performance": annotator_performance,
        "quality_summary_by_severity": dict(q_by_sev),
        "quality_trends": quality_trends,
        "project_comparison": project_comparison,
        "dataset_growth": dataset_growth,
    }


@router.get("/search")
def global_search(
    q: str = Query(min_length=1, max_length=120),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    pids = _accessible_project_ids(db, user)
    if not pids:
        return {"projects": [], "files": [], "tasks": []}
    pat = f"%{q.strip()}%"
    projects = db.scalars(select(Project).where(Project.id.in_(pids), Project.name.ilike(pat)).limit(5)).all()
    files = db.scalars(select(DatasetFile).where(DatasetFile.project_id.in_(pids), DatasetFile.filename.ilike(pat)).limit(8)).all()
    tasks = db.scalars(select(AnnotationTask).where(AnnotationTask.project_id.in_(pids), AnnotationTask.title.ilike(pat)).limit(5)).all()
    return {
        "projects": [{"id": p.id, "name": p.name, "project_type": p.project_type} for p in projects],
        "files": [{"id": f.id, "filename": f.filename, "project_id": f.project_id, "modality": f.modality} for f in files],
        "tasks": [{"id": t.id, "title": t.title, "project_id": t.project_id, "status": t.status} for t in tasks],
    }
