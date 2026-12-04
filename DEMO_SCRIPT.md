# DATACRAFTR — 90-Second Demo Script

1. **[0:00–0:15] Sign In & Dashboard Overview**
   - Open `http://127.0.0.1:5173`.
   - Show the dark navy glass DATACRAFTR dashboard: left curved navigation sidebar, hero banner, quick actions, 4 KPI cards with sparklines, Project Overview chart, Class Distribution donut, Dataset Quality ring, Recent Projects, and Annotation Tasks.

2. **[0:15–0:30] Project Setup & Dataset Import**
   - Navigate to **Projects** -> show project types, label chips, and progress bars.
   - Open **Import Dataset** -> demonstrate drag-and-drop upload, CSV column mapping preview, and duplicate SHA-256 detection.

3. **[0:30–0:55] Image & Text Annotation Workspaces**
   - Open **Image Annotation** -> draw a bounding box (`B`), resize with corner handles (`V`), add attributes, zoom/pan, and save (`Ctrl+S`).
   - Open **Text Annotation** -> highlight an entity span to store exact character offsets, then inspect the highlighted view.

4. **[0:55–1:15] AI Suggestions, Review Queue & Dataset Quality**
   - Open **AI Suggestions** -> run local TF-IDF / TorchVision pre-annotation and accept a suggestion into pending human review.
   - Open **Review Queue** -> approve a sample with a reviewer comment.
   - Open **Dataset Quality** -> run quality inspection and view the transparent quality score breakdown.

5. **[1:15–1:30] Versioning & Validated Export**
   - Open **Dataset Versions** -> create immutable snapshot `v1.1` and compare diffs.
   - Open **Export Centre** -> generate and download a validated COCO JSON or YOLO ZIP bundle.
