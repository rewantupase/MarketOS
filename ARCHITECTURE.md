# MarketOS architecture

## Current application boundaries

```text
apps/web
  React UI, cookie-auth API client, protected navigation, Product Intelligence

services/api
  app/api       HTTP routing
  app/models    SQLAlchemy persistence
  app/schemas   Pydantic request and response contracts
  app/security  password hashing and JWT handling
  app/services  ingestion, synthetic events, deterministic analytics, and optional LLM intent
  alembic       schema migration history
  scripts       bounded ShopEase data generation
  tests         focused backend tests
```

Phase 1 establishes identity, workspaces, API configuration, persistence, migrations, and the frontend shell. Phase 2 adds event ingestion and deterministic product analytics.

## Architectural decisions

- SQLAlchemy models own canonical relational state.
- Pydantic schemas define API contracts and validate external input.
- JWTs are carried in HttpOnly, SameSite cookies for the SPA; bearer auth remains supported for external clients.
- Auth sessions are registered by JTI and can be revoked on logout for both cookie and bearer use.
- Cookie-authenticated mutations require a signed double-submit CSRF token from `GET /auth/csrf`, echoed in `X-MarketOS-CSRF-Token`. The backend compares the cookie/header pair and verifies the HMAC signature. Bearer-authenticated mutations do not require this browser-specific token.
- A cookie-auth request opts out of returning the bearer token in the response body. The configured token lifetime controls cookie lifetime.
- The SPA restores identity from `/auth/me`; unauthorized API responses clear authenticated frontend state.
- PostgreSQL is the source of truth. Redis is provisioned only for later coordination.
- The frontend calls a versioned REST API under `/api/v1`.
- Product Intelligence passes the selected 7-, 14-, or 30-day UTC date range and cohort definition to the analytics APIs; it renders conversion anomalies from the deterministic backend service.
- Alembic owns schema creation and migration; the API container upgrades before serving requests.
- Docker Compose provides local dependencies but remains optional for direct development.
- Redis is an optional coordination dependency and has no application write/read path today. The health endpoint performs a bounded PING and reports unavailable status rather than failing startup.
- Neo4j is excluded until relationship complexity justifies it.

## Phase 2 event and analytics design

- `User` is a MarketOS account. Tracked product users are external `user_id` or `anonymous_id` values and are never conflated with account records.
- `Product` and `ProductEvent` are workspace-scoped. Event idempotency is enforced by unique `(workspace_id, event_id)`.
- `TrackedProductUser` stores external product identities separately from MarketOS accounts. Event ingestion upserts one per product/user ID; only an explicit `user_registered` event sets `registered_at`.
- Device, OS, platform, version, country, user type, acquisition channel, and timestamp are typed columns; sparse custom properties use JSON.
- Composite indexes support workspace/time, product/time, event/time, and user/time access patterns. Event reads are paginated.
- The generator emits ordered, repeatable journeys and inserts with bounded batches; its seeded event IDs make reruns idempotent. Controlled checkout-abandonment and payment-failure scenarios are labeled in event properties as synthetic ground truth.
- Identified ShopEase users receive a `user_registered` event before their first session; anonymous identities remain distinct and unregistered.
- Funnels use distinct identified users and require each step to occur after its predecessor within the requested date range.
- Segment assignment uses the dimension value at funnel entry.
- Cohorts are weekly and can use first product activity, explicit registration time, or first `payment_completed`; incomplete retention weeks are marked.
- Trend conversion counts sequential funnel completion on the same UTC calendar day as entry.
- Anomaly detection uses rolling population mean and standard deviation for event activity and same-UTC-day funnel conversion. Missing conversion days without entrants are excluded from baselines; zero-variance deviations are flagged without emitting an infinite z-score. Anomaly records explicitly do not claim causation.

## Phase 3 release intelligence design

- `ProductFeature`, `PullRequest`, `Release`, `Deployment`, and mapping tables establish traceability from engineering changes to product areas.
- PR-to-feature and release-to-feature mappings support platforms and change summaries.
- Release details aggregate mapped PRs, features, and deployment history.
- Release impact analysis compares funnel counts for configurable windows before and after a production deployment.
- Before/after rates report absolute and relative changes. The API explicitly labels evidence as temporal association rather than causation.
- The frontend consumes release, detail, deployment, feature, PR, and impact APIs; it does not use hardcoded metrics.

## Phase 4 and 5 design

