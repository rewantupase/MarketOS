from datetime import date, datetime
from typing import Optional, Sequence

from sqlalchemy import and_, case, func, literal, or_, select
from sqlalchemy.orm import Session

from app.models import ProductEvent

SEGMENT_DIMENSIONS = {
    "device",
    "operating_system",
    "app_version",
    "country",
    "user_type",
    "acquisition_channel",
}


def _actor_type():
    return case(
        (ProductEvent.user_id.is_not(None), literal("user")),
        else_=literal("anonymous"),
    )


def _actor_id():
    return case(
        (ProductEvent.user_id.is_not(None), ProductEvent.user_id),
        else_=ProductEvent.anonymous_id,
    )


def _filters(
    workspace_id: str,
    start_at: datetime,
    end_at: datetime,
    product_id: Optional[str],
    feature_keys: Optional[Sequence[str]] = None,
):
    conditions = [
        ProductEvent.workspace_id == workspace_id,
        ProductEvent.event_timestamp >= start_at,
        ProductEvent.event_timestamp <= end_at,
    ]
    if product_id is not None:
        conditions.append(ProductEvent.product_id == product_id)
    if feature_keys:
        conditions.append(ProductEvent.properties["feature_key"].as_string().in_(feature_keys))
    return conditions


def _count_rows(db: Session, statement) -> int:
    return int(db.scalar(select(func.count()).select_from(statement.subquery())) or 0)


def sequential_funnel_counts(
    db: Session,
    *,
    workspace_id: str,
    steps: Sequence[str],
    start_at: datetime,
    end_at: datetime,
    product_id: Optional[str] = None,
    entry_dimension: Optional[str] = None,
    entry_value: Optional[str] = None,
    entry_is_null: bool = False,
    feature_keys: Optional[Sequence[str]] = None,
) -> list[int]:
    filters = _filters(workspace_id, start_at, end_at, product_id, feature_keys)
    actor_type = _actor_type()
    actor_id = _actor_id()
    first_step_conditions = [*filters, ProductEvent.event_name == steps[0]]
    if entry_dimension is not None:
        if entry_dimension not in SEGMENT_DIMENSIONS:
            raise ValueError(f"Unsupported segment dimension: {entry_dimension}")
        segment_column = getattr(ProductEvent, entry_dimension)
        first_step_conditions.append(
            segment_column.is_(None) if entry_is_null else segment_column == entry_value
        )

    first_step = (
        select(
            actor_type.label("actor_type"),
            actor_id.label("actor_id"),
            func.min(ProductEvent.event_timestamp).label("step_at"),
            func.min(ProductEvent.event_timestamp).label("funnel_start"),
        )
        .where(*first_step_conditions)
        .group_by(actor_type, actor_id)
        .subquery("funnel_step_1")
    )
    counts = [_count_rows(db, select(first_step.c.actor_id))]
    current = first_step

    for step_index, event_name in enumerate(steps[1:], start=2):
        event_actor_type = _actor_type()
        event_actor_id = _actor_id()
        actor_match = and_(
            current.c.actor_type == event_actor_type,
            current.c.actor_id == event_actor_id,
        )
        next_step = (
            select(
                current.c.actor_type.label("actor_type"),
                current.c.actor_id.label("actor_id"),
                func.min(ProductEvent.event_timestamp).label("step_at"),
                current.c.funnel_start.label("funnel_start"),
            )
            .select_from(current.join(ProductEvent, actor_match))
            .where(
                *_filters(workspace_id, start_at, end_at, product_id, feature_keys),
                ProductEvent.event_name == event_name,
                ProductEvent.event_timestamp > current.c.step_at,
            )
            .group_by(current.c.actor_type, current.c.actor_id, current.c.funnel_start)
            .subquery(f"funnel_step_{step_index}")
        )
        counts.append(_count_rows(db, select(next_step.c.actor_id)))
        current = next_step

    return counts


