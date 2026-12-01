# QuizVerse Nexus — PRD, Architecture Decisions & Release Runbook

---

## 1. Concise Product Requirements Document (PRD)

### Problem Statement
Educators, technical teams, and self-learners often juggle separate tools for quiz authoring, secure timed testing, live classroom engagement, item-quality statistics, and adaptive revision. Static client-side quiz apps routinely leak answer keys in network payloads and lack longitudinal mastery tracking.

### Target Users & Roles
- **Students / Participants (`student`)**: Discover assessments, attempt timed/randomized exams with crash recovery, review results/certificates, track BKT mastery, launch Smart Revision / Adaptive Practice sprints, and compete in Live Arena.
- **Quiz Creators (`creator`)**: Author 15-format quizzes, reuse items via Question Bank, use AI draft generation + independent auditing, and inspect Classical Test Theory calibration + QTI XML exports.
- **Instructors (`instructor`)**: Author quizzes, assign assessments directly to student emails, and review submissions on their assessments.
- **Organizations (`organization`)**: Create institutional team workspaces alongside instructor features.
- **Administrators (`admin`)**: Platform-wide user role governance, content moderation (`approved`, `flagged`, `removed`), and audit-log inspection.

### Core User Journeys & Edge/Failure Cases
1. **Author -> Publish -> Take -> Grade -> Certificate**:
   - *Edge cases handled*: Publishing a 0-question quiz returns `400`; invalid availability windows (`until <= from`) return `400`; browser refresh mid-attempt resumes existing unexpired attempt with original question order; double-click submit returns idempotently; timeout auto-submits as `expired`; `maxAttempts` cap blocks excess starts with `403`.
2. **Live Multiplayer Arena**:
   - *Edge cases handled*: Non-existent room code returns WS `error`; private quizzes owned by others cannot be hosted; duplicate answers in a round are ignored; host-only controls (`room:start`, `room:next`) reject guest attempts; disconnect marks `connected = false` without losing score.
3. **Adaptive Practice & Smart Revision**:
   - *Edge cases handled*: Users with zero missed questions receive an actionable `400` on Smart Revision rather than an empty sprint; Adaptive Practice excludes already-mastered items and cleanly falls back to session-only exclusion if the full pool was mastered.

---

## 2. Architecture Decision Records (ADRs)

### ADR-001: SQLite (`better-sqlite3`, WAL mode) for Primary Persistence
- **Context**: Need zero-external-service relational persistence with ACID transactions, foreign keys, and fast local setup.
- **Decision**: Use `better-sqlite3` with `journal_mode = WAL`, `foreign_keys = ON`, and configurable `DB_PATH`.
- **Consequences**: Zero database provisioning friction and synchronous transactional integrity for scoring/attempts; horizontal multi-node deployment later requires migrating to PostgreSQL.

### ADR-002: Dual Session Authentication (HttpOnly Cookie + Bearer Token) with CSRF Guard
- **Context**: Embedded preview iframes may constrain third-party cookies depending on browser flags, while browser-native sessions benefit from `HttpOnly` cookies.
- **Decision**: Issue cryptographically random 32-byte tokens stored in `sessions`, set via `HttpOnly` cookie and returned as Bearer token, enforcing `verifyCookieCsrf` (`Origin` match or `X-Requested-With`) on cookie-authenticated mutations.
- **Consequences**: Reliable authentication across standalone browsers and iframe previews without sacrificing CSRF protection on cookie requests.

### ADR-003: Server-Authoritative Timing, Scoring, and Answer-Key Stripping
- **Context**: Client-side timers and answer checking are trivially bypassed via DevTools.
- **Decision**: Strip `correctAnswer` and `explanation` in `mapQuestionRow(..., false)` for all non-owner discovery and attempt-start responses; compute `expires_at`, grading, XP, and certificates exclusively on the server (`POST /api/attempts/:id/submit`).
- **Consequences**: Exam integrity holds regardless of client manipulation; requires network connectivity to finalize attempts.

### ADR-004: Authoritative In-Memory WebSocket State Machine for Live Arena
- **Context**: Live quiz competitions require low-latency synchronized state broadcasts and anti-cheat score authority.
- **Decision**: Host `ws` WebSocket server on `/ws/arena` attached to the HTTP server `upgrade` event, validating payload sizes (`<= 64KB`), host permissions, and round transitions on the server.
- **Consequences**: Sub-50ms state updates on a single server; multi-instance scaling later requires Redis Pub/Sub room state.

