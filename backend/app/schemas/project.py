from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

PROJECT_TYPES = [
    "Computer Vision",
    "Natural Language Processing",
    "Image Classification",
    "Object Detection",
    "Semantic Segmentation",
    "Named Entity Recognition",
    "Sentiment Analysis",
    "Text Classification",
]

ProjectType = Literal[
    "Computer Vision",
    "Natural Language Processing",
    "Image Classification",
    "Object Detection",
    "Semantic Segmentation",
    "Named Entity Recognition",
    "Sentiment Analysis",
    "Text Classification",
]


class LabelCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    color: str = Field(default="#28C7E8", max_length=20)
    shortcut_key: Optional[str] = Field(default=None, max_length=10)
    description: Optional[str] = Field(default=None, max_length=255)


class LabelUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    color: Optional[str] = Field(default=None, max_length=20)
    shortcut_key: Optional[str] = Field(default=None, max_length=10)
    description: Optional[str] = Field(default=None, max_length=255)


class LabelOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    name: str
    color: str
    shortcut_key: Optional[str]
    description: Optional[str]
    created_at: datetime


class ProjectMemberIn(BaseModel):
    user_email: str
    role: Literal["Administrator", "Project Manager", "Annotator", "Reviewer"] = "Annotator"


class ProjectMemberOut(BaseModel):
    id: int
    project_id: int
    user_id: int
    user_name: str
    user_email: str
    role: str
    created_at: datetime


class ProjectCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    description: Optional[str] = Field(default=None, max_length=2000)
    project_type: ProjectType = "Object Detection"
    settings_json: dict[str, Any] = Field(default_factory=dict)
    initial_labels: list[LabelCreate] = Field(default_factory=list)


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    description: Optional[str] = Field(default=None, max_length=2000)
    project_type: Optional[ProjectType] = None
    status: Optional[Literal["active", "archived"]] = None
    settings_json: Optional[dict[str, Any]] = None


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: Optional[str]
    project_type: str
    status: str
    settings_json: dict[str, Any]
    created_by_id: Optional[int]
    created_at: datetime
    updated_at: datetime
    total_files: int = 0
    annotated_files: int = 0
    reviewed_files: int = 0
    quality_score: Optional[float] = None
    preview_file_id: Optional[int] = None
    labels: list[LabelOut] = Field(default_factory=list)
