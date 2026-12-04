from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_project_access
from app.database.models import (
    DatasetFile,
    Label,
    Project,
    ProjectMember,
    User,
)
from app.database.session import get_db
from app.schemas.project import (
    LabelCreate,
    LabelOut,
    LabelUpdate,
    ProjectCreate,
    ProjectMemberIn,
    ProjectMemberOut,
    ProjectOut,
    ProjectUpdate,
)
from app.services.activity import log_activity
from app.services.quality_engine import compute_quality_summary

router = APIRouter(prefix="/projects", tags=["projects"])


def _serialize_project(db: Session, project: Project) -> ProjectOut:
    files = db.scalars(select(DatasetFile).where(DatasetFile.project_id == project.id)).all()
    total_files = len(files)
    annotated_files = sum(1 for f in files if f.annotation_status in ("annotated", "reviewed"))
    reviewed_files = sum(1 for f in files if f.annotation_status == "reviewed")
    preview_id = next((f.id for f in files if f.modality == "image"), None)
    labels = db.scalars(select(Label).where(Label.project_id == project.id).order_by(Label.id.asc())).all()
    qsum = compute_quality_summary(db, project.id)
    return ProjectOut(
        id=project.id,
        name=project.name,
        description=project.description,
        project_type=project.project_type,
        status=project.status,
        settings_json=project.settings_json or {},
        created_by_id=project.created_by_id,
        created_at=project.created_at,
        updated_at=project.updated_at,
        total_files=total_files,
        annotated_files=annotated_files,
        reviewed_files=reviewed_files,
        quality_score=qsum["quality_score"],
        preview_file_id=preview_id,
        labels=[LabelOut.model_validate(lbl) for lbl in labels],
    )