### ADR-005: Deterministic Psychometrics (CTT, BKT, Adaptive $\theta$) Paired with Explicit Sample-Size Guards
- **Context**: Small-cohort educational platforms can mislead instructors if statistical indices are shown without confidence thresholds.
- **Decision**: Implement CTT ($p$-value, upper/lower 27% discrimination, KR-20), BKT posterior updates, and adaptive $\theta$ selection in pure testable modules (`src/lib/psychometrics.ts`), surfacing `sufficientForCalibration` and `statisticalNotice` when $N < 10$.
- **Consequences**: Pure math is 100% unit-tested and transparent, avoiding opaque "black-box" analytics.

### ADR-006: Server-Side Gemini AI Proxy with Human-in-the-Loop QA & Arithmetic Verification
- **Context**: Calling LLMs from the browser exposes API secrets; unverified AI questions risk subtle factual or arithmetic errors.
- **Decision**: Isolate `@google/genai` inside `server/aiService.ts`, keep drafts unpublished until reviewed/approved in `QuizStudio`, run deterministic arithmetic verification (`evaluateSafeArithmetic` without `eval`), and lock Nexus Mind during active attempts.
- **Consequences**: API keys remain server-only, missing keys degrade gracefully (`503`), and authors stay accountable for published keys.

---

## 3. Integration Failure-Resilience Contracts

| Integration / Dependency | Timeout / Limit | Failure Mode | Application Behavior & Fallback |
|---|---|---|---|
| **Gemini AI (`@google/genai`)** | Rate-limited (`12–20/min/IP`) | Missing `GEMINI_API_KEY` or upstream error | Returns `503` (missing key) or `502` (upstream) with explicit UI alert; core quiz/scoring/analytics continue unaffected. |
| **SQLite (`better-sqlite3`)** | WAL mode + `tx()` | DB unavailable or constraint violation | `/api/health` & `/api/ready` return `503`; explicit `404` existence checks prevent constraint 500s; centralized error handler returns sanitized `500`. |
| **WebSocket (`/ws/arena`)** | 64KB max payload; 3h idle room TTL | Unknown room, unauthorized command, malformed JSON | Sends `{ type: 'error', message }` to offending socket; never crashes process; cleanup interval prunes expired rooms. |
| **External Media URLs** | Client `onError` + protocol check | Non-HTTP(S) scheme or dead image URL | `safeUrl` / `sanitizeExternalUrl` strips unsafe schemes; `ExploreMarketplace` falls back to styled gradient container. |
| **Three.js 3D Globe** | Reduced-motion & software-GL aware | WebGL disabled or software-rendered | Respects `reducedMotion` toggle; renders lightweight geometry cleanly without blocking UI navigation. |

---

## 4. Data Lifecycle, Retention & Privacy Summary

| Data Category | Storage Table(s) | Retention & Access | User Control |
|---|---|---|---|
| Account & Profile | `users` (`password_hash` scrypt) | Retained until account deletion; password hashes never serialized to API | Editable profile (`PATCH /api/auth/profile`); portable export (`GET /api/privacy/export`); permanent cascade delete (`DELETE /api/privacy/account`). |
| Auth Sessions | `sessions` | 7-day `expires_at`; purged on logout, expiry, or account delete | Sign Out clears cookie & deletes Bearer session row. |
| Assessments & Questions | `quizzes`, `questions` | Owned by creator (`creator_id`); private drafts restricted to owner/admin | Full Edit, Unpublish, and Delete in `QuizStudio`; QTI XML export. |
| Attempts & Results | `attempts` | Server-scored records; answer keys governed by `result_visibility` | Included in personal history (`GET /api/attempts/history/me`) and GDPR JSON export. |
| Certificates | `certificates` | Public verification by `cert_code` only (`name`, `quizTitle`, `scorePct`, `issuedAt`) | Cascaded when user or attempt is deleted. |
| Governance Audit Trail | `audit_logs` | Records security/admin/submission events (`actor_id` set `NULL` if user deletes account) | Admin-only read via `GET /api/admin/dashboard`. |

---

## 5. Release Verification & Rollback Checklist

### Pre-Release Checklist
- [ ] Pure unit tests & HTTP/WebSocket integration tests pass after final edit:
  `npx --yes tsx --test src/lib/assessmentEngine.test.ts src/lib/psychometrics.test.ts server/api.test.ts`
- [ ] TypeScript & lint pass cleanly (`npm run lint`).
- [ ] Production frontend bundle builds cleanly (`npm run build`).
- [ ] Live server health (`GET /api/health` -> `200`, `database: "connected"`) and readiness (`GET /api/ready` -> `200`) verified.
- [ ] Critical UI flows verified in real Chromium (`Explore`, `Studio`, `QuizEngine`, `AttemptResults`, `Intelligence`, `LiveArena`, `Governance`, unknown route `404`, desktop + mobile viewports, zero console errors).
- [ ] `.env` secrets verified server-side (`GEMINI_API_KEY` if live AI features are expected in production).

