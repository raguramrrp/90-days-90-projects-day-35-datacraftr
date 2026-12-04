from __future__ import annotations

from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.storage import StorageBackend
from app.database.models import AISuggestion, DatasetFile, Label, TextAnnotation

# Standard 91 COCO category names for torchvision FasterRCNN
COCO_INSTANCE_CATEGORY_NAMES = [
    "__background__", "person", "bicycle", "car", "motorcycle", "airplane", "bus",
    "train", "truck", "boat", "traffic light", "fire hydrant", "N/A", "stop sign",
    "parking meter", "bench", "bird", "cat", "dog", "horse", "sheep", "cow",
    "elephant", "bear", "zebra", "giraffe", "N/A", "backpack", "umbrella", "N/A", "N/A",
    "handbag", "tie", "suitcase", "frisbee", "skis", "snowboard", "sports ball",
    "kite", "baseball bat", "baseball glove", "skateboard", "surfboard", "tennis racket",
    "bottle", "N/A", "wine glass", "cup", "fork", "knife", "spoon", "bowl",
    "banana", "apple", "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza",
    "donut", "cake", "chair", "couch", "potted plant", "bed", "N/A", "dining table",
    "N/A", "N/A", "toilet", "N/A", "tv", "laptop", "mouse", "remote", "keyboard",
    "cell phone", "microwave", "oven", "toaster", "sink", "refrigerator", "N/A", "book",
    "clock", "vase", "scissors", "teddy bear", "hair drier", "toothbrush",
]

_IMAGE_DETECTOR = None
_IMAGE_DETECTOR_ERROR: Optional[str] = None
_NER_PIPELINE = None
_NER_ERROR: Optional[str] = None
_SENTIMENT_PIPELINE = None
_SENTIMENT_ERROR: Optional[str] = None


def _torch_weights_cached(filename_hint: str) -> bool:
    cache_dir = Path.home() / ".cache" / "torch" / "hub" / "checkpoints"
    if not cache_dir.exists():
        return False
    return any(filename_hint in p.name for p in cache_dir.iterdir() if p.is_file())


def get_ai_status() -> dict[str, Any]:
    settings = get_settings()
    import torch

    cuda_available = bool(torch.cuda.is_available())
    img_cached = _torch_weights_cached("fasterrcnn_mobilenet_v3_large_320_fpn")

    hf_cache = Path.home() / ".cache" / "huggingface" / "hub"
    ner_cached = False
    sent_cached = False
    if hf_cache.exists():
        dirs = [d.name for d in hf_cache.iterdir() if d.is_dir()]
        ner_slug = settings.TEXT_AI_NER_MODEL.replace("/", "--")
        sent_slug = settings.TEXT_AI_SENTIMENT_MODEL.replace("/", "--")
        ner_cached = any(ner_slug in d for d in dirs)
        sent_cached = any(sent_slug in d for d in dirs)

    return {
        "device": "cuda" if cuda_available else "cpu",
        "allow_model_download": settings.ALLOW_MODEL_DOWNLOAD,
        "confidence_threshold": settings.AI_CONFIDENCE_THRESHOLD,
        "models": {
            "image_detector": {
                "name": settings.IMAGE_AI_MODEL,
                "weights_cached": img_cached,
                "ready": img_cached or settings.ALLOW_MODEL_DOWNLOAD,
                "error": _IMAGE_DETECTOR_ERROR,
            },
            "text_ner": {
                "name": settings.TEXT_AI_NER_MODEL,
                "weights_cached": ner_cached,
                "ready": ner_cached or settings.ALLOW_MODEL_DOWNLOAD,
                "error": _NER_ERROR,
            },
            "text_sentiment": {
                "name": settings.TEXT_AI_SENTIMENT_MODEL,
                "weights_cached": sent_cached,
                "ready": sent_cached or settings.ALLOW_MODEL_DOWNLOAD,
                "error": _SENTIMENT_ERROR,
            },
            "local_tfidf_classifier": {
                "name": "sklearn-tfidf-logreg",
                "weights_cached": True,
                "ready": True,
                "note": "Trains locally on >=4 labeled text samples across >=2 project classes (zero downloads).",
            },
        },
    }


