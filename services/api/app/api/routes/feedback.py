from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_current_workspace, require_workspace_editor
from app.models import FeedbackCluster, FeedbackRecord, Product, Workspace
from app.schemas import (
    FeedbackBatchCreate,
    FeedbackClusterRead,
    FeedbackCreate,
    FeedbackIngestResult,
    FeedbackPage,
    FeedbackRead,
)
from app.services.feedback_processing import aggregate_feedback_clusters, process_feedback_text

router = APIRouter(prefix="/feedback", tags=["feedback"])


def ensure_product(product_id: str, workspace: Workspace, db: Session) -> Product:
    product = db.scalar(select(Product).where(Product.id == product_id, Product.workspace_id == workspace.id))
    if product is None:
        raise HTTPException(status_code=404, detail="Product is unavailable in this workspace")
    return product


def process_record(product_id: str, workspace_id: str, payload: FeedbackCreate) -> FeedbackRecord:
    processed = process_feedback_text(payload.text)
    return FeedbackRecord(
        workspace_id=workspace_id,
        product_id=product_id,
        feedback_id=payload.feedback_id,
        source=payload.source,
        text=payload.text,
        submitted_at=payload.submitted_at,
        is_synthetic=payload.is_synthetic,
        sentiment=processed["sentiment"],
        sentiment_confidence=processed["sentiment_confidence"],
        primary_topic=processed["primary_topic"],
        topics=processed["topics"],
        issue_category=processed["issue_category"],
        feature_key=processed["feature_key"],
        feature_confidence=processed["feature_confidence"],
        processing_status="processed",
        processing_error=None,
        summary=processed["summary"],
        metadata_=payload.metadata,
    )


@router.post("", response_model=FeedbackIngestResult, status_code=201)
def ingest_feedback(
    product_id: str,
    payload: FeedbackCreate,
    workspace: Workspace = Depends(require_workspace_editor),
    db: Session = Depends(get_db),
) -> FeedbackIngestResult:
    ensure_product(product_id, workspace, db)
    record = process_record(product_id, workspace.id, payload)
    db.add(record)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Feedback ID already exists") from exc
    return FeedbackIngestResult(input_count=1, inserted_count=1, duplicate_count=0)


@router.post("/batch", response_model=FeedbackIngestResult)
def ingest_feedback_batch(
    product_id: str,
    payload: FeedbackBatchCreate,
    workspace: Workspace = Depends(require_workspace_editor),
    db: Session = Depends(get_db),
) -> FeedbackIngestResult:
    ensure_product(product_id, workspace, db)
    inserted = 0
    duplicates = 0
    existing_ids = set(
        db.scalars(
            select(FeedbackRecord.feedback_id).where(
                FeedbackRecord.workspace_id == workspace.id,
                FeedbackRecord.product_id == product_id,
                FeedbackRecord.feedback_id.in_([item.feedback_id for item in payload.feedback]),
            )
        ).all()
    )
    seen_ids = set(existing_ids)
    for item in payload.feedback:
        if item.feedback_id in seen_ids:
            duplicates += 1
            continue
        seen_ids.add(item.feedback_id)
        record = process_record(product_id, workspace.id, item)
        db.add(record)
        inserted += 1
    db.commit()
    return FeedbackIngestResult(input_count=len(payload.feedback), inserted_count=inserted, duplicate_count=duplicates)


@router.get("", response_model=FeedbackPage)
def list_feedback(
    product_id: str,
    source: Optional[str] = None,
    sentiment: Optional[str] = Query(default=None, pattern=r"^(positive|neutral|negative)$"),
    topic: Optional[str] = None,
    feature_key: Optional[str] = None,
    start_at: Optional[datetime] = None,
    end_at: Optional[datetime] = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    workspace: Workspace = Depends(get_current_workspace),
    db: Session = Depends(get_db),
) -> FeedbackPage:
    ensure_product(product_id, workspace, db)
    filters = [FeedbackRecord.workspace_id == workspace.id, FeedbackRecord.product_id == product_id]
    if source:
        filters.append(FeedbackRecord.source == source)
    if sentiment:
        filters.append(FeedbackRecord.sentiment == sentiment)
    if topic:
        filters.append(FeedbackRecord.primary_topic == topic)
    if feature_key:
        filters.append(FeedbackRecord.feature_key == feature_key)
    if start_at:
        filters.append(FeedbackRecord.submitted_at >= start_at)
    if end_at:
        filters.append(FeedbackRecord.submitted_at <= end_at)
    total = db.scalar(select(func.count()).select_from(FeedbackRecord).where(*filters)) or 0
    items = list(db.scalars(select(FeedbackRecord).where(*filters).order_by(FeedbackRecord.submitted_at.desc()).limit(limit).offset(offset)).all())
    return FeedbackPage(
        items=[
            FeedbackRead.model_validate({**item.__dict__, "metadata": item.metadata_})
            for item in items
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{feedback_record_id}", response_model=FeedbackRead)
def get_feedback(
    feedback_record_id: str,
    workspace: Workspace = Depends(get_current_workspace),
    db: Session = Depends(get_db),
) -> FeedbackRead:
    record = db.get(FeedbackRecord, feedback_record_id)
    if record is None or record.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Feedback record is unavailable")
    return FeedbackRead.model_validate({**record.__dict__, "metadata": record.metadata_})


@router.get("/clusters/list", response_model=list[FeedbackClusterRead])
def get_clusters(
    product_id: str,
    workspace: Workspace = Depends(get_current_workspace),
    db: Session = Depends(get_db),
) -> list[FeedbackClusterRead]:
    ensure_product(product_id, workspace, db)
    records = db.scalars(
        select(FeedbackRecord).where(
            FeedbackRecord.workspace_id == workspace.id,
            FeedbackRecord.product_id == product_id,
        )
    ).all()
    payload = [
        {
            "feedback_id": record.feedback_id,
            "text": record.text,
            "sentiment": record.sentiment,
            "primary_topic": record.primary_topic,
            "submitted_at": record.submitted_at,
        }
        for record in records
    ]
    clusters = aggregate_feedback_clusters(payload)
    return [
        FeedbackClusterRead(
            id=f"cluster-{index}",
            workspace_id=workspace.id,
            product_id=product_id,
            title=item["title"],
            description=item["description"],
            primary_topic=item["primary_topic"],
            dominant_sentiment=item["dominant_sentiment"],
            feedback_count=item["feedback_count"],
            representative_feedback=item["representative_feedback"],
            first_seen_at=item["first_seen_at"],
            latest_at=item["latest_at"],
        )
        for index, item in enumerate(clusters)
    ]
