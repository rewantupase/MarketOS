# Project status

## Work Package 2 — LLM Integration & Intelligence Foundation

Status: **Implemented; mocked/integration tests pass. Real Gemini request remains unverified without an API key.**

Completed:

- Added the Gemini provider abstraction using the existing `httpx` dependency, with optional secret loading, configurable model, timeout/retry settings, transient-failure handling, and an injectable mock provider.
- Application startup remains key-optional; a real interpretation request without `GEMINI_API_KEY` returns HTTP 503 with a clear configuration message.
- Added Pydantic intent schemas for objective, allowed metrics, optional timezone-aware range, segment dimensions, cohort definitions, catalog-backed feature/release references, proposed hypotheses, ambiguities, and missing information.
- Added authenticated `POST /api/v1/investigations/interpret` with workspace/product authorization, constrained product context, response validation, unsupported-reference rejection, and provider error mapping.
- Model output cannot generate or execute SQL. The endpoint marks its result as proposed intent and explicitly reports that it retrieved no verified evidence.
- The investigation UI now calls authenticated `POST /api/v1/investigations/run`. The backend interprets the question first, validates the selected metric/event/feature/release against the authorized product, and dispatches to deterministic analytics before returning a single response.
- Updated Compose environment forwarding and documentation; no external credentials were added.

Verified:

- Focused backend provider, schema, API, and settings tests: **22 passed**.
- Frontend tests: **9 passed**.
- Frontend production build: passed.
- Tests cover missing credentials, mock provider, header-based key handling, retryable server error, timeout, terminal provider error, invalid JSON/schema, unsupported metrics and references, auth, workspace isolation, API errors, and UI separation/fallback.

Limitations:

- No Gemini API key has been provided; a real model request has not been attempted or verified.
- No LangGraph agent, RAG/embeddings/vector search, LLM evaluation, hallucination evaluator, or external tracing is implemented.
- The deprecated `/api/v1/investigations/evidence` endpoint remains for compatibility; the SPA uses `/run`.

## Work Package 3 — Investigation Orchestration

Status: **Parameter-driven deterministic orchestration implemented; PostgreSQL integration verification blocked by unavailable runtime.**

Completed:

- Added authenticated `POST /api/v1/investigations/run`, which obtains structured intent before any evidence query and verifies the product belongs to the current workspace.
- The interpretation context includes the selected product's registered areas/features/releases and observed event-name catalog. Unsupported event names, funnel steps, model schemas, and catalog references do not reach analytics queries.
- The validated plan routes to existing event/funnel/cohort/anomaly analytics and workspace/product-filtered feedback/release queries. Supported mappings include event counts, distinct users, configured funnel and segment conversion, cohort retention definitions, negative-feedback volume, rolling event anomalies, and deployment-anchored release comparisons.
- Model-selected date ranges are timezone-validated and applied to analytics; absent ranges are explicitly labeled as the default recent 30-day range. Long ranges, unsupported metric/data combinations, and ambiguities ask for clarification without querying evidence.
- Product areas/features scope event queries through registered feature keys and feedback through its feature key. Unsupported combinations (such as segment-filtered feedback or feature-only release impact) request clarification instead of silently ignoring filters.
- Database observations carry per-metric observed/insufficient status, source categories, query values, and sampled event/feedback record IDs where available; release impact includes release and deployment IDs.
- The response separates the user's question, model interpretation/hypotheses, database observations, and rolling-baseline statistical anomalies. Anomalies are labeled as observations and never as confirmed issues.
- The SPA now displays the single orchestrated response, selected period, clarification state, database-observed values, available source IDs, and statistical observations. It explicitly states hypothesis evaluation is not performed.
- Added focused tests for metric-specific queries, different cohort definitions, product-area/segment filtering, date ranges, release comparison, anomaly labeling, unsupported/ambiguous requests, no-data handling, workspace isolation, and conflicting unverified hypotheses.

Verification:

- Full backend suite: **75 passed, 1 skipped**.
- Full frontend suite: **9 passed**.
- Frontend production build: passed.
- Frontend lint: passed.

Limitations and blockers:

- PostgreSQL integration was **not run**: `MARKETOS_TEST_DATABASE_URL` is unset, PostgreSQL client/server tools are unavailable, and Docker cannot connect to its daemon. The PostgreSQL-specific test is skipped by the full suite. Backend tests therefore use the default in-memory SQLite fixture; no PostgreSQL result is claimed.
- No Gemini API key was provided; the end-to-end route is tested with the mock provider. Production model interpretation remains unverified.
- Hypotheses are **not evaluated** against evidence. No causal inference or agentic multi-step investigation is implemented.
- Experiment uplift requires arm-level outcome counts not persisted in the experiment model, so the workflow requests clarification rather than calculating an uplift.
- The legacy `/investigations/evidence` endpoint is deprecated but retained for compatibility; it is not used by the SPA.

## Phase 1 — Foundation and authentication

Status: **Implemented and verified**

Completed:

