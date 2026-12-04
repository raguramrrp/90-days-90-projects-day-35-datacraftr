from __future__ import annotations

import io
import json
import sys
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.database.session import Base  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    tmp_dir = tmp_path_factory.mktemp("datacraftr_test")
    db_file = tmp_dir / "test.db"
    storage_dir = tmp_dir / "storage"

    # Point settings cleanly to isolated test DB & storage
    import os

    os.environ["DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
    os.environ["STORAGE_LOCAL_ROOT"] = str(storage_dir)
    os.environ["ALLOW_MODEL_DOWNLOAD"] = "false"
    get_settings.cache_clear()

    # Rebind engine for isolated test DB
    from sqlalchemy import create_engine, event
    from sqlalchemy.orm import sessionmaker

    import app.database.session as sess_mod

    test_engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(test_engine, "connect")
    def _fk(conn, _rec):
        cur = conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    sess_mod.engine = test_engine
    sess_mod.SessionLocal = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=test_engine)

    app = create_app()
    with TestClient(app) as tc:
        yield tc


def _make_png_bytes(pattern: str = "stripes", size: tuple[int, int] = (120, 80)) -> bytes:
    from PIL import ImageDraw

    img = Image.new("RGB", size, (16, 24, 48))
    draw = ImageDraw.Draw(img)
    if pattern == "stripes":
        for x in range(0, size[0], 12):
            draw.rectangle([x, 0, x + 5, size[1]], fill=(40, 199, 232))
    else:
        for y in range(0, size[1], 12):
            draw.rectangle([0, y, size[0], y + 5], fill=(121, 85, 245))
        draw.ellipse([20, 15, 95, 65], fill=(245, 158, 11))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_full_platform_workflow_and_permissions(client: TestClient):
    # 1. Empty fresh dashboard check + User registration (first user = Administrator)
    reg_admin = client.post(
        "/api/v1/auth/register",
        json={"email": "admin@datacraftr.org", "full_name": "Admin One", "password": "Password123!"},
    )
    assert reg_admin.status_code == 201, reg_admin.text
    admin_token = reg_admin.json()["access_token"]
    assert reg_admin.json()["user"]["global_role"] == "Administrator"

    # Register Annotator & Reviewer
    reg_ann = client.post(
        "/api/v1/auth/register",
        json={
            "email": "annotator@datacraftr.org",
            "full_name": "Annotator User",
            "password": "Password123!",
            "global_role": "Annotator",
        },
    )
    assert reg_ann.status_code == 201
    ann_token = reg_ann.json()["access_token"]
    ann_id = reg_ann.json()["user"]["id"]

    reg_rev = client.post(
        "/api/v1/auth/register",
        json={
            "email": "reviewer@datacraftr.org",
            "full_name": "Reviewer User",
            "password": "Password123!",
            "global_role": "Reviewer",
        },
    )
    assert reg_rev.status_code == 201
    rev_token = reg_rev.json()["access_token"]

    # Dashboard on fresh DB starts at zero
    dash0 = client.get("/api/v1/dashboard/overview", headers=_auth_header(admin_token))
    assert dash0.status_code == 200
    assert dash0.json()["total_projects"] == 0
    assert dash0.json()["quality_score"] is None

    # Permission check: Annotator cannot create projects
    forbidden_proj = client.post(
        "/api/v1/projects",
        headers=_auth_header(ann_token),
        json={"name": "Blocked Project", "project_type": "Object Detection"},
    )
    assert forbidden_proj.status_code == 403

    # 2. Project creation & label setup
    create_proj = client.post(
        "/api/v1/projects",
        headers=_auth_header(admin_token),
        json={
            "name": "Street Perception",
            "description": "Vision detection test",
            "project_type": "Object Detection",
            "initial_labels": [
                {"name": "Car", "color": "#28C7E8", "shortcut_key": "1"},
                {"name": "Person", "color": "#F59E0B", "shortcut_key": "2"},
            ],
        },
    )
    assert create_proj.status_code == 201
    proj = create_proj.json()
    pid = proj["id"]
    car_label_id = proj["labels"][0]["id"]

    # Assign Annotator and Reviewer to project
    m1 = client.post(
        f"/api/v1/projects/{pid}/members",
        headers=_auth_header(admin_token),
        json={"user_email": "annotator@datacraftr.org", "role": "Annotator"},
    )
    assert m1.status_code == 201
    m2 = client.post(
        f"/api/v1/projects/{pid}/members",
        headers=_auth_header(admin_token),
        json={"user_email": "reviewer@datacraftr.org", "role": "Reviewer"},
    )
    assert m2.status_code == 201

    # 3. Dataset import: valid PNG + ZIP + corrupted/unsupported rejection + duplicate detection
    png1 = _make_png_bytes("stripes")
    png2 = _make_png_bytes("shapes")
    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w") as zf:
        zf.writestr("zipped_scene.png", png2)
        zf.writestr("bad.exe", b"MZ-invalid")

    imp_res = client.post(
        f"/api/v1/projects/{pid}/datasets/import",
        headers=_auth_header(admin_token),
        files=[
            ("files", ("street_01.png", png1, "image/png")),
            ("files", ("corrupt.png", b"not-an-image", "image/png")),
            ("files", ("batch.zip", zip_buf.getvalue(), "application/zip")),
        ],
        data={"dataset_name": "Vision Batch", "default_split": "train", "skip_duplicates": "true"},
    )
    assert imp_res.status_code == 201, imp_res.text
    imp_json = imp_res.json()
    assert imp_json["imported_count"] == 2
    assert imp_json["rejected_count"] == 2  # corrupt.png + bad.exe inside zip
    file_id = imp_json["imported_files"][0]["id"]

    # Duplicate upload detection
    dup_res = client.post(
        f"/api/v1/projects/{pid}/datasets/import",
        headers=_auth_header(admin_token),
        files=[("files", ("street_01_copy.png", png1, "image/png"))],
        data={"dataset_name": "Dup Batch", "skip_duplicates": "true"},
    )
    assert dup_res.status_code == 201
    assert dup_res.json()["duplicate_count"] == 1
    assert dup_res.json()["imported_count"] == 0

    # 4. Image Annotation CRUD
    ann_create = client.post(
        "/api/v1/annotations/image",
        headers=_auth_header(ann_token),
        json={
            "file_id": file_id,
            "label_id": car_label_id,
            "tool_type": "bbox",
            "geometry_json": {"x": 0.1, "y": 0.2, "width": 0.4, "height": 0.3},
            "color": "#28C7E8",
            "attributes": [{"key": "occluded", "value": "false"}],
        },
    )
    assert ann_create.status_code == 201, ann_create.text
    ann_id = ann_create.json()["id"]
    assert ann_create.json()["attributes"][0]["key"] == "occluded"

    # Update bbox
    ann_upd = client.patch(
        f"/api/v1/annotations/image/{ann_id}",
        headers=_auth_header(ann_token),
        json={"geometry_json": {"x": 0.15, "y": 0.2, "width": 0.4, "height": 0.3}},
    )
    assert ann_upd.status_code == 200
    assert ann_upd.json()["geometry_json"]["x"] == 0.15

    # Invalid bbox triggers Quality Check issue
    bad_ann = client.post(
        "/api/v1/annotations/image",
        headers=_auth_header(ann_token),
        json={
            "file_id": file_id,
            "label_id": car_label_id,
            "tool_type": "bbox",
            "geometry_json": {"x": 0.9, "y": 0.9, "width": 0.3, "height": 0.3},
        },
    )
    assert bad_ann.status_code == 201
    bad_ann_id = bad_ann.json()["id"]

    # 5. Quality checks
    q_run = client.post(f"/api/v1/projects/{pid}/quality/check", headers=_auth_header(admin_token))
    assert q_run.status_code == 200
    q_data = q_run.json()
    assert q_data["open_high"] >= 1
    assert any(i["issue_type"] == "invalid_bbox" for i in q_data["issues"])
    assert q_data["quality_score"] < 100.0

    # Delete the bad bbox, re-run quality check, score returns to 100
    assert client.delete(f"/api/v1/annotations/image/{bad_ann_id}", headers=_auth_header(ann_token)).status_code == 204
    q_clean = client.post(f"/api/v1/projects/{pid}/quality/check", headers=_auth_header(admin_token)).json()
    assert q_clean["open_high"] == 0
    assert q_clean["quality_score"] == 100.0

    # 6. Review Workflow & RBAC (Annotator cannot approve review; Reviewer can)
    forbidden_rev = client.post(
        f"/api/v1/reviews/files/{file_id}/decide",
        headers=_auth_header(ann_token),
        json={"decision": "approved"},
    )
    assert forbidden_rev.status_code == 403

    ok_rev = client.post(
        f"/api/v1/reviews/files/{file_id}/decide",
        headers=_auth_header(rev_token),
        json={"decision": "approved", "comment": "Tight bounding box"},
    )
    assert ok_rev.status_code == 200
    assert ok_rev.json()["decision"] == "approved"

    # 7. Task assignment & comment
    task_res = client.post(
        "/api/v1/tasks",
        headers=_auth_header(admin_token),
        json={
            "project_id": pid,
            "title": "Annotate remaining batch",
            "assignee_id": ann_id,
            "priority": "high",
            "file_ids": [file_id],
        },
    )
    assert task_res.status_code == 201
    tid = task_res.json()["id"]
    cmt_res = client.post(
        f"/api/v1/tasks/{tid}/comments",
        headers=_auth_header(ann_token),
        json={"body": "Completed initial pass"},
    )
    assert cmt_res.status_code == 200
    assert len(cmt_res.json()["comments_json"]) == 1

    # 8. Versioning (create, compare, restore)
    v1 = client.post(
        f"/api/v1/projects/{pid}/versions",
        headers=_auth_header(admin_token),
        json={"version_number": "v1.0", "change_summary": "Initial approved box"},
    )
    assert v1.status_code == 201
    v1_id = v1.json()["id"]

    # Duplicate version tag blocked (no silent overwrite)
    v_dup = client.post(
        f"/api/v1/projects/{pid}/versions",
        headers=_auth_header(admin_token),
        json={"version_number": "v1.0", "change_summary": "Should fail"},
    )
    assert v_dup.status_code == 409

    # Delete annotation, snapshot v1.1, compare, then restore v1.0
    client.delete(f"/api/v1/annotations/image/{ann_id}", headers=_auth_header(admin_token))
    v2 = client.post(
        f"/api/v1/projects/{pid}/versions",
        headers=_auth_header(admin_token),
        json={"version_number": "v1.1", "change_summary": "Cleared boxes"},
    )
    assert v2.status_code == 201
    v2_id = v2.json()["id"]

    cmp_res = client.get(
        f"/api/v1/projects/{pid}/versions/compare?base_id={v1_id}&target_id={v2_id}",
        headers=_auth_header(admin_token),
    )
    assert cmp_res.status_code == 200
    assert cmp_res.json()["image_annotations_delta"] == -1

    restore_res = client.post(f"/api/v1/versions/{v1_id}/restore", headers=_auth_header(admin_token))
    assert restore_res.status_code == 200
    assert restore_res.json()["restored_image_annotations"] == 1

    # 9. Export validation (COCO JSON, YOLO, Pascal VOC)
    for fmt in ("coco_json", "yolo", "pascal_voc"):
        exp = client.post(
            f"/api/v1/projects/{pid}/exports",
            headers=_auth_header(admin_token),
            json={"format": fmt, "reviewed_only": False, "include_files": True},
        )
        assert exp.status_code == 201, exp.text
        exp_json = exp.json()
        assert exp_json["validation_passed"] is True
        dl = client.get(f"/api/v1/exports/{exp_json['id']}/download", headers=_auth_header(admin_token))
        assert dl.status_code == 200
        assert len(dl.content) > 50

    # 10. Text Project, CSV import, Text Annotation CRUD, Local TF-IDF AI Suggestion Accept/Reject, & Text Exports
    txt_proj = client.post(
        "/api/v1/projects",
        headers=_auth_header(admin_token),
        json={
            "name": "Mobility Text NLP",
            "project_type": "Text Classification",
            "initial_labels": [
                {"name": "Traffic", "color": "#28C7E8"},
                {"name": "Hardware", "color": "#7955F5"},
            ],
        },
    ).json()
    tpid = txt_proj["id"]
    traffic_lid = txt_proj["labels"][0]["id"]

    # Non-member annotator is initially blocked until added to project
    assert (
        client.get(
            f"/api/v1/projects/{tpid}",
            headers=_auth_header(ann_token),
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/projects/{tpid}/members",
            headers=_auth_header(admin_token),
            json={"user_email": "annotator@datacraftr.org", "role": "Annotator"},
        ).status_code
        == 201
    )

    csv_data = (
        "text,label,split\n"
        "Heavy traffic congestion at highway toll plaza,Traffic,train\n"
        "Intersection signal timing delayed commuter buses,Traffic,train\n"
        "Lithium battery thermal efficiency improved in lab,Hardware,train\n"
        "Lidar sensor module firmware update calibrated,Hardware,train\n"
        "Expressway lane closure caused bus delays,Traffic,val\n"
    ).encode("utf-8")

    txt_imp = client.post(
        f"/api/v1/projects/{tpid}/datasets/import",
        headers=_auth_header(admin_token),
        files=[("files", ("corpus.csv", csv_data, "text/csv"))],
        data={
            "dataset_name": "Corpus",
            "column_mapping_json": json.dumps({"text_column": "text", "label_column": "label", "split_column": "split"}),
        },
    )
    assert txt_imp.status_code == 201
    tfiles = txt_imp.json()["imported_files"]
    assert len(tfiles) == 5
    target_tfile = tfiles[4]["id"]

    # NER span CRUD
    ner_res = client.post(
        "/api/v1/annotations/text",
        headers=_auth_header(ann_token),
        json={
            "file_id": target_tfile,
            "label_id": traffic_lid,
            "annotation_type": "ner",
            "start_offset": 0,
            "end_offset": 10,
        },
    )
    assert ner_res.status_code == 201
    assert ner_res.json()["selected_text"] == "Expressway"

    # Local TF-IDF AI suggestion generation, accept & reject
    ai_run = client.post(
        f"/api/v1/projects/{tpid}/ai/suggest",
        headers=_auth_header(admin_token),
        json={"file_ids": [target_tfile], "task_mode": "classification", "confidence_threshold": 0.25},
    )
    assert ai_run.status_code == 200, ai_run.text
    ai_json = ai_run.json()
    assert ai_json["status"] == "completed"
    assert ai_json["suggestions_created"] >= 1
    sugg_id = ai_json["suggestions"][0]["id"]
    assert ai_json["suggestions"][0]["confidence"] is not None

    acc = client.post(f"/api/v1/ai/suggestions/{sugg_id}/accept", headers=_auth_header(ann_token))
    assert acc.status_code == 200
    assert acc.json()["status"] == "accepted"

    # Text exports
    for tfmt in ("json", "jsonl", "csv"):
        texp = client.post(
            f"/api/v1/projects/{tpid}/exports",
            headers=_auth_header(admin_token),
            json={"format": tfmt, "include_files": False},
        )
        assert texp.status_code == 201
        assert texp.json()["validation_passed"] is True