- Feedback records preserve source, original text, timestamps, synthetic labels and processing metadata.
- Deterministic feedback processing supplies sentiment, topic, issue category, feature association and summary fallback; LLM enrichment remains optional.
- Issue clusters are grouped by topic and expose representative records, counts and timestamps.
- Experiments store randomized assignment metadata and treatment/control configuration.
- Two-proportion experiment analysis is deterministic, with Wilson-style/normal confidence support, p-values, and explicit sample-size limitations.
- The unified investigation endpoint retrieves events, releases and feedback evidence and returns evidence references plus limitations.

## Work Package 2 — LLM interpretation foundation

- `GeminiProvider` implements the provider interface over Gemini's `generateContent` REST API using existing `httpx`; credentials are sent in the backend-only `x-goog-api-key` header.
- `GEMINI_API_KEY` is optional at startup and stored as a Pydantic `SecretStr`. Real model calls without a configured key fail clearly; there is no silent model substitute. `GEMINI_MODEL`, `LLM_TIMEOUT_SECONDS`, and `LLM_MAX_RETRIES` are independent settings.
- The provider uses bounded request timeouts, retries transient transport/429/5xx errors, maps terminal timeout/provider failures, and avoids returning provider response bodies that might expose sensitive data.
- `POST /api/v1/investigations/interpret` validates workspace/product access, supplies only the authorized product's feature/release catalog, parses model JSON into strict Pydantic intent schemas, and rejects unsupported metric, feature, release, or area references.
- Question text is treated as untrusted input. The prompt prohibits SQL/code generation and model output has no executable query path.
- Intent fields and proposed hypotheses are not facts. The interpretation-only endpoint marks evidence as not retrieved. The SPA uses the separate orchestration endpoint described below; it does not display AI proposals as database evidence.
- Provider tests use an injectable mock transport/provider. A real Gemini request requires an operator-provided key and has not been verified.
- LangGraph, embeddings, vector/hybrid search, model evaluation, and Langfuse tracing are not part of this package and remain unimplemented.

## Work Package 3 — Parameter-driven investigation flow

```text
Authenticated SPA
  POST /investigations/run { product_id, question }
    -> verify workspace/product access
    -> load authorized product feature, release, and observed event catalogs
    -> interpret question with optional Gemini provider
    -> validate metric, event/funnel references, date range, segment, cohort,
       feature, and release selections
    -> clarification_required (no analytics evidence query) OR
       deterministic authorized evidence queries
    -> one response separating input, interpretation, database evidence,
       statistical observations, and limitations
```

- `services/investigation_orchestration.py` maps event counts/unique users, sequential funnel and segment conversion, cohort retention, negative feedback volume, rolling event anomalies, and release/deployment before/after comparisons to deterministic SQL/analytics services.
- Event and feedback queries use the selected workspace, product, interpreted period, registered feature scope, and supported segment values. Funnel/cohort helpers remain deterministic and accept optional registered feature keys.
- Event names and funnel steps must exist in the selected product's observed event catalog; feature and release IDs must belong to that product. Pydantic validates timezone-aware ordered ranges. The default 30-day period is explicit in the response; anomaly windows and overall periods are bounded.
- A metric or filter combination unsupported by existing persisted data requests clarification rather than silently dropping the filter or switching to the old fixed funnel. Each evidence item also reports whether it has matching observations. Experiment uplift is not computed because experiment-arm outcomes are not stored; the request asks for available data instead.
- Event/feedback source rows include sampled record IDs; release comparisons include release and deployment IDs. Cohort/funnel aggregates expose their metric definition and scope but cannot identify every contributor.
- `statistical_findings` contains rolling-baseline anomaly observations only, with `confirmed_product_issue: false`. Other evidence is descriptive. `hypothesis_evaluation` remains `not_performed`; no hypothesis tests, contradiction-resolution engine, causal inference, or agentic investigation is claimed.
- The prior `/investigations/evidence` endpoint is deprecated and retained for existing clients. The SPA calls `/investigations/run`, not that fixed compatibility endpoint.
- Backend orchestration tests use the shared test fixture; it selects SQLite unless `MARKETOS_TEST_DATABASE_URL` identifies a dedicated PostgreSQL database ending in `_test`. PostgreSQL integration remains unverified when the isolated database/runtime is unavailable.

## Evolution

Release intelligence, customer feedback, experiments, LangGraph investigations, and recommendations remain future phases. Analytical metrics continue to be calculated by deterministic backend code rather than generated by an LLM.
