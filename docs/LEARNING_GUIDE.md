# QuizVerse Nexus — Developer Learning Guide

This guide walks through how QuizVerse Nexus is architected from entry point to database, traces every major data flow, and concludes with six hands-on engineering exercises you can implement to deepen ownership of the codebase.

---

## 1. Architecture Walkthrough

QuizVerse Nexus uses a **unified Node.js + Express + Vite full-stack architecture** on a single port (`3000`):

1. **HTTP + Static/Vite Layer (`server.ts`)**:
   - Calls `initDatabase()` before accepting traffic so tables, indexes, and the starter 4-quiz catalog exist.
   - Injects defensive headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`, and `X-Request-Id`).
   - Attaches structured JSON request logging on `/api/*` (`method`, `path`, `status`, `durationMs`—excluding secrets and suppressed during tests).
   - Mounts Express JSON parsing (`limit: '2mb'`), `createApiRouter()` under `/api`, a guaranteed JSON 404 handler for unknown `/api/*` paths, and a centralized error handler that formats `SyntaxError` JSON bodies as HTTP `400` and unexpected exceptions as sanitized `500` responses.
   - In development (`NODE_ENV !== 'production'`), mounts Vite middlewares (`hmr: false`); in production, serves `/dist`.
2. **WebSocket Layer (`server/arenaWs.ts`)**:
   - Attaches to the raw Node `http.Server` `upgrade` event on `/ws/arena` (`noServer: true`), keeping REST and WebSocket traffic cleanly decoupled while sharing port `3000`.
3. **Pure Shared Domain Libraries (`src/lib/`)**:
   - `assessmentEngine.ts` and `psychometrics.ts` contain zero DOM or Express dependencies so they can run identically in browser previews, backend scoring routes, and fast `node:test` suites.

---

## 2. Module-by-Module Breakdown

### Backend (`server/`)
- **`server/db.ts`**: Configures `better-sqlite3` (`journal_mode = WAL`, `foreign_keys = ON`), reads `DB_PATH` (enabling isolated test databases), creates 14 normalized tables (`users`, `sessions`, `organizations`, `org_members`, `quizzes`, `questions`, `attempts`, `certificates`, `achievements`, `reviews`, `favorites`, `assignments`, `notifications`, `reports`, `audit_logs`, `ai_generations`, `system_settings`), and seeds 4 multi-format public quizzes under a locked system curator account (`curator@quizversenexus.internal`).
- **`server/auth.ts`**:
  - Password hashing with `crypto.scryptSync` + 16-byte random salt verified via `crypto.timingSafeEqual`.
  - Dual authentication: `Authorization: Bearer <token>` and `HttpOnly` `qvn_session` cookie (`SameSite=None; Secure; Partitioned` on HTTPS, `SameSite=Lax` on local HTTP).
  - `verifyCookieCsrf`: enforces Origin/Host matching or `X-Requested-With` custom header for any mutating request authenticated via cookies.
  - `requireAuth` & `requireRole(...)` middlewares, sliding-window IP `rateLimit`, and `logAudit(...)`.
- **`server/routes.ts`**:
  - Health/Readiness (`/api/health`, `/api/ready`), catalog discovery (`/api/quizzes`), quiz & question CRUD (`/api/quizzes`, `/api/questions`), Question Bank (`/api/bank/questions`), attempt lifecycle (`/api/attempts/start`, `/save`, `/submit`, `/result`), analytics & adaptive practice (`/api/analytics/me`, `/api/intelligence/revision-quiz`, `/api/intelligence/adaptive-practice`, `/api/intelligence/knowledge-graph`), Classical Test Theory & QTI export (`/api/quizzes/:id/quality`, `/export-qti`), certificates (`/api/certificates/verify/:code`), AI proxies (`/api/ai/*`), classroom assignments, orgs, admin claim/dashboard, and GDPR export/deletion.
- **`server/aiService.ts`**: Server-only `@google/genai` client (`gemini-4-hydrogen`). Validates drafts with `validateAiDraftQuestion`, runs deterministic math auditing via `evaluateSafeArithmetic`, and explicitly throws `GEMINI_API_KEY_NOT_CONFIGURED` so missing secrets surface cleanly as HTTP `503`.

### Frontend (`src/`)
- **`src/App.tsx`**: Holds top-level session/catalog state, `AppErrorBoundary`, `localStorage` persistence for `darkMode` (`qvn_theme`) and `reducedMotion` (`qvn_reduced_motion`), query-param deep links (`?room=CODE`, `?autostart=1`), and clean `404` route fallback for unknown paths.
- **`src/utils/api.ts`**: Attaches `Bearer` token from `localStorage`, sends `credentials: 'include'`, attaches `X-Requested-With: XMLHttpRequest`, and sanitizes media URLs (`sanitizeExternalUrl`) to `http:`/`https:` only.
- **`src/components/`**:
  - `CommandCenter.tsx`: Live overview metrics, 3D `KnowledgeGlobe3D` (Three.js with software-WebGL handling and reduced-motion pause), quick Arena room join, theme/motion toggles.
  - `ExploreMarketplace.tsx`: Multi-filter discovery, bookmarking, ratings, content reporting, and Escape-dismissible dialogs.
  - `QuizStudio.tsx`: Quiz config (including `maxAttempts`, randomization, result policy), 15-type question add/edit/duplicate/reorder/delete, Quiz delete confirmation, Question Bank importer, Nexus AI Generator tab, and `PsychometricQualityPanel` (CTT + QTI XML download).
  - `QuizEngine.tsx`: Single-question vs all-questions mode, server-synced timer with auto-submit, auto-save answers, bookmark/review flags, keyboard arrow navigation, and Escape-dismissible submission confirmation.
  - `AttemptResults.tsx`: Score summary, certificate card + print view, per-question answer breakdown (respecting `showAnswers`), and inline **Nexus Mind** explanation drawer.
  - `LiveArena.tsx`: Real-time WebSocket host/guest room UI, synced countdown timer, live leaderboard, and round reveal.
  - `IntelligenceHub.tsx`: KPI strip, D3 accuracy line chart & topic mastery bar chart, `KnowledgeGraphPanel` (D3 force-directed prerequisite/topic map), **Launch Adaptive Practice** + **Generate Smart Revision Quiz**, leaderboard, and certificate verifier.
  - `GovernanceCenter.tsx`: Profile/locale/timezone updates, student assignments, notifications, instructor assignment tool, organization creation, first-run/elevated admin dashboard, and GDPR export/delete.

---

## 3. Core End-to-End Data Flows

1. **Authentication & CSRF Flow**:
   `AuthModal` -> `POST /api/auth/login` -> server verifies scrypt hash, creates `sessions` row, sets `HttpOnly` cookie + returns JSON `{ user, token }` -> client saves `token` and sends both `Authorization: Bearer` + `X-Requested-With` on subsequent requests.
2. **Examination & Server Scoring Flow**:
   `QuizEngine` triggers `POST /api/attempts/start` (resumes unexpired `in_progress` attempts or creates a new row with randomized order and server `expires_at`, stripping `correctAnswer`) -> `PUT /api/attempts/:id/save` auto-saves drafts -> `POST /api/attempts/:id/submit` executes inside a SQLite transaction: computes `scoreAttempt`, sets `'submitted'` or `'expired'`, prevents duplicate XP farming, updates streak/achievements, issues `QVN-*` certificate if passed, and writes audit log.
3. **Live Arena WebSocket Flow**:
   Host creates room via `POST /api/arena/rooms` -> clients connect `ws://.../ws/arena` -> `room:join` registers participant -> host sends `room:start` -> server broadcasts `room:state` (`status: 'question'`, answer keys stripped) and arms round timeout -> `room:answer` validates once per user per round using `evaluateQuestionResponse` and calculates speed + streak points -> when timer expires or all connected players answer, server transitions to `'reveal'` and sends `lastReveal`.

---

## 4. Hands-On Engineering Exercises

Try implementing these self-contained improvements to master the codebase:

1. **Per-Question Timing Telemetry**: Update `QuizEngine.tsx` to track seconds spent on each `questionId` while active, persist it alongside `answers` in `PUT /api/attempts/:id/save`, and surface average time per topic in `IntelligenceHub.tsx`.
2. **Add an Exportable CSV Gradebook**: Add `GET /api/instructor/quizzes/:id/gradebook.csv` in `server/routes.ts` (owner/admin only, neutralizing formula-injection prefixes `=`, `+`, `-`, `@` with a leading `'`) and wire a download button in `GovernanceCenter.tsx`.
3. **Enhance Adaptive Practice with Real-Time Next-Item Loop**: Convert the batch adaptive practice endpoint (`POST /api/intelligence/adaptive-practice`) into a Computerized Adaptive Testing (CAT) loop where `POST /api/attempts/:id/next-item` updates $\theta$ after each question response using Item Response Theory 1PL/2PL probability updates.
4. **Workspace Role Invitations**: Extend `organizations` in `server/db.ts` and `server/routes.ts` with `POST /api/organizations/:id/members` so organization owners can add existing users by email and share `classroom` quizzes scoped to `org_id`.
5. **Arena Spectators & Reconnect Grace**: Extend `server/arenaWs.ts` to support a `role: 'spectator'` flag on `room:join` so observers appear in a separate count without affecting the early-reveal `connectedCount` threshold.
6. **Knowledge Graph Prerequisite Edges**: Add an explicit `prerequisites_json` array on topics or quizzes in `server/db.ts` and render directional SVG `<marker>` arrows between prerequisite nodes in `KnowledgeGraphPanel.tsx`.