- Empty workspace inspected.
- Vite/React/Tailwind frontend scaffold.
- Five-section enterprise navigation shell.
- FastAPI application with versioned API routing.
- SQLAlchemy user, workspace, and membership models.
- Alembic initial migration.
- JWT registration, login, current-user, and logout endpoints.
- HttpOnly cookie authentication for the SPA with bearer compatibility for API clients.
- Signed double-submit CSRF tokens for cookie-authenticated mutations; bearer requests remain compatible.
- Production startup validation rejects short/default JWT secrets.
- Protected frontend routes, registration/login forms, session restore, logout, and expired-session handling.
- PostgreSQL and Redis Docker Compose services.
- API Dockerfile and frontend Dockerfile.
- Environment template and initial setup documentation.
- Health and authentication tests.

Verified:

- Frontend: `npm run build` passes.
- Backend: health, auth, and event analytics test coverage passes under the SQLite test fixture.
- Psycopg 3 prebuilt driver selected for local and container compatibility.
- Alembic migration SQL compiles for PostgreSQL.
- Frontend tests, production build, and oxlint pass.
- Cookie CSRF issuance, missing/tampered token rejection, protected mutations, logout, and bearer compatibility are covered by tests.

Known limitations:

- Docker may require a locally running Docker Desktop daemon.
- The local Python environment is Python 3.9 here; production targets Python 3.12.
- External provider credentials are not required in Phase 1.

## Phase 2 — Product Event Intelligence

Status: **Core implementation complete and verified**
Phase 2 verification: **Completed for feasible local environments; PostgreSQL/Docker verification remains blocked by missing Docker/PostgreSQL binaries.**

Completed:

- Workspace-scoped product and event models with structured properties, identity/session identifiers, device/platform/version dimensions, and indexes.
- Tracked product-user identities with registration timestamps, an Alembic migration, and existing-event backfill.
- Alembic migration for products and events.
- Authenticated product create/list endpoints.
- Single and batch event ingestion with timestamp validation, size limits, deduplication, and workspace isolation.
- Paginated event queries with date/product filters.
- Reproducible ShopEase journey generator with bounded idempotent batches, registration events, and labeled checkout-abandonment/payment-failure scenarios.
- Sequential funnel metrics, step conversion/drop-off, and date/product filters.
- Segment comparisons by device, OS, app version, country, user type, and acquisition channel.
- Weekly first-activity, registration, and first-purchase cohort retention, including partial-period indicators.
- Rolling-baseline anomaly analysis for event counts, unique users, and same-UTC-day funnel conversion; missing conversion periods without entrants do not count as zero-rate observations.
- Product Intelligence interface for activity, funnels, same-day conversion trends, segment comparisons, selectable cohort definitions, and conversion anomaly observations, all sourced from APIs and filtered by selected 7/14/30-day UTC range.

Verified:

- Backend: **32 tests passed**.
- Frontend: **6 tests passed**.
- `npm run build` and `npm run lint` pass.
- Alembic PostgreSQL migration SQL generation passes.
- The new migration backfill and downgrade pass against SQLite.
- Generator CLI and deterministic/idempotent batch writer tests pass.
- Controlled checkout-abandonment/payment-failure journeys, scenario labels, registration event chronology, and tracked-user writes pass focused tests.
- Funnel-conversion anomaly API tests verify same-day sequence semantics, a known baseline, decrease classification, missing-data handling, and uncertainty labeling.
- Live HTTP auth lifecycle passed against an ephemeral migrated SQLite API: cookie session, CSRF, missing-CSRF rejection, logout, invalid/revoked cookie, and bearer logout/revocation.
- SQLite migration upgrade and downgrade passed, including the corrected `CURRENT_TIMESTAMP` defaults.
- Live benchmark generation and ingestion completed without Docker/PostgreSQL:
  - 10,000 target: 9,806 events, 0.066s generation, 1.414s ingestion, 6,936 events/s, 8.1 MB
  - 100,000 target: 97,572 events, 0.652s generation, 16.253s ingestion, 6,003 events/s, 78.8 MB
  - 500,000 target: 489,754 events, 3.230s generation, 95.699s ingestion, 5,118 events/s, 394.7 MB
  - 1,000,000 target: 979,427 events, 6.455s generation, 210.499s ingestion, 4,653 events/s, 788.7 MB
  - 2,000,000 target: 1,958,686 events, 12.891s generation, 477.620s ingestion, 4,101 events/s, 1.576 GB
  - 100k analytic checks: segment 2.284s, cohort 0.306s, funnel 0.928s.

Limitations:

- PostgreSQL/Redis and Docker services were not started in this environment; the API integration suite uses SQLite.
- Docker, PostgreSQL server, PostgreSQL client, and Redis binaries are unavailable, so actual PostgreSQL/Redis integration and PostgreSQL benchmark latency could not be verified.
- Frontend tests use mocked API responses; a live browser-to-API authentication run remains unverified.
- Logout clears the browser cookie, but stateless JWTs copied by a client remain valid as bearer tokens until expiration.
- The 100k-user/two-million-event run has not been executed or benchmarked.
- Registration cohorts require explicit `user_registered` events; anonymous users intentionally do not receive account registration events.
- Trend conversion is defined as completing the configured sequence on the same UTC day.
- Anomaly detection identifies statistical deviations only; it does not establish a product issue or cause.
- Event streaming and advanced high-volume query tuning remain future work.

