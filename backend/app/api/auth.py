from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.security import create_access_token, hash_password, verify_password
from app.database.models import (
    AnnotationTask,
    ImageAnnotation,
    Project,
    ProjectMember,
    TextAnnotation,
    User,
)
from app.database.session import get_db
from app.schemas.auth import TokenResponse, UserLogin, UserOut, UserProfileUpdate, UserRegister
from app.services.activity import log_activity

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, db: Session = Depends(get_db)):
    existing = db.scalar(select(User).where(User.email == payload.email.lower()))
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email is already registered.")

    user_count = db.scalar(select(func.count(User.id))) or 0
    # First user on a fresh installation becomes Administrator automatically; subsequent self-signups default to Project Manager / Annotator (never self-escalating to Administrator)
    if user_count == 0:
        role = "Administrator"
    else:
        role = payload.global_role if payload.global_role in ("Project Manager", "Annotator", "Reviewer") else "Annotator"

    user = User(
        email=payload.email.lower(),
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        global_role=role,
        preferences_json={
            "default_tool": "bbox",
            "auto_advance": True,
            "show_ai_confidence": True,
        },
    )
    db.add(user)
    db.flush()
    log_activity(db, action="user.register", entity_type="user", entity_id=user.id, user_id=user.id, summary=f"User {user.full_name} registered ({role})")
    db.commit()
    db.refresh(user)

    token = create_access_token(str(user.id), {"role": user.global_role})
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == payload.email.lower()))
    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled.")

    token = create_access_token(str(user.id), {"role": user.global_role})
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def get_me(user: User = Depends(get_current_user)):
    return UserOut.model_validate(user)


@router.patch("/me", response_model=UserOut)
def update_me(payload: UserProfileUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.preferences_json is not None:
        merged = dict(user.preferences_json or {})
        merged.update(payload.preferences_json)
        user.preferences_json = merged
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@router.get("/users", response_model=list[UserOut])
def list_users(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    users = db.scalars(select(User).order_by(User.created_at.asc())).all()
    return [UserOut.model_validate(u) for u in users]


@router.get("/me/export")
def export_my_data(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    memberships = db.scalars(select(ProjectMember).where(ProjectMember.user_id == user.id)).all()
    img_count = db.scalar(select(func.count(ImageAnnotation.id)).where(ImageAnnotation.created_by_id == user.id)) or 0
    txt_count = db.scalar(select(func.count(TextAnnotation.id)).where(TextAnnotation.created_by_id == user.id)) or 0
    tasks = db.scalars(select(AnnotationTask).where(AnnotationTask.assignee_id == user.id)).all()
    payload: dict[str, Any] = {
        "user": UserOut.model_validate(user).model_dump(mode="json"),
        "project_memberships": [{"project_id": m.project_id, "role": m.role} for m in memberships],
        "annotations_created": {"image": img_count, "text": txt_count},
        "assigned_tasks": [{"id": t.id, "title": t.title, "status": t.status} for t in tasks],
    }
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="datacraftr_user_{user.id}_data.json"'},
    )


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_my_account(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    # Prevent deleting the sole remaining Administrator if other users exist
    other_users = db.scalar(select(func.count(User.id)).where(User.id != user.id)) or 0
    if user.global_role == "Administrator" and other_users > 0:
        other_admins = (
            db.scalar(select(func.count(User.id)).where(User.id != user.id, User.global_role == "Administrator")) or 0
        )
        if other_admins == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Assign another Administrator before deleting your account.",
            )
    # Clean up projects solely owned by user if non-admin or reassign? Keep projects with created_by_id=SET NULL
    owned = db.scalars(select(Project).where(Project.created_by_id == user.id)).all()
    for p in owned:
        p.created_by_id = None
    db.delete(user)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
