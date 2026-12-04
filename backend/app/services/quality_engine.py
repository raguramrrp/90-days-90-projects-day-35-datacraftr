from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.models import (
    DatasetFile,
    ImageAnnotation,
    Label,
    QualityIssue,
    TextAnnotation,
)
from app.services.importer import hamming_distance_hex

FORMULA_EXPLANATION = (
    "Quality Score = clamp(0, 100, 100 - ((8*high + 3.5*medium + 1*low) / max(total_files, 5)) * 12.5). "
    "Returns null when the project has 0 dataset files."
)


def _bbox_iou(b1: dict[str, Any], b2: dict[str, Any]) -> float:
    try:
        x1 = float(b1.get("x", 0))
        y1 = float(b1.get("y", 0))
        w1 = float(b1.get("width", 0))
        h1 = float(b1.get("height", 0))
        x2 = float(b2.get("x", 0))
        y2 = float(b2.get("y", 0))
        w2 = float(b2.get("width", 0))
        h2 = float(b2.get("height", 0))
    except (TypeError, ValueError):
        return 0.0

    ix1 = max(x1, x2)
    iy1 = max(y1, y2)
    ix2 = min(x1 + w1, x2 + w2)
    iy2 = min(y1 + h1, y2 + h2)
    iw = max(0.0, ix2 - ix1)
    ih = max(0.0, iy2 - iy1)
    inter = iw * ih
    union = w1 * h1 + w2 * h2 - inter
    return inter / union if union > 0 else 0.0