### Rollback Procedure
1. Stop the running Node process (`npm start` / `server.ts`).
2. Restore the previous release build (`git checkout <previous-tag>` and `npm ci && npm run build`).
3. If schema changes occurred, restore the pre-deployment backup snapshot of `data/quizverse.db` (plus `-wal`/`-shm` if taken offline).
4. Start the previous release and verify `GET /api/health` and `GET /api/ready` return `200`.

---

## 6. OMEGA Expansion Subsystems (P0–P2 Implemented)

### P0: Multi-Model Intelligence Router, Observability & Feature Flags
- **Multi-Model Intelligence Router (`src/lib/modelRouterPolicy.ts`, `server/aiRouter.ts`)**: Dynamically selects between `gemini-3.1-flash-lite` (economy/low-latency verification, calibration, coaching), `gemini-4-hydrogen` (authoring, planning, vision), and `gemini-3.5-transcribe` (audio) based on task complexity, agent role, cost profile (`economy` | `balanced` | `quality`), and circuit-breaker health, with exponential backoff retries, automatic fallback failover, TTL caching, and token/cost attribution in `ai_call_logs`.
- **Observability & Domain Events (`server/observability.ts`, `server/routes/observability.ts`)**: Tracks rolling HTTP latency (`p50`/`p95`), active WebSocket connections (`arenaWs`, `liveTutorWs`), `domain_events` outbox (`AttemptSubmitted`, `AchievementUnlocked`, `CertificateIssued`, `QuizPublished`, `AiCouncilRunCompleted`, `NexusAgentExecuted`), and runtime `feature_flags` managed by admins in `GovernanceCenter` (`AdminObservabilityPanel`).

### P1: Nexus Memory Engine & Multimodal Document/Vision Intelligence
- **Nexus Memory Engine (`server/routes/memory.ts`, `src/components/NexusMemoryPanel.tsx`)**: Strictly user-isolated `learning_memories` (`goal`, `topic_note`, `misconception`, `preference`, `revision_plan`) with CRUD, JSON export, and automated weak-topic misconception tracking on attempt submission.
- **Document & Vision Intelligence (`src/lib/documentParser.ts`, `server/routes/multimodal.ts`, `src/components/StudioAiCouncilAndMultimodal.tsx`, `src/components/NexusVisionPanel.tsx`)**: Extracts structured sections with traceable `sourceRef` citations from `.txt`/`.md`/`.csv`/text `.pdf` uploads and analyzes uploaded diagrams/charts/technical schematics (`PNG`/`JPEG`/`WebP` <= 4MB) in both Studio and `QuizEngine` (`Nexus Vision`, hidden in closed-book Expert Mode) to generate interactive visual quiz components with explicit confidence levels and uncertainty caveats.

### P2: Nexus Agent Orchestrator, Question Architect, Bias Gate & STEM Sandbox
- **Nexus Agent Orchestrator (`server/nexusOrchestrator.ts`, `src/components/NexusAgentOrchestrator.tsx`, `POST /api/ai/orchestrator/execute`)**: Central orchestrator managing specialized agent lifecycles (`queued -> checking_permissions -> validating_input -> routing_model -> executing -> validating_schema -> completed`), role-based permission boundaries, strict input validation, and structured output schema verification for `Question Architect`, `Difficulty Calibration Agent`, `Chief Curriculum Agent`, `Answer Verification Agent`, `Accessibility & Bias Auditor`, and `Study Coach`.
- **Question Architect & Nexus AI Council 2.0 (`server/aiCouncil.ts`, `server/routes/aiCouncil.ts`)**: Sequential + parallel multi-agent pipeline (`Chief Curriculum Agent` -> `Question Architect` targeting instructor-defined learning objectives and Bloom's cognitive taxonomy levels -> Parallel `[Answer Verification, Accessibility/Bias & Difficulty Calibrator, Study Coach]`) logged in `ai_council_runs` with `POST /api/ai/council/architect` and human approval before publishing.
- **Automated Catalog Bias Vetting Gate (`src/lib/biasVetting.ts`, `server/routes.ts`)**: Deterministic bias and clarity audit enforced on AI drafts and on `POST /api/quizzes/:quizId/questions` and `PUT /api/questions/:id`, rejecting stereotyping or derogatory stems (`422`) before catalog entry.
- **Question Genome (`src/lib/questionGenome.ts`)**: Normalized token Jaccard duplicate/similarity scanner integrated into `QuizStudio` Question Bank alongside version and objective tracking.
- **STEM Simulator & Isolated Code Sandbox (`src/lib/scienceSimulations.ts`, `src/components/StemSandboxLab.tsx`)**: Theoretical kinematics/drag & calculus Riemann simulator plus a browser-only Web Worker JavaScript algorithm sandbox (network globals shadowed, 2,000ms execution timeout, zero server-side code execution).



