from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from app.api import (
    ai,
    analytics,
    annotations,
    auth,
    datasets,
    exports,
    projects,
    quality,
    reviews,
    tasks,
    versions,
)
from app.api import (
    settings as settings_router,
)
from app.core.config import get_settings
from app.core.security import hash_password
from app.database.models import User
from app.database.session import Base, SessionLocal, engine

logger = logging.getLogger("datacraftr")


def _bootstrap_admin_if_configured() -> None:
    cfg = get_settings()
    if not cfg.BOOTSTRAP_ADMIN_EMAIL or not cfg.BOOTSTRAP_ADMIN_PASSWORD:
        return
    with SessionLocal() as db:
        existing = db.scalar(select(User).where(User.email == cfg.BOOTSTRAP_ADMIN_EMAIL.lower()))
        if existing is None:
            db.add(
                User(
                    email=cfg.BOOTSTRAP_ADMIN_EMAIL.lower(),
                    full_name=cfg.BOOTSTRAP_ADMIN_NAME,
                    hashed_password=hash_password(cfg.BOOTSTRAP_ADMIN_PASSWORD),
                    global_role="Administrator",
                )
            )
            db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _bootstrap_admin_if_configured()
    yield


def create_app() -> FastAPI:
    cfg = get_settings()
    app = FastAPI(
        title="DATACRAFTR API",
        description="AI-Assisted Dataset Annotation & Quality Management Platform",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    prefix = "/api/v1"
    app.include_router(auth.router, prefix=prefix)
    app.include_router(projects.router, prefix=prefix)
    app.include_router(datasets.router, prefix=prefix)
    app.include_router(annotations.router, prefix=prefix)
    app.include_router(ai.router, prefix=prefix)
    app.include_router(reviews.router, prefix=prefix)
    app.include_router(quality.router, prefix=prefix)
    app.include_router(analytics.router, prefix=prefix)
    app.include_router(tasks.router, prefix=prefix)
    app.include_router(versions.router, prefix=prefix)
    app.include_router(exports.router, prefix=prefix)
    app.include_router(settings_router.router, prefix=prefix)

    @app.get("/health")
    def health():
        return {"status": "ok", "app": cfg.APP_NAME}

    return app


app = create_app()
