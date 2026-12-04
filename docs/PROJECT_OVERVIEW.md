# Project Overview — DATACRAFTR

## Problem
ML teams struggle with fragmented tooling where dataset ingestion, image/text labeling, quality auditing, human review, and export conversion live in disconnected scripts.

## Goals
1. Provide a unified, dark-glass web platform covering the complete annotation lifecycle.
2. Enforce strict human review separation so AI suggestions are never silently promoted to ground-truth annotations.
3. Calculate all dashboard KPIs, charts, and quality scores transparently from relational database records.

## MVP Boundaries
- Uses local filesystem storage via a `StorageBackend` abstraction ready for S3/MinIO adapters.
- Supports local CPU/GPU PyTorch, Hugging Face, and scikit-learn models without external paid APIs.
- Ships with SQLite configured for instant Windows setup and full PostgreSQL + Alembic support.
