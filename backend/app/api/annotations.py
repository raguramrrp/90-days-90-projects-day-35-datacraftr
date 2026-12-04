from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_project_access
from app.database.models import (
    AnnotationAttribute,
    DatasetFile,
    ImageAnnotation,
    Label,
    TextAnnotation,
    User,
)
from app.database.session import get_db
from app.schemas.annotation import (
    AttributeOut,
    ImageAnnotationCreate,
    ImageAnnotationOut,
    ImageAnnotationUpdate,
    TextAnnotationCreate,
    TextAnnotationOut,
    TextAnnotationUpdate,
)
from app.services.activity import log_activity

router = APIRouter(prefix="/annotations", tags=["annotations"])


def _serialize_img_ann(db: Session, ann: ImageAnnotation) -> ImageAnnotationOut:
    lbl = db.get(Label, ann.label_id) if ann.label_id else None
    attrs = db.scalars(select(AnnotationAttribute).where(AnnotationAttribute.image_annotation_id == ann.id)).all()
    return ImageAnnotationOut(
        id=ann.id,
        file_id=ann.file_id,
        project_id=ann.project_id,
        label_id=ann.label_id,
        label_name=lbl.name if lbl else None,
        tool_type=ann.tool_type,
        geometry_json=ann.geometry_json,
        color=ann.color,
        review_status=ann.review_status,
        is_ai_generated=ann.is_ai_generated,
        confidence=ann.confidence,
        created_by_id=ann.created_by_id,
        created_at=ann.created_at,
        updated_at=ann.updated_at,
        attributes=[AttributeOut.model_validate(a) for a in attrs],
    )


def _serialize_txt_ann(db: Session, ann: TextAnnotation) -> TextAnnotationOut:
    lbl = db.get(Label, ann.label_id) if ann.label_id else None
    attrs = db.scalars(select(AnnotationAttribute).where(AnnotationAttribute.text_annotation_id == ann.id)).all()
    return TextAnnotationOut(
        id=ann.id,
        file_id=ann.file_id,
        project_id=ann.project_id,
        label_id=ann.label_id,
        label_name=lbl.name if lbl else None,
        label_color=lbl.color if lbl else None,
        annotation_type=ann.annotation_type,
        start_offset=ann.start_offset,
        end_offset=ann.end_offset,
        selected_text=ann.selected_text,
        sentiment_value=ann.sentiment_value,
        review_status=ann.review_status,
        is_ai_generated=ann.is_ai_generated,
        confidence=ann.confidence,
        created_by_id=ann.created_by_id,
        created_at=ann.created_at,
        updated_at=ann.updated_at,
        attributes=[AttributeOut.model_validate(a) for a in attrs],
    )