def _load_image_detector():
    global _IMAGE_DETECTOR, _IMAGE_DETECTOR_ERROR
    if _IMAGE_DETECTOR is not None:
        return _IMAGE_DETECTOR, None

    settings = get_settings()
    if not settings.ALLOW_MODEL_DOWNLOAD and not _torch_weights_cached("fasterrcnn_mobilenet_v3_large_320_fpn"):
        msg = (
            "Image detector weights are not cached locally and ALLOW_MODEL_DOWNLOAD=false. "
            "Set ALLOW_MODEL_DOWNLOAD=true in .env or Settings to download torchvision FasterRCNN weights (~74 MB)."
        )
        _IMAGE_DETECTOR_ERROR = msg
        return None, msg

    try:
        from torchvision.models.detection import (
            FasterRCNN_MobileNet_V3_Large_320_FPN_Weights,
            fasterrcnn_mobilenet_v3_large_320_fpn,
        )

        weights = FasterRCNN_MobileNet_V3_Large_320_FPN_Weights.DEFAULT
        model = fasterrcnn_mobilenet_v3_large_320_fpn(weights=weights)
        model.eval()
        _IMAGE_DETECTOR = model
        _IMAGE_DETECTOR_ERROR = None
        return model, None
    except Exception as exc:
        _IMAGE_DETECTOR_ERROR = f"Failed to load image detection model: {exc}"
        return None, _IMAGE_DETECTOR_ERROR


def _load_hf_pipeline(task: str, model_name: str):
    settings = get_settings()
    try:
        from transformers import pipeline

        kwargs: dict[str, Any] = {"model": model_name, "local_files_only": not settings.ALLOW_MODEL_DOWNLOAD}
        if task == "ner":
            kwargs["aggregation_strategy"] = "simple"
        pipe = pipeline(task, **kwargs)
        return pipe, None
    except Exception as exc:
        return None, (
            f"Model '{model_name}' unavailable locally"
            + (" (ALLOW_MODEL_DOWNLOAD=false)." if not settings.ALLOW_MODEL_DOWNLOAD else f": {exc}")
        )


def _train_local_text_classifier(db: Session, project_id: int):
    rows = db.execute(
        select(DatasetFile.text_content, Label.name)
        .join(TextAnnotation, TextAnnotation.file_id == DatasetFile.id)
        .join(Label, Label.id == TextAnnotation.label_id)
        .where(
            DatasetFile.project_id == project_id,
            DatasetFile.text_content.is_not(None),
            TextAnnotation.annotation_type.in_(["classification", "sentiment"]),
        )
    ).all()

    texts = [r[0] for r in rows if r[0] and r[1]]
    labels = [r[1] for r in rows if r[0] and r[1]]
    unique_classes = set(labels)
    if len(texts) < 4 or len(unique_classes) < 2:
        return None, None

    vec = TfidfVectorizer(max_features=2000, ngram_range=(1, 2))
    X = vec.fit_transform(texts)
    clf = LogisticRegression(max_iter=500, class_weight="balanced")
    clf.fit(X, labels)
    return vec, clf


