from collections import defaultdict
from collections.abc import Hashable, Iterable, Sequence
from datetime import date, datetime, timedelta, timezone
from typing import Optional, Union

from sqlalchemy import case, func, literal, select
from sqlalchemy.orm import Session

from app.models import ProductEvent, TrackedProductUser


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


def _filters(workspace_id: str, end_at: datetime, product_id: Optional[str]):
    filters = [
        ProductEvent.workspace_id == workspace_id,
        ProductEvent.event_timestamp <= end_at,
    ]
    if product_id is not None:
        filters.append(ProductEvent.product_id == product_id)
    return filters


def _week_start(value: date) -> date:
    return value - timedelta(days=value.weekday())


def _as_date(value: Union[date, str]) -> date:
    return date.fromisoformat(value) if isinstance(value, str) else value


def _build_cohort_results(
    cohort_by_actor: dict[Hashable, date],
    activity_rows: Iterable[tuple[Hashable, Union[date, str]]],
    *,
    end_at: datetime,
    cohort_periods: int,
) -> list[dict]:
    if not cohort_by_actor:
        return []

    cohort_sizes: dict[date, int] = defaultdict(int)
    active_by_period: dict[date, set[tuple[int, Hashable]]] = defaultdict(set)
    for cohort_week in cohort_by_actor.values():
        cohort_sizes[cohort_week] += 1

    for actor, activity_day in activity_rows:
        cohort_week = cohort_by_actor.get(actor)
        if cohort_week is None:
            continue
        period_index = (_as_date(activity_day) - cohort_week).days // 7
        if 0 <= period_index < cohort_periods:
            active_by_period[cohort_week].add((period_index, actor))

    results = []
    for cohort_week in sorted(cohort_sizes):
        periods = []
        size = cohort_sizes[cohort_week]
        for period_index in range(cohort_periods):
            period_start = cohort_week + timedelta(days=7 * period_index)
            if period_start > end_at.date():
                break
            active_users = sum(
                1
                for active_period, _actor in active_by_period[cohort_week]
                if active_period == period_index
            )
            period_end = period_start + timedelta(days=7)
            complete = end_at >= datetime.combine(period_end, datetime.min.time(), timezone.utc)
            periods.append(
                {
                    "period_index": period_index,
                    "active_users": active_users,
                    "retention_rate": active_users / size if size else 0.0,
                    "complete": complete,
                }
            )
        results.append(
            {
                "cohort_week": datetime.combine(cohort_week, datetime.min.time(), timezone.utc),
                "users": size,
                "periods": periods,
            }
        )
    return results


def _first_event_cohorts(
    db: Session,
    *,
    workspace_id: str,
    start_at: datetime,
    end_at: datetime,
    product_id: Optional[str],
    cohort_periods: int,
    event_name: Optional[str] = None,
    feature_keys: Optional[Sequence[str]] = None,
) -> list[dict]:
    filters = _filters(workspace_id, end_at, product_id)
    if event_name is not None:
        filters.append(ProductEvent.event_name == event_name)
    if feature_keys:
        filters.append(ProductEvent.properties["feature_key"].as_string().in_(feature_keys))
    actor_type = _actor_type()
    actor_id = _actor_id()
    first_event = (
        select(
            actor_type.label("actor_type"),
            actor_id.label("actor_id"),
            func.min(ProductEvent.event_timestamp).label("first_at"),
        )
        .where(*filters)
        .group_by(actor_type, actor_id)
        .subquery("first_cohort_event")
    )
    first_rows = db.execute(
        select(first_event.c.actor_type, first_event.c.actor_id, first_event.c.first_at).where(
            first_event.c.first_at >= start_at,
            first_event.c.first_at <= end_at,
        )
    ).all()
    cohort_by_actor: dict[tuple[str, str], date] = {}
    for row in first_rows:
        first_at = row.first_at
        if first_at.tzinfo is None:
            first_at = first_at.replace(tzinfo=timezone.utc)
        cohort_by_actor[(row.actor_type, row.actor_id)] = _week_start(first_at.date())
    if not cohort_by_actor:
        return []

    activity_day = func.date(ProductEvent.event_timestamp).label("activity_day")
    activity_filters = [
        ProductEvent.workspace_id == workspace_id,
        ProductEvent.event_timestamp >= start_at,
        ProductEvent.event_timestamp <= end_at,
    ]
    if product_id:
        activity_filters.append(ProductEvent.product_id == product_id)
    if feature_keys:
        activity_filters.append(ProductEvent.properties["feature_key"].as_string().in_(feature_keys))
    activity_rows = db.execute(
        select(actor_type.label("actor_type"), actor_id.label("actor_id"), activity_day)
        .where(*activity_filters)
        .distinct()
    ).all()
    return _build_cohort_results(
        cohort_by_actor,
        [
            ((row.actor_type, row.actor_id), _as_date(row.activity_day))
            for row in activity_rows
        ],
        end_at=end_at,
        cohort_periods=cohort_periods,
    )


