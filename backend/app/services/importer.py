from __future__ import annotations

import csv
import hashlib
import io
import json
import uuid
import zipfile
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image, UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.storage import StorageBackend
from app.database.models import Dataset, DatasetFile, Label, TextAnnotation

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".tiff", ".tif"}
TEXT_EXTENSIONS = {".txt", ".csv", ".json", ".jsonl"}
SUPPORTED_EXTENSIONS = IMAGE_EXTENSIONS | TEXT_EXTENSIONS | {".zip"}

MAX_ZIP_UNCOMPRESSED_BYTES = 250 * 1024 * 1024  # 250 MB zip-bomb guard
MAX_TEXT_ROWS_PER_FILE = 5000


def compute_dhash(image: Image.Image, hash_size: int = 8) -> str:
    """Compute 64-bit difference hash (dHash) for near-duplicate image detection."""
    gray = image.convert("L").resize((hash_size + 1, hash_size), Image.Resampling.LANCZOS)
    pixels = np.asarray(gray, dtype=np.int16)
    diff = pixels[:, 1:] > pixels[:, :-1]
    bits = "".join("1" if bit else "0" for bit in diff.flatten())
    return f"{int(bits, 2):016x}"


def hamming_distance_hex(h1: str, h2: str) -> int:
    try:
        return bin(int(h1, 16) ^ int(h2, 16)).count("1")
    except ValueError:
        return 64


def preview_tabular_bytes(filename: str, raw_bytes: bytes) -> dict[str, Any]:
    """Inspect CSV, JSON, or JSONL columns and sample rows before importing."""
    ext = Path(filename).suffix.lower()
    text = raw_bytes.decode("utf-8-sig", errors="replace")

    if ext == ".csv":
        reader = csv.DictReader(io.StringIO(text))
        rows = []
        for idx, row in enumerate(reader):
            rows.append(dict(row))
            if idx >= 4:
                break
        return {"filename": filename, "format": "csv", "columns": reader.fieldnames or [], "sample_rows": rows}

    if ext == ".jsonl":
        rows = []
        columns: list[str] = []
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped:
                continue
            obj = json.loads(stripped)
            if isinstance(obj, dict):
                for k in obj.keys():
                    if k not in columns:
                        columns.append(str(k))
                rows.append(obj)
            if len(rows) >= 5:
                break
        return {"filename": filename, "format": "jsonl", "columns": columns, "sample_rows": rows}

    if ext == ".json":
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            # Support { "data": [...] } or single record
            for candidate_key in ("data", "items", "records", "samples"):
                if isinstance(parsed.get(candidate_key), list):
                    parsed = parsed[candidate_key]
                    break
            else:
                parsed = [parsed]
        if not isinstance(parsed, list):
            raise ValueError("JSON root must be an array of objects or a record object.")
        rows = [r for r in parsed[:5] if isinstance(r, dict)]
        columns = []
        for r in rows:
            for k in r.keys():
                if str(k) not in columns:
                    columns.append(str(k))
        return {"filename": filename, "format": "json", "columns": columns, "sample_rows": rows}

    raise ValueError(f"Preview is supported for .csv, .json, and .jsonl files (got {ext}).")