def run_ai_suggestions(
    db: Session,
    storage: StorageBackend,
    *,
    project_id: int,
    files: list[DatasetFile],
    task_mode: str = "auto",
    confidence_threshold: Optional[float] = None,
) -> dict[str, Any]:
    settings = get_settings()
    threshold = confidence_threshold if confidence_threshold is not None else settings.AI_CONFIDENCE_THRESHOLD
    created: list[AISuggestion] = []

    image_files = [f for f in files if f.modality == "image"]
    text_files = [f for f in files if f.modality == "text" and f.text_content]

    errors: list[str] = []
    used_model_names: list[str] = []

    # 1. Image object detection
    if image_files and task_mode in ("auto", "object_detection"):
        detector, det_err = _load_image_detector()
        if detector is None:
            errors.append(det_err or "Image detector unavailable.")
        else:
            import torch
            from torchvision.transforms.functional import to_tensor

            used_model_names.append(settings.IMAGE_AI_MODEL)
            for df in image_files:
                try:
                    img_path = storage.resolve_local_path(df.storage_key)
                    with Image.open(img_path) as im:
                        rgb = im.convert("RGB")
                        w, h = rgb.size
                        tensor = to_tensor(rgb)
                    with torch.no_grad():
                        outputs = detector([tensor])[0]

                    boxes = outputs["boxes"].cpu().numpy()
                    scores = outputs["scores"].cpu().numpy()
                    labels = outputs["labels"].cpu().numpy()

                    for box, score, cls_idx in zip(boxes, scores, labels):
                        conf = float(score)
                        if conf < threshold:
                            continue
                        cat_name = (
                            COCO_INSTANCE_CATEGORY_NAMES[int(cls_idx)]
                            if int(cls_idx) < len(COCO_INSTANCE_CATEGORY_NAMES)
                            else f"class_{int(cls_idx)}"
                        )
                        if cat_name == "N/A" or cat_name == "__background__":
                            continue
                        x1, y1, x2, y2 = [float(v) for v in box]
                        norm_bbox = {
                            "x": round(max(0.0, x1 / w), 5),
                            "y": round(max(0.0, y1 / h), 5),
                            "width": round(max(0.001, (x2 - x1) / w), 5),
                            "height": round(max(0.001, (y2 - y1) / h), 5),
                        }
                        sugg = AISuggestion(
                            file_id=df.id,
                            project_id=project_id,
                            modality="image",
                            model_name=settings.IMAGE_AI_MODEL,
                            suggested_label_name=cat_name,
                            tool_or_type="bbox",
                            payload_json=norm_bbox,
                            confidence=round(conf, 4),
                            status="pending",
                        )
                        db.add(sugg)
                        created.append(sugg)
                except Exception as exc:
                    errors.append(f"Image inference failed on {df.filename}: {exc}")

    # 2. Text AI assistance (NER / Sentiment / Local TF-IDF classification)
    if text_files and task_mode in ("auto", "ner", "sentiment", "classification"):
        # Try local TF-IDF classifier first when in classification mode or auto with training samples
        vec, clf = _train_local_text_classifier(db, project_id)
        if vec is not None and clf is not None and task_mode in ("auto", "classification"):
            used_model_names.append("sklearn-tfidf-logreg")
            for df in text_files:
                probs = clf.predict_proba(vec.transform([df.text_content or ""]))[0]
                best_idx = int(np.argmax(probs))
                conf = float(probs[best_idx])
                if conf < threshold:
                    continue
                pred_label = str(clf.classes_[best_idx])
                sugg = AISuggestion(
                    file_id=df.id,
                    project_id=project_id,
                    modality="text",
                    model_name="sklearn-tfidf-logreg",
                    suggested_label_name=pred_label,
                    tool_or_type="classification",
                    payload_json={"selected_text": (df.text_content or "")[:200]},
                    confidence=round(conf, 4),
                    status="pending",
                )
                db.add(sugg)
                created.append(sugg)
        elif task_mode in ("auto", "ner"):
            ner_pipe, ner_err = _load_hf_pipeline("ner", settings.TEXT_AI_NER_MODEL)
            if ner_pipe is None:
                errors.append(ner_err or "NER model unavailable.")
            else:
                used_model_names.append(settings.TEXT_AI_NER_MODEL)
                for df in text_files:
                    entities = ner_pipe((df.text_content or "")[:1500])
                    for ent in entities:
                        conf = float(ent.get("score", 0.0))
                        if conf < threshold:
                            continue
                        start = int(ent.get("start", 0))
                        end = int(ent.get("end", 0))
                        word = (df.text_content or "")[start:end] or str(ent.get("word", ""))
                        sugg = AISuggestion(
                            file_id=df.id,
                            project_id=project_id,
                            modality="text",
                            model_name=settings.TEXT_AI_NER_MODEL,
                            suggested_label_name=str(ent.get("entity_group", "ENTITY")),
                            tool_or_type="ner",
                            payload_json={
                                "start_offset": start,
                                "end_offset": end,
                                "selected_text": word,
                            },
                            confidence=round(conf, 4),
                            status="pending",
                        )
                        db.add(sugg)
                        created.append(sugg)
        elif task_mode == "sentiment":
            sent_pipe, sent_err = _load_hf_pipeline("sentiment-analysis", settings.TEXT_AI_SENTIMENT_MODEL)
            if sent_pipe is None:
                errors.append(sent_err or "Sentiment model unavailable.")
            else:
                used_model_names.append(settings.TEXT_AI_SENTIMENT_MODEL)
                for df in text_files:
                    res = sent_pipe((df.text_content or "")[:1500])[0]
                    conf = float(res.get("score", 0.0))
                    if conf < threshold:
                        continue
                    sugg = AISuggestion(
                        file_id=df.id,
                        project_id=project_id,
                        modality="text",
                        model_name=settings.TEXT_AI_SENTIMENT_MODEL,
                        suggested_label_name=str(res.get("label", "NEUTRAL")),
                        tool_or_type="sentiment",
                        payload_json={"sentiment_value": str(res.get("label", "NEUTRAL")).lower()},
                        confidence=round(conf, 4),
                        status="pending",
                    )
                    db.add(sugg)
                    created.append(sugg)
        else:
            errors.append(
                "Local TF-IDF classifier requires at least 4 labeled samples across 2+ classes in this project."
            )

    db.flush()

    if not used_model_names and errors:
        return {
            "status": "model_unavailable",
            "model_name": settings.IMAGE_AI_MODEL if image_files else settings.TEXT_AI_NER_MODEL,
            "message": " ".join(errors),
            "suggestions_created": 0,
            "suggestions": [],
        }

    status = "partial" if errors else "completed"
    msg = (
        f"Generated {len(created)} AI suggestion(s) using {', '.join(dict.fromkeys(used_model_names))}."
        + (f" Notes: {' '.join(errors)}" if errors else "")
    )
    return {
        "status": status,
        "model_name": ", ".join(dict.fromkeys(used_model_names)) or "none",
        "message": msg,
        "suggestions_created": len(created),
        "suggestions": created,
    }