def run_quality_checks(db: Session, project_id: int) -> list[QualityIssue]:
    """Run deterministic dataset quality checks and refresh open issues for a project."""
    # Remove previous open auto-detected issues so re-runs stay accurate while preserving resolved/dismissed history
    existing_open = db.scalars(
        select(QualityIssue).where(QualityIssue.project_id == project_id, QualityIssue.status == "open")
    ).all()
    for item in existing_open:
        db.delete(item)
    db.flush()

    files = db.scalars(select(DatasetFile).where(DatasetFile.project_id == project_id)).all()
    labels = db.scalars(select(Label).where(Label.project_id == project_id)).all()
    img_anns = db.scalars(select(ImageAnnotation).where(ImageAnnotation.project_id == project_id)).all()
    txt_anns = db.scalars(select(TextAnnotation).where(TextAnnotation.project_id == project_id)).all()

    file_map = {f.id: f for f in files}
    img_by_file: dict[int, list[ImageAnnotation]] = defaultdict(list)
    for a in img_anns:
        img_by_file[a.file_id].append(a)

    txt_by_file: dict[int, list[TextAnnotation]] = defaultdict(list)
    for a in txt_anns:
        txt_by_file[a.file_id].append(a)

    new_issues: list[QualityIssue] = []

    def add_issue(
        *,
        file_id: Optional[int],
        issue_type: str,
        severity: str,
        title: str,
        explanation: str,
        suggested_correction: str,
        details: Optional[dict[str, Any]] = None,
    ) -> None:
        issue = QualityIssue(
            project_id=project_id,
            file_id=file_id,
            issue_type=issue_type,
            severity=severity,
            title=title,
            explanation=explanation,
            suggested_correction=suggested_correction,
            details_json=details or {},
            status="open",
        )
        db.add(issue)
        new_issues.append(issue)

    # 1. Exact duplicate files (by SHA-256)
    by_sha: dict[str, list[DatasetFile]] = defaultdict(list)
    for f in files:
        by_sha[f.sha256_hash].append(f)
    for sha, group in by_sha.items():
        if len(group) > 1:
            names = ", ".join(g.filename for g in group[:4])
            add_issue(
                file_id=group[1].id,
                issue_type="duplicate_file",
                severity="high",
                title=f"Exact duplicate files ({len(group)} copies)",
                explanation=f"Files share identical SHA-256 hash ({sha[:12]}...): {names}.",
                suggested_correction="Remove duplicate copies to prevent train/val data leakage.",
                details={"file_ids": [g.id for g in group], "sha256": sha},
            )

    # 2. Near-duplicate images (perceptual dhash Hamming distance <= 5)
    img_files = [f for f in files if f.modality == "image" and f.perceptual_hash]
    reported_pairs: set[tuple[int, int]] = set()
    for i in range(len(img_files)):
        for j in range(i + 1, len(img_files)):
            f1, f2 = img_files[i], img_files[j]
            if f1.sha256_hash == f2.sha256_hash:
                continue
            dist = hamming_distance_hex(f1.perceptual_hash or "", f2.perceptual_hash or "")
            if dist <= 5:
                pair = (min(f1.id, f2.id), max(f1.id, f2.id))
                if pair not in reported_pairs:
                    reported_pairs.add(pair)
                    add_issue(
                        file_id=f2.id,
                        issue_type="near_duplicate_image",
                        severity="medium",
                        title=f"Near-duplicate image detected ({f1.filename} ~ {f2.filename})",
                        explanation=f"Perceptual dHash distance is {dist} bits (<= 5 threshold), indicating visually near-identical images.",
                        suggested_correction="Inspect both images and keep only one or place them in the same dataset split.",
                        details={"file_ids": [f1.id, f2.id], "hamming_distance": dist},
                    )

    # 3. Inconsistent label names
    normalized_labels: dict[str, list[Label]] = defaultdict(list)
    for lbl in labels:
        norm = lbl.name.strip().lower().rstrip("s")
        normalized_labels[norm].append(lbl)
    for norm, group in normalized_labels.items():
        if len(group) > 1:
            names = ", ".join(f"'{lbl.name}'" for lbl in group)
            add_issue(
                file_id=None,
                issue_type="inconsistent_label",
                severity="medium",
                title=f"Inconsistent label naming ({names})",
                explanation=f"Labels {names} normalize to the same root '{norm}', which fragments class counts.",
                suggested_correction="Merge or rename labels to a single canonical class name.",
                details={"label_ids": [lbl.id for lbl in group]},
            )

    # 4. File-level & annotation-level checks
    class_counts: Counter[int] = Counter()

    for f in files:
        f_imgs = img_by_file.get(f.id, [])
        f_txts = txt_by_file.get(f.id, [])
        total_anns = len(f_imgs) + len(f_txts)

        if f.annotation_status in ("annotated", "reviewed") and total_anns == 0:
            add_issue(
                file_id=f.id,
                issue_type="empty_annotation",
                severity="high",
                title=f"Empty annotations on {f.annotation_status} sample ({f.filename})",
                explanation=f"Sample '{f.filename}' is marked '{f.annotation_status}' but has 0 saved annotations.",
                suggested_correction="Add annotations in the workspace or reset sample status to unannotated.",
            )

        if f.modality == "text" and f.annotation_status == "unannotated" and not f_txts:
            add_issue(
                file_id=f.id,
                issue_type="missing_text_label",
                severity="low",
                title=f"Unlabeled text sample ({f.filename})",
                explanation=f"Text document '{f.filename}' has no text labels, spans, or sentiment assigned.",
                suggested_correction="Open Text Annotation workspace or run AI Suggestions to label this document.",
            )

    # Image annotation geometry & missing label & overlap checks
    for a in img_anns:
        df = file_map.get(a.file_id)
        fname = df.filename if df else f"file#{a.file_id}"
        if a.label_id is None:
            add_issue(
                file_id=a.file_id,
                issue_type="missing_label",
                severity="high",
                title=f"Missing class label on image annotation #{a.id}",
                explanation=f"Annotation #{a.id} on '{fname}' has no assigned class label.",
                suggested_correction="Assign a valid project label in Image Annotation.",
                details={"annotation_id": a.id},
            )
        else:
            class_counts[a.label_id] += 1

        geom = a.geometry_json or {}
        if a.tool_type == "bbox":
            try:
                x = float(geom.get("x"))
                y = float(geom.get("y"))
                w = float(geom.get("width"))
                h = float(geom.get("height"))
                if w <= 0 or h <= 0 or x < 0 or y < 0 or x + w > 1.001 or y + h > 1.001:
                    add_issue(
                        file_id=a.file_id,
                        issue_type="invalid_bbox",
                        severity="high",
                        title=f"Invalid bounding box coordinates on {fname}",
                        explanation=f"BBox #{a.id} has normalized coords (x={x:.3f}, y={y:.3f}, w={w:.3f}, h={h:.3f}) outside [0, 1] or non-positive area.",
                        suggested_correction="Resize or clip bounding box inside image bounds.",
                        details={"annotation_id": a.id},
                    )
            except (TypeError, ValueError):
                add_issue(
                    file_id=a.file_id,
                    issue_type="invalid_annotation",
                    severity="high",
                    title=f"Malformed bounding box geometry on {fname}",
                    explanation=f"BBox #{a.id} is missing numeric x, y, width, or height values.",
                    suggested_correction="Delete and redraw the bounding box.",
                    details={"annotation_id": a.id},
                )
        elif a.tool_type in ("polygon", "mask"):
            pts = geom.get("points")
            if not isinstance(pts, list) or len(pts) < 3:
                add_issue(
                    file_id=a.file_id,
                    issue_type="invalid_annotation",
                    severity="medium",
                    title=f"Incomplete polygon/mask on {fname}",
                    explanation=f"Annotation #{a.id} ({a.tool_type}) requires at least 3 vertices.",
                    suggested_correction="Add vertices or delete the incomplete shape.",
                    details={"annotation_id": a.id},
                )

    # Overlapping same-class bbox check
    for fid, anns in img_by_file.items():
        bboxes = [a for a in anns if a.tool_type == "bbox"]
        for i in range(len(bboxes)):
            for j in range(i + 1, len(bboxes)):
                a1, a2 = bboxes[i], bboxes[j]
                if a1.label_id == a2.label_id and _bbox_iou(a1.geometry_json, a2.geometry_json) >= 0.80:
                    fname = file_map[fid].filename if fid in file_map else f"file#{fid}"
                    add_issue(
                        file_id=fid,
                        issue_type="overlapping_annotation",
                        severity="medium",
                        title=f"Highly overlapping same-class boxes on {fname}",
                        explanation=f"Boxes #{a1.id} and #{a2.id} overlap with IoU >= 0.80 for the same class.",
                        suggested_correction="Remove duplicate overlapping box if unintentional.",
                        details={"annotation_ids": [a1.id, a2.id]},
                    )

    # Text annotation span & label checks
    for a in txt_anns:
        df = file_map.get(a.file_id)
        fname = df.filename if df else f"file#{a.file_id}"
        if a.label_id is None and not a.sentiment_value:
            add_issue(
                file_id=a.file_id,
                issue_type="missing_text_label",
                severity="high",
                title=f"Missing label on text annotation #{a.id}",
                explanation=f"Text annotation #{a.id} on '{fname}' lacks both a label and a sentiment value.",
                suggested_correction="Assign a label or sentiment in Text Annotation.",
                details={"annotation_id": a.id},
            )
        elif a.label_id is not None:
            class_counts[a.label_id] += 1

        if a.annotation_type in ("ner", "span"):
            content = (df.text_content or "") if df else ""
            if (
                a.start_offset is None
                or a.end_offset is None
                or a.start_offset < 0
                or a.end_offset <= a.start_offset
                or (content and a.end_offset > len(content))
            ):
                add_issue(
                    file_id=a.file_id,
                    issue_type="invalid_entity_span",
                    severity="high",
                    title=f"Invalid entity character offsets on {fname}",
                    explanation=f"Span ({a.start_offset}, {a.end_offset}) is out of bounds for document length {len(content)}.",
                    suggested_correction="Re-select the text span in the Text Annotation workspace.",
                    details={"annotation_id": a.id},
                )

    # 5. Class imbalance check
    if len(class_counts) >= 2:
        max_c = max(class_counts.values())
        min_c = min(class_counts.values())
        if min_c > 0 and (max_c / min_c) >= 5.0:
            add_issue(
                file_id=None,
                issue_type="class_imbalance",
                severity="low",
                title=f"Class imbalance detected ({max_c}:{min_c} ratio)",
                explanation=f"Most frequent class has {max_c} annotations while least frequent has {min_c} (>= 5x skew).",
                suggested_correction="Collect or annotate more samples for underrepresented classes before training.",
                details={"max_count": max_c, "min_count": min_c},
            )

    db.flush()
    return new_issues