def daily_sequential_funnel_counts(
    db: Session,
    *,
    workspace_id: str,
    steps: Sequence[str],
    start_at: datetime,
    end_at: datetime,
    product_id: Optional[str] = None,
) -> list[tuple[date, int, int]]:
    day_expression = (
        func.date(func.timezone("UTC", ProductEvent.event_timestamp))
        if db.get_bind().dialect.name == "postgresql"
        else func.date(ProductEvent.event_timestamp)
    )
    first_filters = [
        ProductEvent.workspace_id == workspace_id,
        ProductEvent.event_timestamp >= start_at,
        ProductEvent.event_timestamp <= end_at,
        ProductEvent.event_name == steps[0],
    ]
    if product_id is not None:
        first_filters.append(ProductEvent.product_id == product_id)

    actor_type = _actor_type()
    actor_id = _actor_id()
    first_step = (
        select(
            actor_type.label("actor_type"),
            actor_id.label("actor_id"),
            day_expression.label("day"),
            func.min(ProductEvent.event_timestamp).label("step_at"),
        )
        .where(*first_filters)
        .group_by(actor_type, actor_id, day_expression)
        .subquery("daily_funnel_step_1")
    )
    current_step = first_step
    for step_index, event_name in enumerate(steps[1:], start=2):
        next_day = (
            func.date(func.timezone("UTC", ProductEvent.event_timestamp))
            if db.get_bind().dialect.name == "postgresql"
            else func.date(ProductEvent.event_timestamp)
        )
        actor_match = and_(
            current_step.c.actor_type == _actor_type(),
            current_step.c.actor_id == _actor_id(),
            current_step.c.day == next_day,
        )
        next_filters = [
            ProductEvent.workspace_id == workspace_id,
            ProductEvent.event_timestamp >= start_at,
            ProductEvent.event_timestamp <= end_at,
            ProductEvent.event_name == event_name,
            ProductEvent.event_timestamp > current_step.c.step_at,
        ]
        if product_id is not None:
            next_filters.append(ProductEvent.product_id == product_id)
        current_step = (
            select(
                current_step.c.actor_type.label("actor_type"),
                current_step.c.actor_id.label("actor_id"),
                current_step.c.day.label("day"),
                func.min(ProductEvent.event_timestamp).label("step_at"),
            )
            .select_from(current_step.join(ProductEvent, actor_match))
            .where(*next_filters)
            .group_by(current_step.c.actor_type, current_step.c.actor_id, current_step.c.day)
            .subquery(f"daily_funnel_step_{step_index}")
        )

    entrants = (
        select(first_step.c.day.label("day"), func.count().label("entered_users"))
        .group_by(first_step.c.day)
        .subquery("daily_funnel_entrants")
    )
    conversions = (
        select(current_step.c.day.label("day"), func.count().label("converted_users"))
        .group_by(current_step.c.day)
        .subquery("daily_funnel_conversions")
    )
    rows = db.execute(
        select(
            entrants.c.day,
            entrants.c.entered_users,
            func.coalesce(conversions.c.converted_users, 0).label("converted_users"),
        )
        .outerjoin(conversions, entrants.c.day == conversions.c.day)
        .order_by(entrants.c.day)
    ).all()
    return [
        (
            row.day if isinstance(row.day, date) else date.fromisoformat(row.day),
            int(row.entered_users),
            int(row.converted_users),
        )
        for row in rows
    ]


def funnel_counts_by_segment(
    db: Session,
    *,
    workspace_id: str,
    dimension: str,
    steps: Sequence[str],
    start_at: datetime,
    end_at: datetime,
    product_id: Optional[str] = None,
    feature_keys: Optional[Sequence[str]] = None,
) -> list[tuple[Optional[str], list[int]]]:
    if dimension not in SEGMENT_DIMENSIONS:
        raise ValueError(f"Unsupported segment dimension: {dimension}")

    segment_column = getattr(ProductEvent, dimension)
    values = db.scalars(
        select(segment_column)
        .where(
            *_filters(workspace_id, start_at, end_at, product_id, feature_keys),
            ProductEvent.event_name == steps[0],
        )
        .distinct()
        .order_by(segment_column)
        .limit(51)
    ).all()
    if len(values) > 50:
        raise ValueError("Too many segment values; narrow the date range or choose another dimension")

    return [
        (
            value,
            sequential_funnel_counts(
                db,
                workspace_id=workspace_id,
                steps=steps,
                start_at=start_at,
                end_at=end_at,
                product_id=product_id,
                entry_dimension=dimension,
                entry_value=value,
                entry_is_null=value is None,
                feature_keys=feature_keys,
            ),
        )
        for value in values
    ]