def first_activity_cohorts(
    db: Session,
    *,
    workspace_id: str,
    start_at: datetime,
    end_at: datetime,
    product_id: Optional[str] = None,
    cohort_periods: int = 6,
    feature_keys: Optional[Sequence[str]] = None,
) -> list[dict]:
    return _first_event_cohorts(
        db,
        workspace_id=workspace_id,
        start_at=start_at,
        end_at=end_at,
        product_id=product_id,
        cohort_periods=cohort_periods,
        feature_keys=feature_keys,
    )


def first_purchase_cohorts(
    db: Session,
    *,
    workspace_id: str,
    start_at: datetime,
    end_at: datetime,
    product_id: Optional[str] = None,
    cohort_periods: int = 6,
    feature_keys: Optional[Sequence[str]] = None,
) -> list[dict]:
    return _first_event_cohorts(
        db,
        workspace_id=workspace_id,
        start_at=start_at,
        end_at=end_at,
        product_id=product_id,
        cohort_periods=cohort_periods,
        event_name="payment_completed",
        feature_keys=feature_keys,
    )


def registration_cohorts(
    db: Session,
    *,
    workspace_id: str,
    start_at: datetime,
    end_at: datetime,
    product_id: Optional[str] = None,
    cohort_periods: int = 6,
    feature_keys: Optional[Sequence[str]] = None,
) -> list[dict]:
    registered_at = func.min(TrackedProductUser.registered_at).label("registered_at")
    user_filters = [
        TrackedProductUser.workspace_id == workspace_id,
        TrackedProductUser.registered_at.is_not(None),
        TrackedProductUser.registered_at <= end_at,
    ]
    if product_id:
        user_filters.append(TrackedProductUser.product_id == product_id)
    cohort_users = (
        select(
            TrackedProductUser.workspace_id.label("workspace_id"),
            TrackedProductUser.external_user_id.label("external_user_id"),
            registered_at,
        )
        .where(*user_filters)
        .group_by(TrackedProductUser.workspace_id, TrackedProductUser.external_user_id)
        .having(registered_at >= start_at)
        .subquery("registered_product_users")
    )
    registration_rows = db.execute(
        select(cohort_users.c.external_user_id, cohort_users.c.registered_at)
    ).all()
    cohort_by_actor: dict[str, date] = {}
    for row in registration_rows:
        registered_at_value = row.registered_at
        if registered_at_value.tzinfo is None:
            registered_at_value = registered_at_value.replace(tzinfo=timezone.utc)
        cohort_by_actor[row.external_user_id] = _week_start(registered_at_value.date())

    activity_day = func.date(ProductEvent.event_timestamp).label("activity_day")
    activity_filters = [
        ProductEvent.workspace_id == workspace_id,
        ProductEvent.event_timestamp >= start_at,
        ProductEvent.event_timestamp <= end_at,
        ProductEvent.event_timestamp >= cohort_users.c.registered_at,
    ]
    if product_id:
        activity_filters.append(ProductEvent.product_id == product_id)
    if feature_keys:
        activity_filters.append(ProductEvent.properties["feature_key"].as_string().in_(feature_keys))
    activity_rows = db.execute(
        select(ProductEvent.user_id, activity_day)
        .join(
            cohort_users,
            (ProductEvent.workspace_id == cohort_users.c.workspace_id)
            & (ProductEvent.user_id == cohort_users.c.external_user_id),
        )
        .where(*activity_filters)
        .distinct()
    ).all()
    return _build_cohort_results(
        cohort_by_actor,
        [(row.user_id, _as_date(row.activity_day)) for row in activity_rows],
        end_at=end_at,
        cohort_periods=cohort_periods,
    )
