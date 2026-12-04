from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.analytics import _accessible_project_ids
from app.api.deps import get_current_user, require_project_access
from app.database.models import AnnotationTask, DatasetFile, Project, User
from app.database.session import get_db
from app.schemas.workflows import TaskCommentIn, TaskCreate, TaskOut, TaskUpdate
from app.services.activity import log_activity

router = APIRouter(prefix="/tasks", tags=["tasks"])


def _serialize_task(db: Session, task: AnnotationTask) -> TaskOut:
    proj = db.get(Project, task.project_id)
    assignee = db.get(User, task.assignee_id) if task.assignee_id else None
    completed = task.completed_count
    total = task.total_count
    if task.file_ids_json:
        files = db.scalars(select(DatasetFile).where(DatasetFile.id.in_(task.file_ids_json))).all()
        total = len(files)
        completed = sum(1 for f in files if f.annotation_status in ("annotated", "reviewed"))
    return TaskOut(
        id=task.id,
        project_id=task.project_id,
        project_name=proj.name if proj else None,
        title=task.title,
        description=task.description,
        assignee_id=task.assignee_id,
        assignee_name=assignee.full_name if assignee else None,
        priority=task.priority,
        status=task.status,
        due_date=task.due_date,
        file_ids_json=task.file_ids_json or [],
        completed_count=completed,
        total_count=total,
        comments_json=task.comments_json or [],
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


@router.get("", response_model=list[TaskOut])
def list_tasks(
    project_id: Optional[int] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if project_id is not None:
        require_project_access(project_id, None, db, user)
        pids = [project_id]
    else:
        pids = _accessible_project_ids(db, user)

    if not pids:
        return []
    stmt = select(AnnotationTask).where(AnnotationTask.project_id.in_(pids)).order_by(AnnotationTask.created_at.desc())
    if status_filter:
        stmt = stmt.where(AnnotationTask.status == status_filter)
    tasks = db.scalars(stmt).all()
    return [_serialize_task(db, t) for t in tasks]


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    project, _ = require_project_access(payload.project_id, {"Administrator", "Project Manager"}, db, user)
    if payload.assignee_id is not None and db.get(User, payload.assignee_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assignee user not found.")

    task = AnnotationTask(
        project_id=project.id,
        title=payload.title.strip(),
        description=payload.description,
        assignee_id=payload.assignee_id,
        created_by_id=user.id,
        priority=payload.priority,
        status="todo",
        due_date=payload.due_date,
        file_ids_json=payload.file_ids,
        total_count=len(payload.file_ids),
        completed_count=0,
        comments_json=[],
    )
    db.add(task)
    db.flush()
    log_activity(
        db,
        project_id=project.id,
        user_id=user.id,
        action="task.create",
        entity_type="annotation_task",
        entity_id=task.id,
        summary=f"Created task '{task.title}'",
    )
    db.commit()
    db.refresh(task)
    return _serialize_task(db, task)


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(
    task_id: int,
    payload: TaskUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = db.get(AnnotationTask, task_id)
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    _, role = require_project_access(task.project_id, None, db, user)

    # Annotators/Reviewers may update status on tasks; assigning/re-titling requires PM/Admin
    if (payload.assignee_id is not None or payload.title is not None) and role not in ("Administrator", "Project Manager"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Project Managers or Administrators can reassign or rename tasks.",
        )

    if payload.title is not None:
        task.title = payload.title.strip()
    if payload.description is not None:
        task.description = payload.description
    if payload.assignee_id is not None:
        task.assignee_id = payload.assignee_id
    if payload.priority is not None:
        task.priority = payload.priority
    if payload.status is not None:
        task.status = payload.status
    if payload.due_date is not None:
        task.due_date = payload.due_date

    log_activity(
        db,
        project_id=task.project_id,
        user_id=user.id,
        action="task.update",
        entity_type="annotation_task",
        entity_id=task.id,
        summary=f"Updated task '{task.title}' ({task.status})",
    )
    db.commit()
    db.refresh(task)
    return _serialize_task(db, task)


@router.post("/{task_id}/comments", response_model=TaskOut)
def add_task_comment(
    task_id: int,
    payload: TaskCommentIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    task = db.get(AnnotationTask, task_id)
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    require_project_access(task.project_id, None, db, user)
    comments = list(task.comments_json or [])
    comments.append({
        "id": uuid.uuid4().hex[:8],
        "author_id": user.id,
        "author_name": user.full_name,
        "body": payload.body.strip(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    task.comments_json = comments
    db.commit()
    db.refresh(task)
    return _serialize_task(db, task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    task = db.get(AnnotationTask, task_id)
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    require_project_access(task.project_id, {"Administrator", "Project Manager"}, db, user)
    db.delete(task)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