def _extract_text_records(
    filename: str,
    ext: str,
    raw_bytes: bytes,
    column_mapping: dict[str, Any],
) -> list[dict[str, Any]]:
    text = raw_bytes.decode("utf-8-sig")
    if not text.strip():
        raise ValueError("File is empty.")

    if ext == ".txt":
        lines_mode = bool(column_mapping.get("split_lines", False))
        if lines_mode:
            records = []
            for idx, line in enumerate(text.splitlines()):
                clean = line.strip()
                if clean:
                    records.append({"text": clean, "row_index": idx + 1})
            if not records:
                raise ValueError("Text file contains no non-empty lines.")
            return records[:MAX_TEXT_ROWS_PER_FILE]
        return [{"text": text.strip(), "row_index": 1}]

    text_col = (column_mapping.get("text_column") or "").strip()
    label_col = (column_mapping.get("label_column") or "").strip()
    split_col = (column_mapping.get("split_column") or "").strip()

    rows: list[dict[str, Any]] = []
    if ext == ".csv":
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            raise ValueError("CSV file has no header row.")
        for row in reader:
            rows.append(dict(row))
            if len(rows) >= MAX_TEXT_ROWS_PER_FILE:
                break
    elif ext == ".jsonl":
        for line_num, line in enumerate(text.splitlines(), start=1):
            stripped = line.strip()
            if not stripped:
                continue
            try:
                obj = json.loads(stripped)
            except json.JSONDecodeError as exc:
                raise ValueError(f"Invalid JSONL at line {line_num}: {exc}") from exc
            if not isinstance(obj, dict):
                raise ValueError(f"JSONL line {line_num} must be a JSON object.")
            rows.append(obj)
            if len(rows) >= MAX_TEXT_ROWS_PER_FILE:
                break
    elif ext == ".json":
        try:
            parsed = json.loads(text)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON file: {exc}") from exc
        if isinstance(parsed, dict):
            for candidate_key in ("data", "items", "records", "samples"):
                if isinstance(parsed.get(candidate_key), list):
                    parsed = parsed[candidate_key]
                    break
            else:
                parsed = [parsed]
        if not isinstance(parsed, list):
            raise ValueError("JSON root must be an array or object.")
        for item in parsed[:MAX_TEXT_ROWS_PER_FILE]:
            if isinstance(item, dict):
                rows.append(item)
            elif isinstance(item, str) and item.strip():
                rows.append({"text": item.strip()})

    if not rows:
        raise ValueError("No valid rows found in structured file.")

    # Auto-detect text column when omitted
    if not text_col:
        sample_keys = list(rows[0].keys())
        for candidate in ("text", "content", "sentence", "document", "body", "review", "message", "prompt"):
            for k in sample_keys:
                if str(k).lower() == candidate:
                    text_col = str(k)
                    break
            if text_col:
                break
        if not text_col and len(sample_keys) == 1:
            text_col = str(sample_keys[0])
        if not text_col:
            raise ValueError(
                f"Could not infer text column from {sample_keys}. Specify text_column in column mapping."
            )

    records: list[dict[str, Any]] = []
    for idx, row in enumerate(rows, start=1):
        val = row.get(text_col)
        if val is None or not str(val).strip():
            continue
        rec: dict[str, Any] = {
            "text": str(val).strip(),
            "row_index": idx,
            "raw_metadata": {k: v for k, v in row.items() if k != text_col},
        }
        if label_col and row.get(label_col) not in (None, ""):
            rec["label"] = str(row[label_col]).strip()
        if split_col and str(row.get(split_col, "")).strip().lower() in {"train", "val", "test"}:
            rec["split"] = str(row[split_col]).strip().lower()
        records.append(rec)

    if not records:
        raise ValueError(f"Column '{text_col}' had no non-empty text records.")
    return records


