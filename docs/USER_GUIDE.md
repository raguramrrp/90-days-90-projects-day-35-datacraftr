# User Guide — DATACRAFTR

1. **Create Account / Sign In:** The first user registered on a new installation becomes an `Administrator`. Subsequent users can register as `Project Manager`, `Annotator`, or `Reviewer`.
2. **Create a Project:** Click **Create New Project** on the Dashboard or **New Project** in **Projects**, choose a modality (e.g., `Object Detection`, `Named Entity Recognition`), and define initial classes.
3. **Import Dataset:** Open **Import Dataset**, select your project, and drag-and-drop images (`JPG`, `PNG`, `WEBP`, `TIFF`), text files (`TXT`, `CSV`, `JSON`, `JSONL`), or `.zip` archives. For CSV/JSON/JSONL, verify the column mapping preview before importing.
4. **Image Annotation:** Open **Image Annotation**, choose a tool (`B` Bounding Box, `P` Polygon, `M` Mask, `K` Point, `V` Select/Move/Resize), select a class (`1`–`9`), draw on the canvas, add attributes if needed, and save (`Ctrl+S`).
5. **Text Annotation:** Open **Text Annotation**, choose `NER` or `Span` mode, highlight text directly with your mouse, and click a class pill to record exact character offsets. Switch to `Sentiment` or `Classification` for document-level tags.
6. **AI Suggestions:** Open **AI Suggestions**, select a mode, and run local inference. Review each suggestion and **Accept** (enters human pending review) or **Reject**.
7. **Review Queue & Quality:** Reviewers open **Review Queue** to approve, reject, or request corrections. Use **Dataset Quality** to inspect duplicates, invalid boxes/spans, and class imbalance.
8. **Versions & Exports:** Capture snapshots in **Dataset Versions**, compare diffs, and export validated COCO JSON, YOLO, Pascal VOC, JSON, JSONL, or CSV packages in **Export Centre**.