Remaining approved Phase 2 work:

- Validate PostgreSQL integration and generator performance at representative scale when Docker/PostgreSQL is available.

## Phase 3 — Product Release Intelligence

Status: **Implemented and verified**

Completed:

- Product feature, release, pull request, PR-feature, release-feature, release-PR, and deployment models with workspace/product scoping.
- Alembic migration 005 and PostgreSQL migration SQL compilation.
- Release, feature, PR, mapping, deployment, filter, pagination, detail, and release-impact API endpoints.
- Deterministic ShopEase engineering dataset with 50 features, 200 pull requests, 30 releases, 60 deployments, and cross-record mappings.
- Before/after release funnel comparisons, absolute/relative changes, platform segment comparisons, and explicit temporal-association uncertainty.
- Release timeline/detail/impact frontend with loading, empty, error, and real API-backed states.

Verified:

- - Backend: **43 tests passed**
- Frontend: **7 tests passed**
- Frontend production build and lint passed.
- Live HTTP authentication lifecycle passed against migrated SQLite.
- Migration 005 upgrade/downgrade passed against SQLite and migration SQL compiled for PostgreSQL.

Limitations:

- PostgreSQL runtime, Docker Compose, Redis runtime, and end-to-end browser automation were unavailable.
- Release impact analysis establishes temporal association and does not establish causation.
- Confidence intervals and significance tests are not yet included.

## Phase 4 — Customer Feedback Intelligence

Status: **Core implementation complete**

Completed:

- Feedback ingestion and batch ingestion with duplicate detection.
- Source, date, sentiment, topic and feature filtering.
- Deterministic sentiment, topic, issue-category and feature processing.
- Confidence and processing-status fields.
- Topic-based issue clustering and representative feedback.
- Feedback-to-feature and feedback-to-product associations.
- Synthetic feedback and experiment generator.
- Customer Voice frontend connected to real APIs.
- Unified investigation evidence endpoint combines events, releases and feedback.

Remaining:

- Embedding-based clustering.
- LLM-assisted summarisation and structured validation.
- Feedback-release time-series correlation UI.
- Source-specific provenance detail.
- Production NLP evaluation against labelled datasets.

## Phase 5 — Statistical & Product Impact Analysis

Status: **Core implementation complete**

Completed:

- Experiment records and experiment analysis endpoints.
- Two-proportion uplift analysis.
- Approximate confidence intervals and p-values.
- Sample-size adequacy classifications.
- Experiment and guardrail configuration models.
- Experiment frontend.
- Unified cross-phase investigation output.

Remaining:

- Fisher exact and chi-square tests.
- Bootstrap confidence intervals.
- Cohort and difference-in-difference reporting.
- Multiple-comparison correction.
- Ground-truth experiment result generation.
- Statistical analysis chart integration.

## Work Package 1 — Infrastructure, PostgreSQL and Security Hardening

Status: **PARTIALLY COMPLETE / BLOCKED WHERE THE ENVIRONMENT PROVIDES NO RUNTIME**

Completed and verified:

- Docker, PostgreSQL, Redis and browser executables were checked; Docker Desktop was not installed and installation requires local administrator authorization.
- Existing Homebrew Docker Desktop installation attempt was blocked by missing sudo credentials.
- Backend suite: **43 tests passed**.
- Frontend suite: **7 tests passed**.
- Frontend production build passed.
- Frontend lint passed.
- PostgreSQL migration SQL compiled through migration 006.
- SQLite migration upgrade and downgrade to migration 005 passed.
- Mixed event batches preserve valid records and report invalid event indexes.
- Cross-workspace event, release and product isolation tests pass.
- Viewer/owner role dependency tests pass.
- Revoked and expired authentication sessions clear the access cookie.
- Health endpoint reports Redis reachability without making Redis mandatory.

Bugs discovered and fixed:

- Mixed batch event validation could serialize Pydantic `ctx` values that were not JSON serializable.
- Mixed batch event validation now preserves valid records and returns structured invalid-event details.
- Cross-workspace tests reused an authorization cookie rather than isolated clients.
- Revoked or expired session responses did not consistently clear the cookie.

Blocked acceptance conditions:

- PostgreSQL runtime startup and connectivity verification.
- PostgreSQL migration execution and schema introspection.
- PostgreSQL constraint/index/foreign-key runtime verification.
- Redis runtime startup and PING verification.
- Actual browser-to-API cookie/CORS/CSRF verification.
- PostgreSQL ingestion, concurrency and transaction testing.
- PostgreSQL EXPLAIN ANALYZE and 10k/100k/500k/1m/2m PostgreSQL benchmarks.
- Browser refresh and protected-route verification against a live server.

No PostgreSQL or Redis runtime results are claimed. No PostgreSQL or Redis benchmarks are reported.