def _ingest_single_file(
    db: Session,
    storage: StorageBackend,
    *,
    dataset: Dataset,
    project_id: int,
    filename: str,
    raw_bytes: bytes,
    default_split: str,
    column_mapping: dict[str, Any],
    skip_duplicates: bool,
    existing_hashes: set[str],
    user_id: Optional[int],
) -> tuple[list[DatasetFile], int, list[dict[str, str]]]:
    clean_name = Path(filename).name
    ext = Path(clean_name).suffix.lower()
    if ext not in IMAGE_EXTENSIONS and ext not in TEXT_EXTENSIONS:
        return [], 0, [{"filename": filename, "reason": f"Unsupported file extension '{ext}'."}]

    if not raw_bytes:
        return [], 0, [{"filename": filename, "reason": "Empty file (0 bytes)."}]

    imported: list[DatasetFile] = []
    duplicates = 0
    errors: list[dict[str, str]] = []

    if ext in IMAGE_EXTENSIONS:
        sha256 = hashlib.sha256(raw_bytes).hexdigest()
        if skip_duplicates and sha256 in existing_hashes:
            return [], 1, [{"filename": filename, "reason": "Duplicate image file (identical SHA-256 already in project)."}]

        try:
            with Image.open(io.BytesIO(raw_bytes)) as img:
                img.verify()
            with Image.open(io.BytesIO(raw_bytes)) as img:
                rgb_img = img.convert("RGB")
                width, height = rgb_img.size
                phash = compute_dhash(rgb_img)

                thumb = rgb_img.copy()
                thumb.thumbnail((360, 260), Image.Resampling.LANCZOS)
                thumb_buf = io.BytesIO()
                thumb.save(thumb_buf, format="JPEG", quality=82)
                thumb_bytes = thumb_buf.getvalue()
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            return [], 0, [{"filename": filename, "reason": f"Corrupted or invalid image file: {exc}"}]

        uid = uuid.uuid4().hex[:12]
        storage_key = storage.save_bytes(f"projects/{project_id}/images/{uid}_{clean_name}", raw_bytes)
        thumb_key = storage.save_bytes(f"projects/{project_id}/thumbs/{uid}.jpg", thumb_bytes)
        mime_map = {
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".webp": "image/webp",
            ".tiff": "image/tiff",
            ".tif": "image/tiff",
        }

        df = DatasetFile(
            dataset_id=dataset.id,
            project_id=project_id,
            filename=clean_name,
            file_ext=ext,
            mime_type=mime_map.get(ext, "application/octet-stream"),
            modality="image",
            storage_key=storage_key,
            thumbnail_key=thumb_key,
            file_size_bytes=len(raw_bytes),
            sha256_hash=sha256,
            perceptual_hash=phash,
            width=width,
            height=height,
            split=default_split,
            annotation_status="unannotated",
            metadata_json={"original_filename": filename},
        )
        db.add(df)
        db.flush()
        existing_hashes.add(sha256)
        imported.append(df)
        return imported, duplicates, errors

    # Text / structured files
    try:
        records = _extract_text_records(clean_name, ext, raw_bytes, column_mapping)
    except (UnicodeDecodeError, ValueError) as exc:
        return [], 0, [{"filename": filename, "reason": str(exc)}]

    # Pre-fetch project labels if label column mapped
    label_cache: dict[str, Label] = {
        lbl.name.lower(): lbl
        for lbl in db.scalars(select(Label).where(Label.project_id == project_id)).all()
    }
    palette = ["#28C7E8", "#7955F5", "#20D6B0", "#318BFF", "#28D69A", "#F59E0B", "#EC4899"]

    for rec in records:
        content = rec["text"]
        sha256 = hashlib.sha256(content.encode("utf-8")).hexdigest()
        rec_name = clean_name if len(records) == 1 else f"{Path(clean_name).stem}_row_{rec['row_index']}.txt"

        if skip_duplicates and sha256 in existing_hashes:
            duplicates += 1
            continue

        uid = uuid.uuid4().hex[:12]
        storage_key = storage.save_bytes(
            f"projects/{project_id}/texts/{uid}_{rec_name}",
            content.encode("utf-8"),
        )
        df = DatasetFile(
            dataset_id=dataset.id,
            project_id=project_id,
            filename=rec_name,
            file_ext=".txt" if len(records) > 1 else ext,
            mime_type="text/plain",
            modality="text",
            storage_key=storage_key,
            file_size_bytes=len(content.encode("utf-8")),
            sha256_hash=sha256,
            text_content=content,
            split=rec.get("split", default_split),
            annotation_status="unannotated",
            metadata_json={
                "source_file": clean_name,
                "row_index": rec["row_index"],
                **(rec.get("raw_metadata") or {}),
            },
        )
        db.add(df)
        db.flush()
        existing_hashes.add(sha256)

        if rec.get("label"):
            lbl_name = rec["label"]
            lbl = label_cache.get(lbl_name.lower())
            if lbl is None:
                lbl = Label(
                    project_id=project_id,
                    name=lbl_name[:80],
                    color=palette[len(label_cache) % len(palette)],
                )
                db.add(lbl)
                db.flush()
                label_cache[lbl_name.lower()] = lbl

            ann = TextAnnotation(
                file_id=df.id,
                project_id=project_id,
                label_id=lbl.id,
                annotation_type="classification",
                selected_text=content[:200],
                review_status="pending",
                is_ai_generated=False,
                created_by_id=user_id,
            )
            db.add(ann)
            df.annotation_status = "annotated"

        imported.append(df)

    return imported, duplicates, errors


