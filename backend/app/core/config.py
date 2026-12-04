from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve repository root reliably whether executed from repo root or backend/
BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
ENV_FILE = REPO_ROOT / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE) if ENV_FILE.exists() else None,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "DATACRAFTR"
    APP_ENV: str = "development"
    DEBUG: bool = False
    SECRET_KEY: str = "dev-secret-key-change-before-production-use-32chars"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 120
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    DATABASE_URL: str = f"sqlite:///{(REPO_ROOT / 'data' / 'processed' / 'datacraftr.db').as_posix()}"

    STORAGE_BACKEND: str = "local"
    STORAGE_LOCAL_ROOT: str = str(REPO_ROOT / "data" / "storage")

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    ALLOW_MODEL_DOWNLOAD: bool = False
    IMAGE_AI_MODEL: str = "fasterrcnn_mobilenet_v3_large_320_fpn"
    TEXT_AI_NER_MODEL: str = "dslim/bert-base-NER"
    TEXT_AI_SENTIMENT_MODEL: str = "distilbert-base-uncased-finetuned-sst-2-english"
    AI_CONFIDENCE_THRESHOLD: float = 0.45

    UPLOAD_MAX_SIZE_MB: int = 100
    RATE_LIMIT_PER_MINUTE: int = 180

    BOOTSTRAP_ADMIN_EMAIL: str = ""
    BOOTSTRAP_ADMIN_PASSWORD: str = ""
    BOOTSTRAP_ADMIN_NAME: str = "Platform Admin"

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def resolved_database_url(self) -> str:
        url = self.DATABASE_URL
        if url.startswith("sqlite:///") and not url.startswith("sqlite:////"):
            rel = url[len("sqlite:///") :]
            p = Path(rel)
            if not p.is_absolute():
                # Interpret relative sqlite paths relative to backend/ when running from backend/
                resolved = (BACKEND_DIR / p).resolve()
                resolved.parent.mkdir(parents=True, exist_ok=True)
                return f"sqlite:///{resolved.as_posix()}"
            p.parent.mkdir(parents=True, exist_ok=True)
        return url

    @property
    def resolved_storage_root(self) -> Path:
        p = Path(self.STORAGE_LOCAL_ROOT)
        if not p.is_absolute():
            p = (BACKEND_DIR / p).resolve()
        p.mkdir(parents=True, exist_ok=True)
        return p


@lru_cache
def get_settings() -> Settings:
    return Settings()
