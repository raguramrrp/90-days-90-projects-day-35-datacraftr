from __future__ import annotations

import argparse
import io
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image, ImageDraw
from sqlalchemy import select

from app.core.config import REPO_ROOT
from app.core.security import hash_password
from app.core.storage import get_storage
from app.database.models import (
    AnnotationTask,
    ImageAnnotation,
    Label,
    Project,
    ProjectMember,
    ReviewRecord,
    TextAnnotation,
    User,
)
from app.database.session import Base, SessionLocal, engine
from app.services.activity import log_activity
from app.services.importer import import_uploaded_files
from app.services.quality_engine import run_quality_checks
from app.services.version_engine import create_version_snapshot


def _generate_synthetic_scene(width: int, height: int, scene_type: str) -> bytes:
    """Create crisp synthetic PNG scenes locally for optional demo dataset seeding."""
    img = Image.new("RGB", (width, height), (14, 22, 46))
    draw = ImageDraw.Draw(img)

    # Sky & horizon gradient bands
    for y in range(0, height // 2):
        shade = int(18 + (y / max(height // 2, 1)) * 28)
        draw.line([(0, y), (width, y)], fill=(shade, shade + 12, shade + 44))
    draw.rectangle([0, height // 2, width, height], fill=(32, 38, 54))
    # Road lane dashes
    for x in range(20, width, 90):
        draw.rectangle([x, int(height * 0.72), x + 48, int(height * 0.74)], fill=(215, 225, 245))

    if scene_type == "urban_car":
        # Car silhouette
        draw.rounded_rectangle([140, 210, 410, 320], radius=18, fill=(40, 145, 245), outline=(180, 230, 255), width=3)
        draw.polygon([(190, 210), (235, 160), (350, 160), (385, 210)], fill=(70, 180, 255))
        draw.ellipse([175, 298, 225, 348], fill=(15, 20, 32), outline=(160, 180, 210), width=4)
        draw.ellipse([325, 298, 375, 348], fill=(15, 20, 32), outline=(160, 180, 210), width=4)
        # Pedestrian
        draw.ellipse([490, 175, 522, 207], fill=(245, 178, 95))
        draw.rounded_rectangle([485, 210, 528, 295], radius=10, fill=(235, 130, 60))
    elif scene_type == "traffic_bike":
        # Traffic light + cyclist
        draw.rectangle([80, 75, 118, 175], fill=(28, 34, 52), outline=(120, 140, 185), width=2)
        draw.ellipse([90, 88, 108, 106], fill=(235, 75, 95))
        draw.ellipse([90, 116, 108, 134], fill=(40, 214, 154))
        # Bicycle + rider
        draw.ellipse([260, 260, 320, 320], outline=(40, 199, 232), width=5)
        draw.ellipse([380, 260, 440, 320], outline=(40, 199, 232), width=5)
        draw.line([(290, 290), (345, 235), (410, 290), (345, 290), (290, 290)], fill=(121, 85, 245), width=5)
        draw.ellipse([330, 165, 360, 195], fill=(245, 185, 120))
        draw.rounded_rectangle([326, 198, 366, 255], radius=10, fill=(121, 85, 245))
    else:
        # Wildlife / outdoor object scene
        draw.rectangle([0, height // 2, width, height], fill=(28, 62, 52))
        draw.ellipse([190, 165, 420, 320], fill=(138, 148, 168), outline=(210, 220, 235), width=2)
        draw.ellipse([385, 185, 455, 255], fill=(148, 158, 178))
        draw.rectangle([220, 295, 252, 355], fill=(118, 128, 148))
        draw.rectangle([340, 295, 372, 355], fill=(118, 128, 148))

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def generate_sample_files_on_disk() -> Path:
    sample_dir = REPO_ROOT / "data" / "sample"
    (sample_dir / "images").mkdir(parents=True, exist_ok=True)
    (sample_dir / "text").mkdir(parents=True, exist_ok=True)

    img_specs = [
        ("urban_street_01.png", "urban_car"),
        ("traffic_junction_02.png", "traffic_bike"),
        ("wildlife_savanna_03.png", "wildlife"),
    ]
    for fname, stype in img_specs:
        (sample_dir / "images" / fname).write_bytes(_generate_synthetic_scene(640, 400, stype))

    csv_content = (
        "text,label,split\n"
        "\"Autonomous vehicle detected a cyclist near Marina Beach intersection in Chennai.\",Traffic,train\n"
        "\"Battery pack efficiency improved by 14 percent during highway evaluation.\",Hardware,train\n"
        "\"Pedestrian crossing signal malfunction reported on OMR corridor.\",Traffic,val\n"
        "\"Sensor calibration passed all thermal stress tests in Bengaluru lab.\",Hardware,test\n"
    )
    (sample_dir / "text" / "sample_ner_corpus.csv").write_text(csv_content, encoding="utf-8")
    return sample_dir


def seed_demo() -> None:
    Base.metadata.create_all(bind=engine)
    sample_dir = generate_sample_files_on_disk()
    storage = get_storage()

    with SessionLocal() as db:
        admin = db.scalar(select(User).where(User.email == "demo.admin@datacraftr.org"))
        if admin is None:
            admin = User(
                email="demo.admin@datacraftr.org",
                full_name="Aarav Nair (Demo Admin)",
                hashed_password=hash_password("DemoAdmin!2026"),
                global_role="Administrator",
            )
            db.add(admin)
            db.flush()

        reviewer = db.scalar(select(User).where(User.email == "demo.reviewer@datacraftr.org"))
        if reviewer is None:
            reviewer = User(
                email="demo.reviewer@datacraftr.org",
                full_name="Priya Sharma (Reviewer)",
                hashed_password=hash_password("DemoReview!2026"),
                global_role="Reviewer",
            )
            db.add(reviewer)
            db.flush()

        existing_proj = db.scalar(select(Project).where(Project.name == "Urban Objects"))
        if existing_proj is not None:
            print("Demo data already present. Skipping duplicate seed.")
            return

        # 1. Urban Objects (Object Detection)
        p1 = Project(
            name="Urban Objects",
            description="Multi-class urban street scene object detection dataset.",
            project_type="Object Detection",
            status="active",
            created_by_id=admin.id,
        )
        p2 = Project(
            name="Wildlife Detection",
            description="Conservation camera-trap wildlife localization dataset.",
            project_type="Computer Vision",
            status="active",
            created_by_id=admin.id,
        )
        p3 = Project(
            name="Mobility NLP Corpus",
            description="Named Entity Recognition and topic classification on mobility reports.",
            project_type="Named Entity Recognition",
            status="active",
            created_by_id=admin.id,
        )
        db.add_all([p1, p2, p3])
        db.flush()

        for proj in (p1, p2, p3):
            db.add(ProjectMember(project_id=proj.id, user_id=admin.id, role="Administrator"))
            db.add(ProjectMember(project_id=proj.id, user_id=reviewer.id, role="Reviewer"))

        l_car = Label(project_id=p1.id, name="Car", color="#28C7E8", shortcut_key="1")
        l_person = Label(project_id=p1.id, name="Person", color="#F59E0B", shortcut_key="2")
        l_bike = Label(project_id=p1.id, name="Bicycle", color="#7955F5", shortcut_key="3")
        l_animal = Label(project_id=p2.id, name="Animal", color="#20D6B0", shortcut_key="1")
        l_loc = Label(project_id=p3.id, name="Location", color="#318BFF", shortcut_key="1")
        l_org = Label(project_id=p3.id, name="Metric", color="#28D69A", shortcut_key="2")
        db.add_all([l_car, l_person, l_bike, l_animal, l_loc, l_org])
        db.flush()

        img1 = (sample_dir / "images" / "urban_street_01.png").read_bytes()
        img2 = (sample_dir / "images" / "traffic_junction_02.png").read_bytes()
        img3 = (sample_dir / "images" / "wildlife_savanna_03.png").read_bytes()

        res1 = import_uploaded_files(
            db, storage, project_id=p1.id, dataset_name="Street Cam Batch 01",
            files=[("urban_street_01.png", img1), ("traffic_junction_02.png", img2)],
            user_id=admin.id,
        )
        res2 = import_uploaded_files(
            db, storage, project_id=p2.id, dataset_name="Savanna Trap Batch 01",
            files=[("wildlife_savanna_03.png", img3)],
            user_id=admin.id,
        )
        csv_bytes = (sample_dir / "text" / "sample_ner_corpus.csv").read_bytes()
        res3 = import_uploaded_files(
            db, storage, project_id=p3.id, dataset_name="Mobility Reports CSV",
            files=[("sample_ner_corpus.csv", csv_bytes)],
            column_mapping={"text_column": "text", "label_column": "label", "split_column": "split"},
            user_id=admin.id,
        )

        f1, f2 = res1["imported_files"]
        f3 = res2["imported_files"][0]

        a1 = ImageAnnotation(
            file_id=f1.id, project_id=p1.id, label_id=l_car.id, tool_type="bbox",
            geometry_json={"x": 0.218, "y": 0.400, "width": 0.422, "height": 0.460},
            color=l_car.color, review_status="approved", created_by_id=admin.id,
        )
        a2 = ImageAnnotation(
            file_id=f1.id, project_id=p1.id, label_id=l_person.id, tool_type="bbox",
            geometry_json={"x": 0.755, "y": 0.435, "width": 0.075, "height": 0.305},
            color=l_person.color, review_status="pending", created_by_id=admin.id,
        )
        a3 = ImageAnnotation(
            file_id=f2.id, project_id=p1.id, label_id=l_bike.id, tool_type="bbox",
            geometry_json={"x": 0.405, "y": 0.410, "width": 0.285, "height": 0.390},
            color=l_bike.color, review_status="pending", created_by_id=admin.id,
        )
        a4 = ImageAnnotation(
            file_id=f3.id, project_id=p2.id, label_id=l_animal.id, tool_type="bbox",
            geometry_json={"x": 0.295, "y": 0.410, "width": 0.415, "height": 0.475},
            color=l_animal.color, review_status="approved", created_by_id=admin.id,
        )
        db.add_all([a1, a2, a3, a4])
        f1.annotation_status = "annotated"
        f2.annotation_status = "annotated"
        f3.annotation_status = "reviewed"

        # Add NER span on first text doc
        tf0 = res3["imported_files"][0]
        if tf0.text_content and "Chennai" in tf0.text_content:
            idx = tf0.text_content.index("Chennai")
            db.add(TextAnnotation(
                file_id=tf0.id, project_id=p3.id, label_id=l_loc.id,
                annotation_type="ner", start_offset=idx, end_offset=idx + len("Chennai"),
                selected_text="Chennai", review_status="approved", created_by_id=admin.id,
            ))
            tf0.annotation_status = "reviewed"

        db.add(ReviewRecord(
            project_id=p2.id, file_id=f3.id, reviewer_id=reviewer.id,
            decision="approved", previous_status="annotated", comment="Clean bounding box alignment.",
        ))

        db.add(AnnotationTask(
            project_id=p1.id,
            title="Review street intersection annotations",
            description="Verify Vehicle and Pedestrian boxes on batch 01.",
            assignee_id=reviewer.id,
            created_by_id=admin.id,
            priority="high",
            status="in_review",
            due_date=datetime.now(timezone.utc) + timedelta(hours=2),
            file_ids_json=[f1.id, f2.id],
            total_count=2,
            completed_count=1,
        ))

        for proj in (p1, p2, p3):
            run_quality_checks(db, proj.id)
            create_version_snapshot(
                db, project_id=proj.id, version_number="v1.0",
                change_summary="Initial demo snapshot", user_id=admin.id,
            )

        log_activity(db, project_id=p1.id, user_id=admin.id, action="demo.seed", entity_type="project", summary="Seeded optional demo datasets")
        db.commit()
        print("Optional demo dataset seeded! Login: demo.admin@datacraftr.org / DemoAdmin!2026")


def main() -> None:
    parser = argparse.ArgumentParser(description="DATACRAFTR CLI")
    parser.add_argument("command", choices=["init-db", "seed-demo"], help="Management command")
    args = parser.parse_args()
    if args.command == "init-db":
        Base.metadata.create_all(bind=engine)
        print("Database schema initialized cleanly (empty state).")
    elif args.command == "seed-demo":
        seed_demo()


if __name__ == "__main__":
    main()
