from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_current_workspace
from app.models import FeedbackRecord, Product, ProductEvent, ProductFeature, Release, Workspace
from app.schemas import (
    InvestigationRunRequest,
    InvestigationRunResponse,
    InvestigationQuestionInterpretation,
    InvestigationQuestionRequest,
    InvestigationUserInput,
)
from app.services.funnel_analytics import sequential_funnel_counts
from app.services.llm_provider import (
    LLMConfigurationError,
    LLMProvider,
    LLMProviderError,
    LLMProviderTimeoutError,
    get_llm_provider,
)
from app.services.question_interpretation import (
    InvalidQuestionInterpretation,
    interpret_question,
)
from app.services.investigation_orchestration import run_parameterized_investigation

router = APIRouter(prefix="/investigations", tags=["investigations"])


@router.post("/interpret", response_model=InvestigationQuestionInterpretation)
async def interpret_investigation_question(
    payload: InvestigationQuestionRequest,
    workspace: Workspace = Depends(get_current_workspace),
    db: Session = Depends(get_db),
    provider: LLMProvider = Depends(get_llm_provider),
) -> InvestigationQuestionInterpretation:
    product = db.scalar(
        select(Product).where(
            Product.id == payload.product_id,
            Product.workspace_id == workspace.id,
        )
    )
    if product is None:
        raise HTTPException(status_code=404, detail="Product is unavailable in this workspace")

    features = list(
        db.scalars(
            select(ProductFeature)
            .where(
                ProductFeature.workspace_id == workspace.id,
                ProductFeature.product_id == product.id,
            )
            .order_by(ProductFeature.key)
            .limit(50)
        ).all()
    )
    releases = list(
        db.scalars(
            select(Release)
            .where(
                Release.workspace_id == workspace.id,
                Release.product_id == product.id,
            )
            .order_by(Release.released_at.desc())
            .limit(50)
        ).all()
    )
    event_names = list(
        db.scalars(
            select(ProductEvent.event_name)
            .where(
                ProductEvent.workspace_id == workspace.id,
                ProductEvent.product_id == product.id,
            )
            .distinct()
            .order_by(ProductEvent.event_name)
            .limit(200)
        ).all()
    )

    try:
        interpretation = await interpret_question(
            question=payload.question,
            product_name=product.name,
            product_slug=product.slug,
            features=features,
            releases=releases,
            provider=provider,
            allowed_event_names=event_names,
        )
    except LLMConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except LLMProviderTimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=str(exc),
        ) from exc
    except (LLMProviderError, InvalidQuestionInterpretation) as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    return InvestigationQuestionInterpretation(
        product_id=product.id,
        product_name=product.name,
        interpretation=interpretation,
        evidence_retrieved=False,
        grounding_notice=(
            "This is a proposed interpretation of user intent. No database evidence was "
            "retrieved or verified by this endpoint; hypotheses are not findings."
        ),
    )


@router.post("/run", response_model=InvestigationRunResponse)
async def run_investigation(
    payload: InvestigationRunRequest,
    workspace: Workspace = Depends(get_current_workspace),
    db: Session = Depends(get_db),
    provider: LLMProvider = Depends(get_llm_provider),
) -> InvestigationRunResponse:
    product = db.scalar(
        select(Product).where(
            Product.id == payload.product_id,
            Product.workspace_id == workspace.id,
        )
    )
    if product is None:
        raise HTTPException(status_code=404, detail="Product is unavailable in this workspace")

    features = list(
        db.scalars(
            select(ProductFeature)
            .where(
                ProductFeature.workspace_id == workspace.id,
                ProductFeature.product_id == product.id,
            )
            .order_by(ProductFeature.key)
            .limit(50)
        ).all()
    )
    releases = list(
        db.scalars(
            select(Release)
            .where(
                Release.workspace_id == workspace.id,
                Release.product_id == product.id,
            )
            .order_by(Release.released_at.desc())
            .limit(50)
        ).all()
    )
    event_names = set(
        db.scalars(
            select(ProductEvent.event_name)
            .where(
                ProductEvent.workspace_id == workspace.id,
                ProductEvent.product_id == product.id,
            )
            .distinct()
            .order_by(ProductEvent.event_name)
            .limit(200)
        ).all()
    )
    try:
        intent = await interpret_question(
            question=payload.question,
            product_name=product.name,
            product_slug=product.slug,
            features=features,
            releases=releases,
            provider=provider,
            allowed_event_names=sorted(event_names),
        )
    except LLMConfigurationError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except LLMProviderTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except LLMProviderError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except InvalidQuestionInterpretation:
        return InvestigationRunResponse(
            status="clarification_required",
            user_input=InvestigationUserInput(product_id=product.id, question=payload.question),
            clarification_questions=[
                "The request could not be mapped safely to the selected product's supported metrics and catalog. Please clarify the metric, event, feature, or release."
            ],
            hypothesis_evaluation="not_performed",
            limitations=[
                "No analytics were queried because the interpretation did not pass catalog and schema validation.",
                "Model-generated hypotheses are proposals, not findings.",
            ],
        )

    return run_parameterized_investigation(
        db,
        workspace_id=workspace.id,
        product_id=product.id,
        question=payload.question,
        intent=intent,
        features=features,
        allowed_event_names=event_names,
    )


