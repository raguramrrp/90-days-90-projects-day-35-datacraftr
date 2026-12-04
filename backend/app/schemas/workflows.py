from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class AIRunRequest(BaseModel):
    file_ids: list[int] = Field(default_factory=list)
    task_mode: Literal["auto", "object_detection", "ner", "sentiment", "classification"] = "auto"
    confidence_threshold: Optional[float] = Field(default=None, ge=0.05, le=0.99)


class AISuggestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    file_id: int
    filename: Optional[str] = None
    project_id: int
    modality: str
    model_name: str
    suggested_label_name: str
    tool_or_type: str
    payload_json: dict[str, Any]
    confidence: Optional[float]
    status: str
    error_message: Optional[str]
    created_at: datetime


class AIRunResponse(BaseModel):
    status: Literal["completed", "partial", "model_unavailable"]
    model_name: str
    message: str
    suggestions_created: int
    suggestions: list[AISuggestionOut] = Field(default_factory=list)


class ReviewDecisionIn(BaseModel):
    decision: Literal["approved", "rejected", "needs_correction"]
    comment: Optional[str] = Field(default=None, max_length=1000)


class BulkReviewIn(BaseModel):
    file_ids: list[int] = Field(default_factory=list)
    decision: Literal["approved", "rejected", "needs_correction"]
    comment: Optional[str] = Field(default=None, max_length=1000)


class ReviewRecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    file_id: int
    image_annotation_id: Optional[int]
    text_annotation_id: Optional[int]
    reviewer_id: Optional[int]
    reviewer_name: Optional[str] = None
    decision: str
    previous_status: Optional[str]
    comment: Optional[str]
    created_at: datetime


class QualityIssueOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    file_id: Optional[int]
    filename: Optional[str] = None
    issue_type: str
    severity: str
    title: str
    explanation: str
    suggested_correction: str
    details_json: dict[str, Any]
    status: str
    created_at: datetime
    updated_at: datetime


class QualitySummaryOut(BaseModel):
    project_id: int
    quality_score: Optional[float]
    formula_explanation: str
    checks: dict[str, bool]
    open_high: int
    open_medium: int
    open_low: int
    total_open: int
    issues: list[QualityIssueOut] = Field(default_factory=list)


class TaskCreate(BaseModel):
    project_id: int
    title: str = Field(min_length=2, max_length=200)
    description: Optional[str] = Field(default=None, max_length=2000)
    assignee_id: Optional[int] = None
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    due_date: Optional[datetime] = None
    file_ids: list[int] = Field(default_factory=list)


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=200)
    description: Optional[str] = Field(default=None, max_length=2000)
    assignee_id: Optional[int] = None
    priority: Optional[Literal["low", "medium", "high", "urgent"]] = None
    status: Optional[Literal["todo", "in_progress", "in_review", "completed"]] = None
    due_date: Optional[datetime] = None


class TaskCommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=1000)


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    project_name: Optional[str] = None
    title: str
    description: Optional[str]
    assignee_id: Optional[int]
    assignee_name: Optional[str] = None
    priority: str
    status: str
    due_date: Optional[datetime]
    file_ids_json: list[int]
    completed_count: int
    total_count: int
    comments_json: list[dict[str, Any]]
    created_at: datetime
    updated_at: datetime


class VersionCreate(BaseModel):
    version_number: Optional[str] = Field(default=None, max_length=40)
    change_summary: str = Field(min_length=2, max_length=1000)


class VersionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    version_number: str
    change_summary: str
    stats_json: dict[str, Any]
    created_by_id: Optional[int]
    created_by_name: Optional[str] = None
    created_at: datetime


class ExportCreate(BaseModel):
    format: Literal["coco_json", "yolo", "pascal_voc", "json", "jsonl", "csv"]
    selected_classes: list[str] = Field(default_factory=list)
    selected_splits: list[str] = Field(default_factory=list)
    reviewed_only: bool = False
    include_files: bool = True
    version_id: Optional[int] = None


class ExportJobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    format: str
    filters_json: dict[str, Any]
    file_size_bytes: int
    item_count: int
    validation_passed: bool
    validation_notes: Optional[str]
    status: str
    created_at: datetime
