from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class DatasetFileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    dataset_id: int
    project_id: int
    filename: str
    file_ext: str
    mime_type: str
    modality: str
    file_size_bytes: int
    sha256_hash: str
    perceptual_hash: Optional[str]
    width: Optional[int]
    height: Optional[int]
    text_content: Optional[str]
    split: str
    annotation_status: str
    metadata_json: dict[str, Any]
    created_at: datetime
    updated_at: datetime
    annotation_count: int = 0


class DatasetFileUpdate(BaseModel):
    split: Optional[Literal["train", "val", "test", "unassigned"]] = None
    annotation_status: Optional[Literal["unannotated", "in_progress", "annotated", "reviewed", "rejected"]] = None


class DatasetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    name: str
    description: Optional[str]
    modality: str
    source_type: str
    column_mapping_json: dict[str, Any]
    created_at: datetime
    file_count: int = 0


class ImportErrorItem(BaseModel):
    filename: str
    reason: str


class ImportResultOut(BaseModel):
    dataset_id: int
    imported_count: int
    duplicate_count: int
    rejected_count: int
    imported_files: list[DatasetFileOut] = Field(default_factory=list)
    errors: list[ImportErrorItem] = Field(default_factory=list)