@router.get("", response_model=list[ProjectOut])
def list_projects(
    search: Optional[str] = Query(default=None),
    project_type: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Project).order_by(Project.updated_at.desc())
    if user.global_role != "Administrator":
        member_pids = select(ProjectMember.project_id).where(ProjectMember.user_id == user.id)
        stmt = stmt.where((Project.created_by_id == user.id) | (Project.id.in_(member_pids)))

    if project_type:
        stmt = stmt.where(Project.project_type == project_type)
    if status_filter:
        stmt = stmt.where(Project.status == status_filter)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(Project.name.ilike(pattern) | Project.description.ilike(pattern))

    projects = db.scalars(stmt).all()
    return [_serialize_project(db, p) for p in projects]


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.global_role not in ("Administrator", "Project Manager"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Administrators or Project Managers can create projects.",
        )

    default_settings = {
        "default_tool": "bbox",
        "allow_overlapping_boxes": True,
        "auto_advance": True,
        "min_ai_confidence": 0.45,
    }
    default_settings.update(payload.settings_json or {})

    project = Project(
        name=payload.name.strip(),
        description=payload.description,
        project_type=payload.project_type,
        status="active",
        settings_json=default_settings,
        created_by_id=user.id,
    )
    db.add(project)
    db.flush()

    db.add(
        ProjectMember(
            project_id=project.id,
            user_id=user.id,
            role="Administrator" if user.global_role == "Administrator" else "Project Manager",
        )
    )

    for lbl in payload.initial_labels:
        db.add(
            Label(
                project_id=project.id,
                name=lbl.name.strip(),
                color=lbl.color,
                shortcut_key=lbl.shortcut_key,
                description=lbl.description,
            )
        )

    log_activity(
        db,
        project_id=project.id,
        user_id=user.id,
        action="project.create",
        entity_type="project",
        entity_id=project.id,
        summary=f"Created project '{project.name}' ({project.project_type})",
    )
    db.commit()
    db.refresh(project)
    return _serialize_project(db, project)


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(
    project_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, None, db, user)
    return _serialize_project(db, project)


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(
    project_id: int,
    payload: ProjectUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager"}, db, user)
    if payload.name is not None:
        project.name = payload.name.strip()
    if payload.description is not None:
        project.description = payload.description
    if payload.project_type is not None:
        project.project_type = payload.project_type
    if payload.status is not None:
        project.status = payload.status
    if payload.settings_json is not None:
        merged = dict(project.settings_json or {})
        merged.update(payload.settings_json)
        project.settings_json = merged

    log_activity(
        db,
        project_id=project.id,
        user_id=user.id,
        action="project.update",
        entity_type="project",
        entity_id=project.id,
        summary=f"Updated project '{project.name}'",
    )
    db.commit()
    db.refresh(project)
    return _serialize_project(db, project)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager"}, db, user)
    db.delete(project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Labels ---
@router.get("/{project_id}/labels", response_model=list[LabelOut])
def list_labels(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    project, _ = require_project_access(project_id, None, db, user)
    labels = db.scalars(select(Label).where(Label.project_id == project.id).order_by(Label.id.asc())).all()
    return [LabelOut.model_validate(lbl) for lbl in labels]


@router.post("/{project_id}/labels", response_model=LabelOut, status_code=status.HTTP_201_CREATED)
def create_label(
    project_id: int,
    payload: LabelCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)
    exists = db.scalar(
        select(Label).where(Label.project_id == project.id, func.lower(Label.name) == payload.name.strip().lower())
    )
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Label name already exists in project.")
    lbl = Label(
        project_id=project.id,
        name=payload.name.strip(),
        color=payload.color,
        shortcut_key=payload.shortcut_key,
        description=payload.description,
    )
    db.add(lbl)
    db.commit()
    db.refresh(lbl)
    return LabelOut.model_validate(lbl)


@router.patch("/{project_id}/labels/{label_id}", response_model=LabelOut)
def update_label(
    project_id: int,
    label_id: int,
    payload: LabelUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager"}, db, user)
    lbl = db.get(Label, label_id)
    if lbl is None or lbl.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Label not found.")
    if payload.name is not None:
        lbl.name = payload.name.strip()
    if payload.color is not None:
        lbl.color = payload.color
    if payload.shortcut_key is not None:
        lbl.shortcut_key = payload.shortcut_key
    if payload.description is not None:
        lbl.description = payload.description
    db.commit()
    db.refresh(lbl)
    return LabelOut.model_validate(lbl)


@router.delete("/{project_id}/labels/{label_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_label(
    project_id: int,
    label_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager"}, db, user)
    lbl = db.get(Label, label_id)
    if lbl is None or lbl.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Label not found.")
    db.delete(lbl)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Members & Roles ---
@router.get("/{project_id}/members", response_model=list[ProjectMemberOut])
def list_members(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    project, _ = require_project_access(project_id, None, db, user)
    rows = db.execute(
        select(ProjectMember, User)
        .join(User, User.id == ProjectMember.user_id)
        .where(ProjectMember.project_id == project.id)
        .order_by(ProjectMember.created_at.asc())
    ).all()
    return [
        ProjectMemberOut(
            id=m.id,
            project_id=m.project_id,
            user_id=u.id,
            user_name=u.full_name,
            user_email=u.email,
            role=m.role,
            created_at=m.created_at,
        )
        for m, u in rows
    ]


@router.post("/{project_id}/members", response_model=ProjectMemberOut, status_code=status.HTTP_201_CREATED)
def add_or_update_member(
    project_id: int,
    payload: ProjectMemberIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager"}, db, user)
    target_user = db.scalar(select(User).where(User.email == payload.user_email.strip().lower()))
    if target_user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User with this email was not found.")

    member = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project.id,
            ProjectMember.user_id == target_user.id,
        )
    )
    if member is None:
        member = ProjectMember(project_id=project.id, user_id=target_user.id, role=payload.role)
        db.add(member)
    else:
        member.role = payload.role

    log_activity(
        db,
        project_id=project.id,
        user_id=user.id,
        action="member.assign",
        entity_type="project_member",
        summary=f"Assigned {target_user.full_name} as {payload.role}",
    )
    db.commit()
    db.refresh(member)
    return ProjectMemberOut(
        id=member.id,
        project_id=member.project_id,
        user_id=target_user.id,
        user_name=target_user.full_name,
        user_email=target_user.email,
        role=member.role,
        created_at=member.created_at,
    )


@router.delete("/{project_id}/members/{member_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(
    project_id: int,
    member_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(project_id, {"Administrator", "Project Manager"}, db, user)
    member = db.get(ProjectMember, member_id)
    if member is None or member.project_id != project.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")
    db.delete(member)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
