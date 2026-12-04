from __future__ import annotations

from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.models import (
    DatasetFile,
    DatasetVersion,
    ImageAnnotation,
    Label,
    TextAnnotation,
)
from app.services.export_engine import _snapshot_from_db


def create_version_snapshot(
    db: Session,
    *,
    project_id: int,
    version_number: Optional[str],
    change_summary: str,
    user_id: Optional[int],
) -> DatasetVersion:
    existing_count = len(
        db.scalars(select(DatasetVersion.id).where(DatasetVersion.project_id == project_id)).all()
    )
    ver_num = (version_number or "").strip() or f"v1.{existing_count}"
    manifest = _snapshot_from_db(db, project_id)
    stats = {
        "files_count": len(manifest["files"]),
        "labels_count": len(manifest["labels"]),
        "image_annotations_count": len(manifest["image_annotations"]),
        "text_annotations_count": len(manifest["text_annotations"]),
    }
    version = DatasetVersion(
        project_id=project_id,
        version_number=ver_num,
        change_summary=change_summary,
        manifest_json=manifest,
        stats_json=stats,
        created_by_id=user_id,
    )
    db.add(version)
    db.flush()
    return version


def compare_versions(v1: DatasetVersion, v2: DatasetVersion) -> dict[str, Any]:
    m1 = v1.manifest_json or {}
    m2 = v2.manifest_json or {}

    f1 = {f["id"]: f["filename"] for f in m1.get("files", [])}
    f2 = {f["id"]: f["filename"] for f in m2.get("files", [])}
    l1 = {lbl["name"] for lbl in m1.get("labels", [])}
    l2 = {lbl["name"] for lbl in m2.get("labels", [])}

    ia1 = len(m1.get("image_annotations", []))
    ia2 = len(m2.get("image_annotations", []))
    ta1 = len(m1.get("text_annotations", []))
    ta2 = len(m2.get("text_annotations", []))

    return {
        "base_version": v1.version_number,
        "target_version": v2.version_number,
        "files_added": [f2[k] for k in set(f2) - set(f1)],
        "files_removed": [f1[k] for k in set(f1) - set(f2)],
        "labels_added": sorted(l2 - l1),
        "labels_removed": sorted(l1 - l2),
        "image_annotations_delta": ia2 - ia1,
        "text_annotations_delta": ta2 - ta1,
    }


def restore_version_snapshot(
    db: Session,
    *,
    version: DatasetVersion,
    user_id: Optional[int],
) -> dict[str, int]:
    """Restore annotation & label state from a historical version without deleting version history."""
    project_id = version.project_id
    manifest = version.manifest_json or {}

    # Clear current annotations for the project's existing files
    cur_imgs = db.scalars(select(ImageAnnotation).where(ImageAnnotation.project_id == project_id)).all()
    for a in cur_imgs:
        db.delete(a)
    cur_txts = db.scalars(select(TextAnnotation).where(TextAnnotation.project_id == project_id)).all()
    for a in cur_txts:
        db.delete(a)
    db.flush()

    # Ensure labels from snapshot exist
    existing_labels = {
        lbl.name: lbl for lbl in db.scalars(select(Label).where(Label.project_id == project_id)).all()
    }
    for snap_lbl in manifest.get("labels", []):
        if snap_lbl["name"] not in existing_labels:
            lbl = Label(
                project_id=project_id,
                name=snap_lbl["name"],
                color=snap_lbl.get("color", "#28C7E8"),
            )
            db.add(lbl)
            db.flush()
            existing_labels[lbl.name] = lbl

    existing_files = {
        f.id: f for f in db.scalars(select(DatasetFile).where(DatasetFile.project_id == project_id)).all()
    }
    snap_file_status = {f["id"]: f.get("annotation_status", "unannotated") for f in manifest.get("files", [])}

    restored_img = 0
    for a in manifest.get("image_annotations", []):
        if a["file_id"] not in existing_files:
            continue
        lbl = existing_labels.get(a.get("label_name", ""))
        db.add(
            ImageAnnotation(
                file_id=a["file_id"],
                project_id=project_id,
                label_id=lbl.id if lbl else None,
                tool_type=a.get("tool_type", "bbox"),
                geometry_json=a.get("geometry_json", {}),
                color=lbl.color if lbl else "#28C7E8",
                review_status=a.get("review_status", "pending"),
                created_by_id=user_id,
            )
        )
        restored_img += 1

    restored_txt = 0
    for a in manifest.get("text_annotations", []):
        if a["file_id"] not in existing_files:
            continue
        lbl = existing_labels.get(a.get("label_name", ""))
        db.add(
            TextAnnotation(
                file_id=a["file_id"],
                project_id=project_id,
                label_id=lbl.id if lbl else None,
                annotation_type=a.get("annotation_type", "ner"),
                start_offset=a.get("start_offset"),
                end_offset=a.get("end_offset"),
                selected_text=a.get("selected_text"),
                sentiment_value=a.get("sentiment_value"),
                review_status=a.get("review_status", "pending"),
                created_by_id=user_id,
            )
        )
        restored_txt += 1

    for fid, fobj in existing_files.items():
        if fid in snap_file_status:
            fobj.annotation_status = snap_file_status[fid]

    db.flush()
    return {"restored_image_annotations": restored_img, "restored_text_annotations": restored_txt}
