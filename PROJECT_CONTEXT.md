# MarketOS project context

MarketOS is a product intelligence platform for evidence-backed analysis of product usage. The current demonstration uses ShopEase data. Deterministic analytics live in the backend; the frontend displays API results and does not invent metrics.

## Current implementation

- Phase 1 authentication and workspace foundation are implemented.
- Core Phase 2 event ingestion, synthetic journey generation, funnel and segment analytics, activity/registration/purchase cohorts, anomaly observations, and the Product Intelligence UI are implemented.
- Phase 3 release, PR, feature, deployment, timeline, and before/after impact APIs and UI are implemented.
- Phase 4 feedback ingestion, deterministic processing, clustering and Customer Voice UI are implemented.
- Phase 5 experiment records, two-proportion impact analysis and cross-phase evidence retrieval are implemented.
- Work Package 2 adds an optional Gemini provider and a validated natural-language investigation-intent endpoint. AI hypotheses are presented separately from deterministic database evidence.
- Production-scale PostgreSQL runtime verification remains blocked because Docker/PostgreSQL are unavailable.

## Repository boundaries

- `apps/web`: React/Vite application, authentication state, protected navigation, API client, and product analytics UI.
- `services/api/app/api`: FastAPI routes and dependency wiring.
- `services/api/app/models.py`: SQLAlchemy persistence entities.
- `services/api/app/schemas.py`: Pydantic API contracts and input validation.
- `services/api/app/security.py` and `csrf.py`: password/JWT and cookie-CSRF primitives.
- `services/api/app/services`: event ingestion, synthetic generation, and deterministic analytics.
- `services/api/app/services/llm_provider.py`: optional Gemini REST provider abstraction, retry/timeout handling, and test mock.
- `services/api/app/services/question_interpretation.py`: prompt assembly and strict Pydantic/catalog validation for natural-language intent.
- `services/api/alembic`: reversible schema migration history.
- `services/api/tests` and `apps/web/src`: focused backend and frontend tests.

## Identity and authentication

`User` is a MarketOS account. `Workspace` and `WorkspaceMember` provide tenant membership. External product `user_id` and `anonymous_id` values are event identifiers, not MarketOS accounts.

The SPA uses an HttpOnly, SameSite=Lax JWT cookie and never persists the JWT in browser storage. The API also supports bearer tokens. Cookie-authenticated mutations require a signed double-submit CSRF token from `GET /api/v1/auth/csrf` in `X-MarketOS-CSRF-Token`; bearer-authenticated requests remain compatible.

Access tokens include a JTI tied to an `AuthSession` row. Logout revokes that JTI for both cookie and bearer use until expiration.

`TrackedProductUser` stores identified product users by product and external ID. Ingestion creates those records; a `user_registered` event supplies the explicit registration timestamp. Synthetic scenarios can label checkout abandonment or payment failure as affected/control groups in event properties.

## Product events and analytics

`Product` and `ProductEvent` are workspace-scoped. Event idempotency is enforced by `(workspace_id, event_id)`. Typed event columns hold identity, session, timestamps, and common dimensions; custom properties use JSON.

Funnel, trend, segment, cohort, and anomaly calculations are deterministic backend logic. Cohorts support first product activity, explicit registration, and first `payment_completed`; trend conversion means completing the configured funnel on the same UTC day; anomaly output describes statistical observations, not confirmed causes or product issues.

## LLM interpretation foundation

The backend optionally loads `GEMINI_API_KEY` as a Pydantic `SecretStr`; the application starts without it, while an interpretation request returns a configuration error. `LLM_PROVIDER`, `GEMINI_MODEL`, `LLM_TIMEOUT_SECONDS`, and `LLM_MAX_RETRIES` configure the provider separately from interpretation logic. Gemini requests keep the key in the backend-only `x-goog-api-key` header.

`POST /api/v1/investigations/interpret` remains an interpretation-only API. The end-to-end SPA flow uses authenticated `POST /api/v1/investigations/run`: it loads the authorized product's feature, release, and observed event-name catalogs; obtains a validated intent; and only then dispatches supported fields to deterministic analytics. Model-generated SQL is neither requested nor executed.

The orchestration supports product event counts and unique users, configured funnel/segment conversion, first-activity/registration/first-purchase cohorts, negative feedback volume, rolling event anomalies, and deployment-anchored release comparisons. Model-selected dates are applied; an absent range is labeled as the default recent 30 days. Feature/product-area scopes apply only where the underlying event or feedback data supports them. Unsupported combinations, missing observed event/funnel references, ambiguous plans, and metrics lacking persisted source data request clarification rather than silently using a different metric.

Run responses distinguish the user question, model-generated intent/hypotheses, database observations, and statistical anomaly observations. Each evidence item reports whether matching observations exist. Source IDs are returned for sampled event/feedback rows and release/deployment records. Hypothesis evaluation is explicitly `not_performed`; the system does not produce causal conclusions. Experiment uplift requests require arm-level outcome data not stored by the current experiment model and therefore request clarification. The old `/investigations/evidence` route is deprecated and retained for compatibility; the SPA does not use it.

Automated tests use an injectable mock provider and HTTP transport; they require no Gemini key. No real Gemini request has yet been verified. LangGraph, vector retrieval, embeddings, and Langfuse remain unimplemented; Qdrant and Langfuse environment variables are not consumed by the application.

## Investigation orchestration

The `/investigations/run` route combines intent interpretation and deterministic evidence retrieval in one backend request. It checks product/workspace ownership before calling the provider, loads only that product's catalogs, validates model-selected event names and funnel steps against observed event data, and passes the resulting plan to `services/investigation_orchestration.py`. The service calls existing funnel/cohort/anomaly logic and uses workspace/product-scoped SQL for feedback, event aggregates, and release/deployment evidence. There is no model-generated query execution.

Queries that cannot safely be mapped return `clarification_required` with no evidence queries. Zero matching records return `insufficient_evidence`, preserving the measured zero while avoiding a positive finding. Rolling-baseline anomalies use `observed_statistical_anomaly` and `confirmed_product_issue: false`. Other evidence is descriptive. Model hypotheses remain proposals; contradiction detection, hypothesis evaluation, causal inference, and agentic investigation are not implemented. PostgreSQL verification must use `MARKETOS_TEST_DATABASE_URL` pointed at an isolated database whose name ends in `_test`; absent that setting, pytest deliberately uses in-memory SQLite.

## Validation commands

From `services/api`:

```bash
PYTHONPATH=. ../../.venv/bin/python -m pytest -q tests
```

From `apps/web`:

```bash
npm test
npm run build
npm run lint
```

PostgreSQL and the 2-million-event generator target remain environment-blocked; Docker Desktop was unavailable and installation requires local administrator authorization. Redis is optional and the health endpoint reports reachability without making Redis a startup dependency.
