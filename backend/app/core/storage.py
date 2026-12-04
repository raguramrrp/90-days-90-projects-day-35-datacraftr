from __future__ import annotations

import shutil
from abc import ABC, abstractmethod
from pathlib import Path
from typing import BinaryIO

from app.core.config import get_settings


class StorageBackend(ABC):
    """Abstract storage interface enabling future object storage (S3/GCS/MinIO)."""

    @abstractmethod
    def save_bytes(self, relative_key: str, data: bytes) -> str:
        """Persist raw bytes under relative_key and return canonical storage key."""

    @abstractmethod
    def save_stream(self, relative_key: str, stream: BinaryIO) -> str:
        """Persist a file-like stream under relative_key."""

    @abstractmethod
    def read_bytes(self, relative_key: str) -> bytes:
        """Read full bytes for relative_key."""

    @abstractmethod
    def resolve_local_path(self, relative_key: str) -> Path:
        """Return a readable local path (local backend) or cached temp path."""

    @abstractmethod
    def exists(self, relative_key: str) -> bool:
        """Return True if key exists."""

    @abstractmethod
    def delete(self, relative_key: str) -> None:
        """Delete object if present."""

    @abstractmethod
    def total_usage_bytes(self) -> int:
        """Compute total stored bytes."""


class LocalStorageBackend(StorageBackend):
    """Safe filesystem storage constrained inside configured root directory."""

    def __init__(self, root: Path | None = None) -> None:
        self.root = (root or get_settings().resolved_storage_root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _safe_path(self, relative_key: str) -> Path:
        clean = relative_key.lstrip("/\\").replace("\\", "/")
        target = (self.root / clean).resolve()
        if target != self.root and self.root not in target.parents:
            raise ValueError("Invalid storage key outside storage root.")
        return target

    def save_bytes(self, relative_key: str, data: bytes) -> str:
        target = self._safe_path(relative_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return relative_key.lstrip("/\\").replace("\\", "/")

    def save_stream(self, relative_key: str, stream: BinaryIO) -> str:
        target = self._safe_path(relative_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("wb") as f:
            shutil.copyfileobj(stream, f)
        return relative_key.lstrip("/\\").replace("\\", "/")

    def read_bytes(self, relative_key: str) -> bytes:
        target = self._safe_path(relative_key)
        if not target.exists():
            raise FileNotFoundError(f"Stored artifact not found: {relative_key}")
        return target.read_bytes()

    def resolve_local_path(self, relative_key: str) -> Path:
        target = self._safe_path(relative_key)
        if not target.exists():
            raise FileNotFoundError(f"Stored artifact not found: {relative_key}")
        return target

    def exists(self, relative_key: str) -> bool:
        try:
            return self._safe_path(relative_key).exists()
        except ValueError:
            return False

    def delete(self, relative_key: str) -> None:
        target = self._safe_path(relative_key)
        if target.exists() and target.is_file():
            target.unlink()

    def total_usage_bytes(self) -> int:
        total = 0
        if not self.root.exists():
            return 0
        for item in self.root.rglob("*"):
            if item.is_file():
                total += item.stat().st_size
        return total


def get_storage() -> StorageBackend:
    settings = get_settings()
    if settings.STORAGE_BACKEND == "local":
        return LocalStorageBackend(settings.resolved_storage_root)
    raise ValueError(f"Unsupported STORAGE_BACKEND: {settings.STORAGE_BACKEND}")