def import_uploaded_files(
    db: Session,
    storage: StorageBackend,
    *,
    project_id: int,
    dataset_name: str,
    files: list[tuple[str, bytes]],
    default_split: str = "train",
    column_mapping: Optional[dict[str, Any]] = None,
    skip_duplicates: bool = True,
    user_id: Optional[int] = None,
) -> dict[str, Any]:
    if not files:
        raise ValueError("No files provided for import.")

    mapping = column_mapping or {}
    existing_hashes = set(
        db.scalars(select(DatasetFile.sha256_hash).where(DatasetFile.project_id == project_id)).all()
    )

    # Determine modality from filenames
    exts = {Path(name).suffix.lower() for name, _ in files}
    has_img = bool(exts & IMAGE_EXTENSIONS)
    has_txt = bool(exts & TEXT_EXTENSIONS)
    modality = "mixed" if (has_img and has_txt) else ("text" if has_txt and not has_img else "image")

    dataset = Dataset(
        project_id=project_id,
        name=dataset_name.strip() or "Imported Dataset",
        modality=modality,
        source_type="zip" if ".zip" in exts else "upload",
        column_mapping_json=mapping,
        created_by_id=user_id,
    )
    db.add(dataset)
    db.flush()

    all_imported: list[DatasetFile] = []
    total_duplicates = 0
    all_errors: list[dict[str, str]] = []

    for orig_name, raw_bytes in files:
        ext = Path(orig_name).suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            all_errors.append({"filename": orig_name, "reason": f"Unsupported file format '{ext}'."})
            continue

        if ext == ".zip":
            try:
                with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
                    total_uncompressed = sum(info.file_size for info in zf.infolist())
                    if total_uncompressed > MAX_ZIP_UNCOMPRESSED_BYTES:
                        all_errors.append({
                            "filename": orig_name,
                            "reason": "ZIP uncompressed size exceeds 250 MB safety limit.",
                        })
                        continue
                    for info in zf.infolist():
                        if info.is_dir():
                            continue
                        member_name = info.filename.replace("\\", "/")
                        if member_name.startswith("__MACOSX") or Path(member_name).name.startswith("."):
                            continue
                        if ".." in Path(member_name).parts:
                            all_errors.append({"filename": member_name, "reason": "Blocked unsafe ZIP path traversal."})
                            continue
                        member_bytes = zf.read(info)
                        imp, dups, errs = _ingest_single_file(
                            db,
                            storage,
                            dataset=dataset,
                            project_id=project_id,
                            filename=member_name,
                            raw_bytes=member_bytes,
                            default_split=default_split,
                            column_mapping=mapping,
                            skip_duplicates=skip_duplicates,
                            existing_hashes=existing_hashes,
                            user_id=user_id,
                        )
                        all_imported.extend(imp)
                        total_duplicates += dups
                        all_errors.extend(errs)
            except zipfile.BadZipFile:
                all_errors.append({"filename": orig_name, "reason": "Corrupted or invalid ZIP archive."})
            continue

        imp, dups, errs = _ingest_single_file(
            db,
            storage,
            dataset=dataset,
            project_id=project_id,
            filename=orig_name,
            raw_bytes=raw_bytes,
            default_split=default_split,
            column_mapping=mapping,
            skip_duplicates=skip_duplicates,
            existing_hashes=existing_hashes,
            user_id=user_id,
        )
        all_imported.extend(imp)
        total_duplicates += dups
        all_errors.extend(errs)

    # Update dataset modality based on actual imported files
    if all_imported:
        imported_mods = {f.modality for f in all_imported}
        dataset.modality = "mixed" if len(imported_mods) > 1 else next(iter(imported_mods))

    db.flush()
    return {
        "dataset": dataset,
        "imported_files": all_imported,
        "duplicate_count": total_duplicates,
        "errors": all_errors,
    }
