from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class AttributeIn(BaseModel):
    key: str = Field(min_length=1, max_length=80)
    value: str = Field(min_length=1, max_length=255)


class AttributeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    key: str
    value: str


class ImageAnnotationCreate(BaseModel):
    file_id: int
    label_id: Optional[int] = None
    tool_type: Literal["bbox", "polygon", "point", "classification", "mask"] = "bbox"
    geometry_json: dict[str, Any]
    color: str = "#28C7E8"
    attributes: list[AttributeIn] = Field(default_factory=list)


class ImageAnnotationUpdate(BaseModel):
    label_id: Optional[int] = None
    geometry_json: Optional[dict[str, Any]] = None
    color: Optional[str] = None
    attributes: Optional[list[AttributeIn]] = None


class ImageAnnotationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    file_id: int
    project_id: int
    label_id: Optional[int]
    label_name: Optional[str] = None
    tool_type: str
    geometry_json: dict[str, Any]
    color: str
    review_status: str
    is_ai_generated: bool
    confidence: Optional[float]
    created_by_id: Optional[int]
    created_at: datetime
    updated_at: datetime
    attributes: list[AttributeOut] = Field(default_factory=list)


class TextAnnotationCreate(BaseModel):
    file_id: int
    label_id: Optional[int] = None
    annotation_type: Literal["ner", "sentiment", "classification", "span"] = "ner"
    start_offset: Optional[int] = Field(default=None, ge=0)
    end_offset: Optional[int] = Field(default=None, ge=0)
    selected_text: Optional[str] = None
    sentiment_value: Optional[str] = Field(default=None, max_length=40)
    attributes: list[AttributeIn] = Field(default_factory=list)


class TextAnnotationUpdate(BaseModel):
    label_id: Optional[int] = None
    start_offset: Optional[int] = Field(default=None, ge=0)
    end_offset: Optional[int] = Field(default=None, ge=0)
    selected_text: Optional[str] = None
    sentiment_value: Optional[str] = Field(default=None, max_length=40)
    attributes: Optional[list[AttributeIn]] = None


class TextAnnotationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    file_id: int
    project_id: int
    label_id: Optional[int]
    label_name: Optional[str] = None
    label_color: Optional[str] = None
    annotation_type: str
    start_offset: Optional[int]
    end_offset: Optional[int]
    selected_text: Optional[str]
    sentiment_value: Optional[str]
    review_status: str
    is_ai_generated: bool
    confidence: Optional[float]
    created_by_id: Optional[int]
    created_at: datetime
    updated_at: datetime
    attributes: list[AttributeOut] = Field(default_factory=list)