@router.post("/evidence", deprecated=True)
def investigate(
    product_id: str,
    question: str,
    feature_key: Optional[str] = None,
    start_at: Optional[datetime] = None,
    end_at: Optional[datetime] = None,
    workspace: Workspace = Depends(get_current_workspace),
    db: Session = Depends(get_db),
) -> dict:
    product = db.scalar(select(Product).where(Product.id == product_id, Product.workspace_id == workspace.id))
    if product is None:
        raise HTTPException(status_code=404, detail="Product is unavailable in this workspace")
    end = end_at or datetime.now(timezone.utc)
    start = start_at or end - timedelta(days=30)
    feedback_filters = [
        FeedbackRecord.workspace_id == workspace.id,
        FeedbackRecord.product_id == product_id,
        FeedbackRecord.submitted_at >= start,
        FeedbackRecord.submitted_at <= end,
    ]
    if feature_key:
        feedback_filters.append(FeedbackRecord.feature_key == feature_key)
    feedback_total = db.scalar(select(func.count()).select_from(FeedbackRecord).where(*feedback_filters)) or 0
    negative_count = db.scalar(
        select(func.count()).select_from(FeedbackRecord).where(*feedback_filters, FeedbackRecord.sentiment == "negative")
    ) or 0
    releases = list(db.scalars(
        select(Release)
        .where(
            Release.workspace_id == workspace.id,
            Release.product_id == product_id,
            Release.released_at >= start,
            Release.released_at <= end,
        )
        .order_by(Release.released_at.desc())
        .limit(10)
    ).all())
    funnel = None
    if feature_key in ("checkout", "payment", None):
        counts = sequential_funnel_counts(
            db,
            workspace_id=workspace.id,
            steps=["app_opened", "checkout_started", "payment_completed"],
            start_at=start,
            end_at=end,
            product_id=product_id,
        )
        funnel = {
            "entered_users": counts[0],
            "converted_users": counts[-1],
            "conversion_rate": counts[-1] / counts[0] if counts[0] else None,
        }
    evidence = []
    for release in releases:
        evidence.append({
            "source": "release",
            "reference_id": release.id,
            "finding": f"{release.name} ({release.version}) was recorded at {release.released_at.isoformat()}",
            "strength": "temporal_association",
        })
    evidence.append({
        "source": "feedback",
        "reference_id": None,
        "finding": f"{negative_count} negative feedback records among {feedback_total} records",
        "strength": "descriptive",
    })
    if funnel:
        evidence.append({
            "source": "events",
            "reference_id": None,
            "finding": f"{funnel['converted_users']} of {funnel['entered_users']} users completed the checkout/payment sequence",
            "strength": "descriptive",
        })
    limitations = [
        "Cross-module comparisons are observational unless backed by a completed randomized experiment.",
        "No result establishes causality without statistical and design evidence.",
    ]
    return {
        "question": question,
        "feature_key": feature_key,
        "period": {"start_at": start, "end_at": end},
        "evidence": evidence,
        "recommendations": [
            "Review mapped releases and PRs associated with the selected feature.",
            "Validate unusual feedback or event changes using the experiment and statistical modules.",
        ] if evidence else ["Collect more data before prioritizing a product action."],
        "limitations": limitations,
    }
