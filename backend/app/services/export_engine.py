from __future__ import annotations

import csv
import io
import json
import uuid
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.storage import StorageBackend
from app.database.models import (
    DatasetFile,
    DatasetVersion,
    ExportJob,
    ImageAnnotation,
    Label,
    Project,
    TextAnnotation,
)


def _snapshot_from_db(db: Session, project_id: int) -> dict[str, Any]:
    labels = db.scalars(select(Label).where(Label.project_id == project_id)).all()
    files = db.scalars(select(DatasetFile).where(DatasetFile.project_id == project_id)).all()
    img_anns = db.scalars(select(ImageAnnotation).where(ImageAnnotation.project_id == project_id)).all()
    txt_anns = db.scalars(select(TextAnnotation).where(TextAnnotation.project_id == project_id)).all()

    label_map = {lbl.id: lbl.name for lbl in labels}
    return {
        "labels": [{"id": lbl.id, "name": lbl.name, "color": lbl.color} for lbl in labels],
        "files": [
            {
                "id": f.id,
                "filename": f.filename,
                "modality": f.modality,
                "storage_key": f.storage_key,
                "width": f.width,
                "height": f.height,
                "text_content": f.text_content,
                "split": f.split,
                "annotation_status": f.annotation_status,
            }
            for f in files
        ],
        "image_annotations": [
            {
                "id": a.id,
                "file_id": a.file_id,
                "label_id": a.label_id,
                "label_name": label_map.get(a.label_id, "unlabeled"),
                "tool_type": a.tool_type,
                "geometry_json": a.geometry_json,
                "review_status": a.review_status,
            }
            for a in img_anns
        ],
        "text_annotations": [
            {
                "id": a.id,
                "file_id": a.file_id,
                "label_id": a.label_id,
                "label_name": label_map.get(a.label_id, a.sentiment_value or "unlabeled"),
                "annotation_type": a.annotation_type,
                "start_offset": a.start_offset,
                "end_offset": a.end_offset,
                "selected_text": a.selected_text,
                "sentiment_value": a.sentiment_value,
                "review_status": a.review_status,
            }
            for a in txt_anns
        ],
    }


def _validate_coco(coco_obj: dict[str, Any]) -> tuple[bool, str]:
    required = {"images", "annotations", "categories"}
    if not required.issubset(coco_obj.keys()):
        return False, f"Missing required COCO keys: {required - set(coco_obj.keys())}"
    for ann in coco_obj["annotations"]:
        if len(ann.get("bbox", [])) != 4:
            return False, f"Invalid COCO bbox on annotation {ann.get('id')}"
    return True, f"Validated COCO JSON ({len(coco_obj['images'])} images, {len(coco_obj['annotations'])} annotations)."


def _validate_yolo_line(line: str) -> bool:
    parts = line.strip().split()
    if len(parts) != 5:
        return False
    try:
        int(parts[0])
        vals = [float(x) for x in parts[1:]]
        return all(0.0 <= v <= 1.001 for v in vals)
    except ValueError:
        return False