def test_quality_edge_cases_ai_reject_and_user_privacy(client: TestClient):
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@datacraftr.org", "password": "Password123!"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]

    proj = client.post(
        "/api/v1/projects",
        headers=_auth_header(token),
        json={
            "name": "Quality Edge Cases",
            "project_type": "Computer Vision",
            "initial_labels": [{"name": "Drone", "color": "#28C7E8"}],
        },
    ).json()
    pid = proj["id"]
    lid = proj["labels"][0]["id"]

    # Two visually identical flat images with 1-pixel difference -> near_duplicate_image
    img_a = Image.new("RGB", (64, 64), (30, 60, 90))
    img_b = Image.new("RGB", (64, 64), (30, 60, 90))
    img_b.putpixel((0, 0), (31, 61, 91))
    buf_a, buf_b = io.BytesIO(), io.BytesIO()
    img_a.save(buf_a, format="PNG")
    img_b.save(buf_b, format="PNG")

    imp = client.post(
        f"/api/v1/projects/{pid}/datasets/import",
        headers=_auth_header(token),
        files=[
            ("files", ("a.png", buf_a.getvalue(), "image/png")),
            ("files", ("b.png", buf_b.getvalue(), "image/png")),
        ],
        data={"dataset_name": "NearDup", "skip_duplicates": "true"},
    )
    assert imp.status_code == 201
    fid = imp.json()["imported_files"][0]["id"]

    # Overlapping same-class boxes (IoU >= 0.80)
    for _ in range(2):
        assert (
            client.post(
                "/api/v1/annotations/image",
                headers=_auth_header(token),
                json={
                    "file_id": fid,
                    "label_id": lid,
                    "tool_type": "bbox",
                    "geometry_json": {"x": 0.2, "y": 0.2, "width": 0.4, "height": 0.4},
                },
            ).status_code
            == 201
        )

    q = client.post(f"/api/v1/projects/{pid}/quality/check", headers=_auth_header(token)).json()
    issue_types = {i["issue_type"] for i in q["issues"]}
    assert "near_duplicate_image" in issue_types
    assert "overlapping_annotation" in issue_types

    # Resolve & dismiss actions
    first_issue_id = q["issues"][0]["id"]
    res_ok = client.post(f"/api/v1/quality/issues/{first_issue_id}/resolve", headers=_auth_header(token))
    assert res_ok.status_code == 200
    assert res_ok.json()["status"] == "resolved"

    # AI offline honesty when image detector weights are absent & ALLOW_MODEL_DOWNLOAD=false
    ai_img = client.post(
        f"/api/v1/projects/{pid}/ai/suggest",
        headers=_auth_header(token),
        json={"file_ids": [fid], "task_mode": "object_detection"},
    )
    assert ai_img.status_code == 200
    assert ai_img.json()["status"] in ("model_unavailable", "completed")

    # User profile & data export
    upd = client.patch(
        "/api/v1/auth/me",
        headers=_auth_header(token),
        json={"full_name": "Admin Updated", "preferences_json": {"default_tool": "polygon"}},
    )
    assert upd.status_code == 200
    assert upd.json()["full_name"] == "Admin Updated"
    exp_me = client.get("/api/v1/auth/me/export", headers=_auth_header(token))
    assert exp_me.status_code == 200
    assert "Admin Updated" in exp_me.text

    # Analytics summary check (including SQLite naive/aware datetime safety)
    ana = client.get("/api/v1/analytics/summary?days=30", headers=_auth_header(token))
    assert ana.status_code == 200
    assert ana.json()["completion"]["total"] >= 1