@router.get("/image/file/{file_id}", response_model=list[ImageAnnotationOut])
def list_image_annotations(file_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    df = db.get(DatasetFile, file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    require_project_access(df.project_id, None, db, user)
    anns = db.scalars(select(ImageAnnotation).where(ImageAnnotation.file_id == file_id).order_by(ImageAnnotation.id.asc())).all()
    return [_serialize_img_ann(db, a) for a in anns]


@router.post("/image", response_model=ImageAnnotationOut, status_code=status.HTTP_201_CREATED)
def create_image_annotation(
    payload: ImageAnnotationCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    df = db.get(DatasetFile, payload.file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset file not found.")
    require_project_access(df.project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)

    color = payload.color
    if payload.label_id is not None:
        lbl = db.get(Label, payload.label_id)
        if lbl is None or lbl.project_id != df.project_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Label does not belong to project.")
        color = payload.color or lbl.color

    ann = ImageAnnotation(
        file_id=df.id,
        project_id=df.project_id,
        label_id=payload.label_id,
        tool_type=payload.tool_type,
        geometry_json=payload.geometry_json,
        color=color,
        review_status="pending",
        is_ai_generated=False,
        created_by_id=user.id,
    )
    db.add(ann)
    db.flush()

    for attr in payload.attributes:
        db.add(AnnotationAttribute(image_annotation_id=ann.id, key=attr.key.strip(), value=attr.value.strip()))

    if df.annotation_status == "unannotated":
        df.annotation_status = "annotated"

    log_activity(
        db,
        project_id=df.project_id,
        user_id=user.id,
        action="annotation.image.create",
        entity_type="image_annotation",
        entity_id=ann.id,
        summary=f"Annotated {df.filename} ({payload.tool_type})",
    )
    db.commit()
    db.refresh(ann)
    return _serialize_img_ann(db, ann)


@router.patch("/image/{ann_id}", response_model=ImageAnnotationOut)
def update_image_annotation(
    ann_id: int,
    payload: ImageAnnotationUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ann = db.get(ImageAnnotation, ann_id)
    if ann is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Annotation not found.")
    require_project_access(ann.project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)

    if payload.label_id is not None:
        lbl = db.get(Label, payload.label_id)
        if lbl is None or lbl.project_id != ann.project_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid label.")
        ann.label_id = lbl.id
        if payload.color is None:
            ann.color = lbl.color
    if payload.geometry_json is not None:
        ann.geometry_json = payload.geometry_json
    if payload.color is not None:
        ann.color = payload.color
    if payload.attributes is not None:
        old_attrs = db.scalars(select(AnnotationAttribute).where(AnnotationAttribute.image_annotation_id == ann.id)).all()
        for oa in old_attrs:
            db.delete(oa)
        db.flush()
        for attr in payload.attributes:
            db.add(AnnotationAttribute(image_annotation_id=ann.id, key=attr.key.strip(), value=attr.value.strip()))

    ann.review_status = "pending"
    db.commit()
    db.refresh(ann)
    return _serialize_img_ann(db, ann)


@router.delete("/image/{ann_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_image_annotation(ann_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    ann = db.get(ImageAnnotation, ann_id)
    if ann is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Annotation not found.")
    require_project_access(ann.project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)
    file_id = ann.file_id
    db.delete(ann)
    db.flush()
    remaining = db.scalars(select(ImageAnnotation.id).where(ImageAnnotation.file_id == file_id)).all()
    if not remaining:
        df = db.get(DatasetFile, file_id)
        if df:
            df.annotation_status = "unannotated"
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Text Annotations ---
@router.get("/text/file/{file_id}", response_model=list[TextAnnotationOut])
def list_text_annotations(file_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    df = db.get(DatasetFile, file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    require_project_access(df.project_id, None, db, user)
    anns = db.scalars(select(TextAnnotation).where(TextAnnotation.file_id == file_id).order_by(TextAnnotation.start_offset.asc(), TextAnnotation.id.asc())).all()
    return [_serialize_txt_ann(db, a) for a in anns]


@router.post("/text", response_model=TextAnnotationOut, status_code=status.HTTP_201_CREATED)
def create_text_annotation(
    payload: TextAnnotationCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    df = db.get(DatasetFile, payload.file_id)
    if df is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    require_project_access(df.project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)

    if payload.label_id is not None:
        lbl = db.get(Label, payload.label_id)
        if lbl is None or lbl.project_id != df.project_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid project label.")

    content = df.text_content or ""
    selected_text = payload.selected_text
    if payload.annotation_type in ("ner", "span"):
        if payload.start_offset is None or payload.end_offset is None or payload.end_offset <= payload.start_offset:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Valid start_offset and end_offset are required.")
        if payload.end_offset > len(content):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Offsets exceed text document length.")
        selected_text = content[payload.start_offset : payload.end_offset]

    ann = TextAnnotation(
        file_id=df.id,
        project_id=df.project_id,
        label_id=payload.label_id,
        annotation_type=payload.annotation_type,
        start_offset=payload.start_offset,
        end_offset=payload.end_offset,
        selected_text=selected_text,
        sentiment_value=payload.sentiment_value,
        review_status="pending",
        is_ai_generated=False,
        created_by_id=user.id,
    )
    db.add(ann)
    db.flush()

    for attr in payload.attributes:
        db.add(AnnotationAttribute(text_annotation_id=ann.id, key=attr.key.strip(), value=attr.value.strip()))

    if df.annotation_status == "unannotated":
        df.annotation_status = "annotated"

    log_activity(
        db,
        project_id=df.project_id,
        user_id=user.id,
        action="annotation.text.create",
        entity_type="text_annotation",
        entity_id=ann.id,
        summary=f"Annotated text '{df.filename}' ({payload.annotation_type})",
    )
    db.commit()
    db.refresh(ann)
    return _serialize_txt_ann(db, ann)


@router.patch("/text/{ann_id}", response_model=TextAnnotationOut)
def update_text_annotation(
    ann_id: int,
    payload: TextAnnotationUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ann = db.get(TextAnnotation, ann_id)
    if ann is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Text annotation not found.")
    require_project_access(ann.project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)

    if payload.label_id is not None:
        lbl = db.get(Label, payload.label_id)
        if lbl is None or lbl.project_id != ann.project_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid label.")
        ann.label_id = lbl.id
    if payload.start_offset is not None:
        ann.start_offset = payload.start_offset
    if payload.end_offset is not None:
        ann.end_offset = payload.end_offset
    if payload.selected_text is not None:
        ann.selected_text = payload.selected_text
    if payload.sentiment_value is not None:
        ann.sentiment_value = payload.sentiment_value
    if payload.attributes is not None:
        old_attrs = db.scalars(select(AnnotationAttribute).where(AnnotationAttribute.text_annotation_id == ann.id)).all()
        for oa in old_attrs:
            db.delete(oa)
        db.flush()
        for attr in payload.attributes:
            db.add(AnnotationAttribute(text_annotation_id=ann.id, key=attr.key.strip(), value=attr.value.strip()))

    ann.review_status = "pending"
    db.commit()
    db.refresh(ann)
    return _serialize_txt_ann(db, ann)


@router.delete("/text/{ann_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_text_annotation(ann_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    ann = db.get(TextAnnotation, ann_id)
    if ann is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Text annotation not found.")
    require_project_access(ann.project_id, {"Administrator", "Project Manager", "Annotator"}, db, user)
    file_id = ann.file_id
    db.delete(ann)
    db.flush()
    remaining = db.scalars(select(TextAnnotation.id).where(TextAnnotation.file_id == file_id)).all()
    if not remaining:
        df = db.get(DatasetFile, file_id)
        if df:
            df.annotation_status = "unannotated"
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