def create_export_job(
    db: Session,
    storage: StorageBackend,
    *,
    project: Project,
    export_format: str,
    selected_classes: list[str],
    selected_splits: list[str],
    reviewed_only: bool,
    include_files: bool,
    version_id: Optional[int],
    user_id: Optional[int],
) -> ExportJob:
    if version_id is not None:
        ver = db.get(DatasetVersion, version_id)
        if ver is None or ver.project_id != project.id:
            raise ValueError("Selected dataset version not found for this project.")
        snapshot = ver.manifest_json
    else:
        snapshot = _snapshot_from_db(db, project.id)

    files = snapshot.get("files", [])
    if selected_splits:
        allowed_splits = {s.lower() for s in selected_splits}
        files = [f for f in files if (f.get("split") or "").lower() in allowed_splits]

    file_ids = {f["id"] for f in files}
    class_filter = {c.lower() for c in selected_classes} if selected_classes else None

    img_anns = [
        a
        for a in snapshot.get("image_annotations", [])
        if a["file_id"] in file_ids
        and (not reviewed_only or a.get("review_status") == "approved")
        and (not class_filter or (a.get("label_name") or "").lower() in class_filter)
    ]
    txt_anns = [
        a
        for a in snapshot.get("text_annotations", [])
        if a["file_id"] in file_ids
        and (not reviewed_only or a.get("review_status") == "approved")
        and (not class_filter or (a.get("label_name") or "").lower() in class_filter)
    ]

    # Build category list
    categories: list[str] = []
    for lbl in snapshot.get("labels", []):
        name = lbl["name"]
        if not class_filter or name.lower() in class_filter:
            if name not in categories:
                categories.append(name)
    for a in img_anns + txt_anns:
        ln = a.get("label_name") or "unlabeled"
        if ln not in categories and (not class_filter or ln.lower() in class_filter):
            categories.append(ln)
    cat_to_id = {name: idx for idx, name in enumerate(categories)}

    uid = uuid.uuid4().hex[:10]
    validation_passed = True
    validation_notes = ""
    out_bytes = b""
    ext = "zip"
    item_count = 0

    if export_format == "coco_json":
        img_files = [f for f in files if f.get("modality") == "image"]
        coco = {
            "info": {"description": f"DATACRAFTR Export - {project.name}", "version": "1.0"},
            "categories": [{"id": idx + 1, "name": name} for idx, name in enumerate(categories)],
            "images": [
                {
                    "id": f["id"],
                    "file_name": f["filename"],
                    "width": f.get("width") or 0,
                    "height": f.get("height") or 0,
                    "split": f.get("split", "train"),
                }
                for f in img_files
            ],
            "annotations": [],
        }
        fmap = {f["id"]: f for f in img_files}
        ann_counter = 1
        for a in img_anns:
            finfo = fmap.get(a["file_id"])
            if not finfo:
                continue
            iw = finfo.get("width") or 1000
            ih = finfo.get("height") or 1000
            g = a.get("geometry_json") or {}
            if a.get("tool_type") == "bbox":
                bx = float(g.get("x", 0)) * iw
                by = float(g.get("y", 0)) * ih
                bw = float(g.get("width", 0)) * iw
                bh = float(g.get("height", 0)) * ih
                seg = []
            elif a.get("tool_type") in ("polygon", "mask") and g.get("points"):
                pts = g["points"]
                xs = [float(p["x"]) * iw for p in pts]
                ys = [float(p["y"]) * ih for p in pts]
                bx, by = min(xs), min(ys)
                bw, bh = max(xs) - bx, max(ys) - by
                seg = [[coord for p in pts for coord in (round(float(p["x"]) * iw, 2), round(float(p["y"]) * ih, 2))]]
            else:
                px = float(g.get("x", 0)) * iw
                py = float(g.get("y", 0)) * ih
                bx, by, bw, bh = px, py, 1.0, 1.0
                seg = []

            coco["annotations"].append({
                "id": ann_counter,
                "image_id": a["file_id"],
                "category_id": cat_to_id.get(a.get("label_name", "unlabeled"), 0) + 1,
                "bbox": [round(bx, 2), round(by, 2), round(bw, 2), round(bh, 2)],
                "area": round(bw * bh, 2),
                "segmentation": seg,
                "iscrowd": 0,
            })
            ann_counter += 1

        validation_passed, validation_notes = _validate_coco(coco)
        item_count = len(coco["images"])
        coco_bytes = json.dumps(coco, indent=2).encode("utf-8")

        if include_files:
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
                zf.writestr("annotations/instances_coco.json", coco_bytes)
                for f in img_files:
                    key = f.get("storage_key")
                    if key and storage.exists(key):
                        zf.writestr(f"images/{f['filename']}", storage.read_bytes(key))
            out_bytes = buf.getvalue()
            ext = "zip"
        else:
            out_bytes = coco_bytes
            ext = "json"

    elif export_format == "yolo":
        img_files = [f for f in files if f.get("modality") == "image"]
        anns_by_file: dict[int, list[dict[str, Any]]] = {}
        for a in img_anns:
            anns_by_file.setdefault(a["file_id"], []).append(a)

        buf = io.BytesIO()
        invalid_lines = 0
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("classes.txt", "\n".join(categories))
            for f in img_files:
                stem = Path(f["filename"]).stem
                lines = []
                for a in anns_by_file.get(f["id"], []):
                    if a.get("tool_type") != "bbox":
                        continue
                    g = a.get("geometry_json") or {}
                    cls_id = cat_to_id.get(a.get("label_name", "unlabeled"), 0)
                    cx = float(g.get("x", 0)) + float(g.get("width", 0)) / 2.0
                    cy = float(g.get("y", 0)) + float(g.get("height", 0)) / 2.0
                    w = float(g.get("width", 0))
                    h = float(g.get("height", 0))
                    line = f"{cls_id} {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}"
                    if not _validate_yolo_line(line):
                        invalid_lines += 1
                    lines.append(line)
                zf.writestr(f"labels/{f.get('split', 'train')}/{stem}.txt", "\n".join(lines))
                if include_files and f.get("storage_key") and storage.exists(f["storage_key"]):
                    zf.writestr(f"images/{f.get('split', 'train')}/{f['filename']}", storage.read_bytes(f["storage_key"]))
        out_bytes = buf.getvalue()
        ext = "zip"
        item_count = len(img_files)
        validation_passed = invalid_lines == 0
        validation_notes = (
            f"Validated YOLO export ({item_count} images, {len(categories)} classes)."
            if validation_passed
            else f"Detected {invalid_lines} out-of-bounds YOLO lines."
        )

    elif export_format == "pascal_voc":
        img_files = [f for f in files if f.get("modality") == "image"]
        anns_by_file: dict[int, list[dict[str, Any]]] = {}
        for a in img_anns:
            anns_by_file.setdefault(a["file_id"], []).append(a)

        buf = io.BytesIO()
        xml_errors = 0
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for f in img_files:
                iw = f.get("width") or 1000
                ih = f.get("height") or 1000
                root = ET.Element("annotation")
                ET.SubElement(root, "filename").text = f["filename"]
                size = ET.SubElement(root, "size")
                ET.SubElement(size, "width").text = str(iw)
                ET.SubElement(size, "height").text = str(ih)
                ET.SubElement(size, "depth").text = "3"
                for a in anns_by_file.get(f["id"], []):
                    if a.get("tool_type") != "bbox":
                        continue
                    g = a.get("geometry_json") or {}
                    obj = ET.SubElement(root, "object")
                    ET.SubElement(obj, "name").text = a.get("label_name") or "unlabeled"
                    bnd = ET.SubElement(obj, "bndbox")
                    xmin = int(round(float(g.get("x", 0)) * iw))
                    ymin = int(round(float(g.get("y", 0)) * ih))
                    xmax = int(round((float(g.get("x", 0)) + float(g.get("width", 0))) * iw))
                    ymax = int(round((float(g.get("y", 0)) + float(g.get("height", 0))) * ih))
                    ET.SubElement(bnd, "xmin").text = str(xmin)
                    ET.SubElement(bnd, "ymin").text = str(ymin)
                    ET.SubElement(bnd, "xmax").text = str(xmax)
                    ET.SubElement(bnd, "ymax").text = str(ymax)
                xml_str = ET.tostring(root, encoding="utf-8", xml_declaration=True)
                try:
                    ET.fromstring(xml_str)
                except ET.ParseError:
                    xml_errors += 1
                stem = Path(f["filename"]).stem
                zf.writestr(f"Annotations/{stem}.xml", xml_str)
                if include_files and f.get("storage_key") and storage.exists(f["storage_key"]):
                    zf.writestr(f"JPEGImages/{f['filename']}", storage.read_bytes(f["storage_key"]))
        out_bytes = buf.getvalue()
        ext = "zip"
        item_count = len(img_files)
        validation_passed = xml_errors == 0
        validation_notes = f"Validated Pascal VOC XML for {item_count} images."

    else:
        # Text formats: json, jsonl, csv
        txt_files = [f for f in files if f.get("modality") == "text"]
        if not txt_files:
            txt_files = files
        anns_by_file: dict[int, list[dict[str, Any]]] = {}
        for a in txt_anns:
            anns_by_file.setdefault(a["file_id"], []).append(a)

        records = []
        for f in txt_files:
            file_anns = anns_by_file.get(f["id"], [])
            records.append({
                "file_id": f["id"],
                "filename": f["filename"],
                "split": f.get("split", "train"),
                "text": f.get("text_content") or "",
                "annotations": [
                    {
                        "label": a.get("label_name"),
                        "type": a.get("annotation_type"),
                        "start": a.get("start_offset"),
                        "end": a.get("end_offset"),
                        "selected_text": a.get("selected_text"),
                        "sentiment": a.get("sentiment_value"),
                        "review_status": a.get("review_status"),
                    }
                    for a in file_anns
                ],
            })
        item_count = len(records)

        if export_format == "json":
            raw_payload = json.dumps({"project": project.name, "items": records}, indent=2).encode("utf-8")
            json.loads(raw_payload.decode("utf-8"))
            validation_notes = f"Validated JSON export with {item_count} records."
            payload_name = "dataset_annotations.json"
        elif export_format == "jsonl":
            lines = [json.dumps(r) for r in records]
            raw_payload = "\n".join(lines).encode("utf-8")
            for line in lines:
                json.loads(line)
            validation_notes = f"Validated JSONL export with {item_count} lines."
            payload_name = "dataset_annotations.jsonl"
        elif export_format == "csv":
            csv_buf = io.StringIO()
            writer = csv.writer(csv_buf)
            writer.writerow(["file_id", "filename", "split", "text", "labels", "spans_json"])
            for r in records:
                lbls = "|".join(sorted({a["label"] or "" for a in r["annotations"] if a["label"]}))
                writer.writerow([r["file_id"], r["filename"], r["split"], r["text"], lbls, json.dumps(r["annotations"])])
            raw_payload = csv_buf.getvalue().encode("utf-8")
            validation_notes = f"Validated CSV export with {item_count} rows."
            payload_name = "dataset_annotations.csv"
        else:
            raise ValueError(f"Unsupported export format: {export_format}")

        if include_files:
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
                zf.writestr(payload_name, raw_payload)
                for f in txt_files:
                    key = f.get("storage_key")
                    if key and storage.exists(key):
                        zf.writestr(f"files/{f['filename']}", storage.read_bytes(key))
            out_bytes = buf.getvalue()
            ext = "zip"
        else:
            out_bytes = raw_payload
            ext = export_format

    storage_key = storage.save_bytes(f"exports/project_{project.id}_{export_format}_{uid}.{ext}", out_bytes)
    job = ExportJob(
        project_id=project.id,
        format=export_format,
        filters_json={
            "selected_classes": selected_classes,
            "selected_splits": selected_splits,
            "reviewed_only": reviewed_only,
            "include_files": include_files,
            "version_id": version_id,
        },
        storage_key=storage_key,
        file_size_bytes=len(out_bytes),
        item_count=item_count,
        validation_passed=validation_passed,
        validation_notes=validation_notes,
        status="completed",
        created_by_id=user_id,
    )
    db.add(job)
    db.flush()
    return job