def compute_quality_summary(db: Session, project_id: int) -> dict[str, Any]:
    total_files = db.scalars(select(DatasetFile.id).where(DatasetFile.project_id == project_id)).all()
    file_count = len(total_files)
    issues = db.scalars(
        select(QualityIssue)
        .where(QualityIssue.project_id == project_id)
        .order_by(QualityIssue.created_at.desc())
    ).all()

    open_issues = [i for i in issues if i.status == "open"]
    open_high = sum(1 for i in open_issues if i.severity == "high")
    open_medium = sum(1 for i in open_issues if i.severity == "medium")
    open_low = sum(1 for i in open_issues if i.severity == "low")

    if file_count == 0:
        score = None
    else:
        weighted = open_high * 8.0 + open_medium * 3.5 + open_low * 1.0
        scale = max(file_count, 5)
        score = round(max(0.0, min(100.0, 100.0 - (weighted / scale) * 12.5)), 1)

    open_types = {i.issue_type for i in open_issues}
    checks = {
        "valid_annotations": not bool(open_types & {"invalid_annotation", "invalid_bbox", "invalid_entity_span", "empty_annotation"}),
        "no_duplicates": not bool(open_types & {"duplicate_file", "near_duplicate_image"}),
        "balanced_classes": "class_imbalance" not in open_types,
        "no_missing_labels": not bool(open_types & {"missing_label", "missing_text_label", "inconsistent_label"}),
    }

    return {
        "project_id": project_id,
        "quality_score": score,
        "formula_explanation": FORMULA_EXPLANATION,
        "checks": checks,
        "open_high": open_high,
        "open_medium": open_medium,
        "open_low": open_low,
        "total_open": len(open_issues),
        "issues": issues,
    }
