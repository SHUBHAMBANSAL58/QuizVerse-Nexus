# QuizVerse Nexus — Technical Interview Preparation Guide

All 80 questions, design challenges, debugging scenarios, and narratives below are directly grounded in the actual QuizVerse Nexus implementation.

---

## Part 1: 30 Beginner Interview Questions (Project Foundations)

1. **What problem does QuizVerse Nexus solve?**
   It combines assessment authoring (15 question formats), server-scored timed testing, real-time WebSocket multiplayer competitions, and learning analytics (BKT, CTT, D3 visualizations) in a single full-stack platform.
2. **Why is Express mounted alongside Vite in `server.ts` instead of running two separate servers?**
   Running Vite as Express middleware (`vite.middlewares`) in development puts the SPA, REST `/api/*`, and `/ws/arena` WebSocket upgrade on a single origin and port (`3000`), avoiding CORS complexity and cookie mismatches.
3. **Why did we disable Vite HMR (`hmr: false`) in `server.ts`?**
   The AI Studio iframe proxy disables HMR WebSockets; keeping `hmr: false` prevents noisy client WebSocket connection errors.
4. **How are passwords stored safely in `server/auth.ts`?**
   Using Node's `crypto.scryptSync` with a unique 16-byte random hex salt per user, stored as `<salt>:<derivedHex>`, and compared in constant time via `crypto.timingSafeEqual`.
5. **Why does QuizVerse Nexus use SQLite (`better-sqlite3`) instead of an in-memory JavaScript array?**
   In-memory arrays lose state on server restart. SQLite provides ACID transactions, foreign-key cascading deletes, and persistent disk storage (`data/quizverse.db`).
6. **What does `db.pragma('journal_mode = WAL')` in `server/db.ts` do?**
   Write-Ahead Logging allows concurrent readers alongside a writer, improving read latency under simultaneous quiz attempts and dashboard queries.
7. **What does `db.pragma('foreign_keys = ON')` enforce?**
   SQLite disables foreign key enforcement by default; turning it on ensures `ON DELETE CASCADE` deletes questions/attempts when a quiz or user is removed and blocks orphaned rows.
8. **Why does `src/App.tsx` use an `AppErrorBoundary` class component?**
   React functional error boundaries do not exist yet; a class boundary catches unexpected render exceptions in child views and gives the user a recovery action instead of a blank screen.
9. **How is dark/light mode implemented and persisted?**
   Tailwind v4 uses `@custom-variant dark` toggled by adding/removing `.dark` on `document.documentElement`, persisted in `localStorage` under `qvn_theme`.
10. **What happens if a user opens an unknown URL path like `/unknown-page`?**
    `App.tsx` maps `window.location.pathname` against `KNOWN_PATH_MAP` and renders a dedicated `not_found` screen with a button returning to `/` Command Center.
11. **What happens if a client calls an unknown `/api/*` endpoint?**
    A catch-all middleware in `server.ts` returns HTTP `404` with `{ "error": "API endpoint not found." }` instead of falling through to the SPA `index.html`.
12. **Why does `QuizStudio.tsx` require at least one question before publishing a quiz?**
    `PUT /api/quizzes/:id` checks `COUNT(*) FROM questions WHERE quiz_id = ?` and returns `400` if `0`, ensuring students never start an empty exam.
13. **What are the three result visibility modes in `QuizRecord`?**
    `immediate_with_answers`, `score_only`, and `after_review`.
14. **How does `ExploreMarketplace.tsx` sanitize media or handle broken images?**
    It attaches an `onError` handler falling back to a styled gradient container and uses `referrerPolicy="no-referrer"`, while `sanitizeExternalUrl` restricts URLs to `http:` and `https:`.
15. **How does `QuizEngine.tsx` support both desktop and mobile users?**
    Responsive Tailwind grid (`lg:col-span-9` + `lg:col-span-3`), `TopNav` collapsible mobile drawer, keyboard Left/Right navigation in single-question mode, and `All Questions` toggle.
16. **What is the difference between `Question Bank` and a specific quiz's questions?**
    Questions flagged with `in_question_bank = 1` remain discoverable via `GET /api/bank/questions` so creators can import clones into other quizzes.
17. **What does `QVN-XXXXXXXX` represent in `AttemptResults.tsx`?**
    A unique verification code stored in `certificates` when a user passes an assessment, publicly verifiable at `GET /api/certificates/verify/:code`.
18. **Why do modals (`AuthModal`, `ExploreMarketplace` dialogs, `QuizEngine` confirmation) listen for the `Escape` key?**
    Standard accessibility and keyboard UX pattern so keyboard users can dismiss dialogs without reaching for a mouse.
19. **How does `QuizEngine.tsx` show auto-save feedback?**
    Every answer change calls `PUT /api/attempts/:id/save` and updates `saveState` (`saving`, `saved`, or `error`).
20. **What roles exist in the `users` table?**
    `student`, `creator`, `instructor`, `organization`, and `admin`.
21. **Can a user self-register as an `admin` via `/api/auth/register`?**
    No. `allowedSelfRoles` restricts self-registration to `['student', 'creator', 'instructor', 'organization']`; anything else falls back to `'student'`.
22. **How can the first `admin` account be created securely?**
    Via `/api/admin/claim`: if `ADMIN_PASSCODE` env var is unset and no admin exists yet, the first authenticated user sets an 8+ char claim passcode stored as a scrypt hash in `system_settings`.
23. **Why is `GEMINI_API_KEY` read only on the backend (`server/aiService.ts`)?**
    Putting API keys in Vite `VITE_*` variables would bundle them into client JavaScript and expose them to every browser visitor.
24. **What HTTP status does `/api/ai/*` return when `GEMINI_API_KEY` is missing?**
    HTTP `503` with a clear configuration message, never faking an AI response.
25. **What is `node:test` used for in this repository?**
    Running zero-dependency unit tests (`assessmentEngine.test.ts`, `psychometrics.test.ts`) and HTTP/WebSocket integration tests (`api.test.ts`) via `tsx --test`.
26. **Why does `server/db.ts` check `process.env.DB_PATH`?**
    So integration tests can point to an isolated temporary database in `os.tmpdir()` without mutating `data/quizverse.db`.
27. **What does `src/components/PsychometricQualityPanel.tsx` export?**
    A Classical Test Theory item-calibration table plus a button to download an IMS QTI-compatible XML package (`GET /api/quizzes/:id/export-qti`).
28. **How does `GovernanceCenter.tsx` support GDPR-style user rights?**
    `GET /api/privacy/export` streams a JSON archive of the user's profile, quizzes, attempts, certificates, and achievements; `DELETE /api/privacy/account` permanently deletes the user row and cascades dependent records.
29. **What happens in `CommandCenter.tsx` if `reducedMotion` is enabled?**
    `KnowledgeGlobe3D` skips the continuous rotation loop, rendering cleanly on demand without motion.
30. **Why is `favicon.ico` provided as an inline SVG `<link rel="icon">` in `index.html`?**
    Prevents browsers from firing an automatic `/favicon.ico` request that logs a `404` in network/console monitors.

---

## Part 2: 30 Intermediate Interview Questions (Architecture & Workflows)

31. **How does QuizVerse Nexus prevent students from inspecting correct answers before submitting an exam?**
    `mapQuestionRow(row, includeAnswerKey)` strips `correctAnswer` and `explanation` unless `includeAnswerKey` is `true`. `GET /api/quizzes/:id` sets it `true` only for `quiz.creatorId === req.user.id || req.user.role === 'admin'`, and `POST /api/attempts/start` always passes `false`.
32. **How does `GET /api/attempts/:id/result` enforce `score_only` and `after_review` policies?**
    `const showAnswers = quiz.resultVisibility === 'immediate_with_answers' || isPrivileged`. Even on `result`, `questions` omits `correctAnswer` and `explanation` when `showAnswers` is `false`.
33. **Why did we restrict cross-creator `instructor` access on `/quizzes/:id`, `/attempts/:id/result`, `/quality`, and `/export-qti`?**
    Least privilege: an instructor role should only inspect drafts, answer keys, student submissions, or QTI exports for quizzes they actually own (unless they have platform-wide `admin` role).
34. **How does attempt crash/refresh recovery work in `POST /api/attempts/start`?**
    It checks for an existing `in_progress` row for `(quiz_id, user_id)` whose `expires_at > now`. If found, it reconstructs the exact original `question_order_json` and `answers_json` and returns `recovered: true`.
35. **How does the server prevent a student from extending a timed exam by manipulating their system clock?**
    `expires_at` is computed on the server at start time (`nowMs + quiz.durationMinutes * 60_000`), and `/submit` compares server `Date.now()` against `expires_at + 15_000` (15s network grace), marking late submissions as `status = 'expired'`.
36. **What prevents double-clicking Submit from awarding XP or certificates twice?**
    Inside `POST /api/attempts/:id/submit`, checking `attempt.status !== 'in_progress'` returns `{ attemptId, alreadySubmitted: true }` idempotently, and the database update runs atomically inside `db.transaction()`.
37. **How does XP calculation prevent score farming?**
    If the user already has a prior passing attempt (`priorPasses > 0`) on the same quiz, XP gain is capped at `15`; otherwise it awards `Math.round(25 + percentage * 0.75 + (passed ? 30 : 0))`.
38. **How is CSRF prevented for cookie-authenticated sessions in `verifyCookieCsrf`?**
    When `authSource === 'cookie'` on `POST`/`PUT`/`PATCH`/`DELETE`, middleware verifies that `Origin` host matches `Host`/`X-Forwarded-Host`, OR that the request carries the non-simple header `X-Requested-With` (forcing a CORS preflight for cross-origin callers).
39. **Why does the app support BOTH `HttpOnly` cookies AND `Bearer` headers (`localStorage`)?**
    Embedded iframe previews sometimes restrict third-party cookies depending on browser privacy settings (`SameSite=None; Partitioned`); dual support keeps auth reliable both in same-origin browsers and strict iframe contexts.
40. **How does `scoreAttempt` handle `multiple_select` partial credit vs. strict scoring vs. negative marking?**
    When `partialCredit` is true, each correctly chosen option adds `marks / correctSet.size` and each wrongly chosen option subtracts `marks / correctSet.size` (clamped at `0` unless `negativeMarking` applies `-negativeMarks`). When false, full marks require an exact set match.
41. **How does `scoreAttempt` grade `numeric` and `formula` questions deterministically?**
    `numeric` parses both expected (`{ value, tolerance }`) and submitted float values and checks `Math.abs(sub - val) <= tol`. `formula` strips whitespace and compares normalized lowercase strings against accepted variants.
42. **How does `scoreAttempt` grade `ordering` and `matching` questions?**
    `ordering` compares submitted array elements position-by-position against the expected sequence, supporting optional positional partial credit. `matching` compares each `prompt -> match` entry case-insensitively and proportionally awards marks if `partialCredit` is enabled.
43. **Why does `computeClassicalTestTheory` warn when `sampleSize < 10` and return `kr20Reliability: null` when `n < 5`?**
    Upper/lower 27% discrimination and KR-20 variance ratios are statistically noisy on tiny cohorts; exposing `sufficientForCalibration: false` and `statisticalNotice` prevents instructors from prematurely deleting good questions based on 2 responses.
44. **How is the Discrimination Index calculated in `psychometrics.ts`?**
    Attempts are sorted descending by percentage; the top `round(n * 0.27)` form the upper group and bottom `round(n * 0.27)` form the lower group. `D = (upperCorrect / upperSize) - (lowerCorrect / lowerSize)`.
45. **How does Bayesian Knowledge Tracing (`updateBayesianKnowledgeMastery`) update topic mastery?**
    Starting from prior $P(L_0) = 0.3$, each evaluation updates $P(L \mid \text{obs})$ using slip $P(S)=0.1$ and guess $P(G)=0.2$, then applies learning transition $P(L_{t}) = P(L \mid \text{obs}) + (1 - P(L \mid \text{obs})) \cdot P(T)$ with $P(T)=0.15$, clamped to `[0.01, 0.99]`.
46. **How does `POST /api/intelligence/adaptive-practice` work end-to-end?**
    It estimates learner proficiency $\theta \in [-2, +2]$ from recent accuracy (`(avgPct - 55) / 25`), collects already-mastered question IDs for exposure control, iteratively invokes `selectNextAdaptiveQuestion(pool, excluded, probeTheta)` across 6 slots spanning `theta ± 0.35`, and saves a private calibrated quiz.
47. **What happens if a learner has already mastered every published question when launching Adaptive Practice?**
    The loop falls back to excluding only `sessionIds` (questions already picked for the current sprint) so it still builds a non-empty practice set without duplicating items inside the same quiz.
48. **How does `KnowledgeGraphPanel.tsx` render topic clusters and mastery state?**
    `GET /api/intelligence/knowledge-graph` aggregates published questions by topic with user BKT mastery; the panel uses D3 `forceSimulation` (`forceLink`, `forceManyBody`, `forceCenter`, `forceCollide`) to position interactive nodes colored by mastery tier.
49. **Why do D3 charts in `IntelligenceHub.tsx` use `currentColor` and `rgba(148, 163, 184, 0.35)`?**
    So SVG axis labels automatically inherit Tailwind's `text-slate-600 dark:text-slate-400` contrast in both light and dark modes instead of looking washed out in light mode.
50. **How does `QuizStudio.tsx` support full CRUD on questions inside an assessment?**
    Users can Create (`POST /quizzes/:id/questions`), Read (`GET /quizzes/:id`), Edit inline (`editingQuestionId` -> `PUT /questions/:id`), Reorder (`POST /quizzes/:id/reorder`), Duplicate, and Delete (`DELETE /questions/:id`).
51. **Why did `GovernanceCenter.tsx` need a `useEffect` syncing `assignQuizId`?**
    On initial mount, `quizzes` may still be `[]` while `/api/quizzes` is loading, leaving `useState(quizzes[0]?.id || '')` stuck as `''`. Without syncing on `quizzes` change, the `<select>` visually shows option 0 while React state submits an empty `quizId`.
52. **Why do `/favorite`, `/reviews`, `/report`, and `/instructor/assign` check quiz existence before writing?**
    With `PRAGMA foreign_keys = ON`, inserting a nonexistent `quiz_id` throws an unhandled SQLite `SQLITE_CONSTRAINT_FOREIGNKEY` error (`500`). Explicit existence checks return a clean `404`.
53. **How does `safeUrl` prevent `javascript:` XSS in attached media or resources?**
    `new URL(raw)` parses the input and rejects any protocol other than `'http:'` or `'https:'` both on backend storage (`server/routes.ts`) and frontend rendering (`src/utils/api.ts`).
54. **How does `QuizEngine.tsx` prevent users from using Nexus Mind AI to cheat mid-exam?**
    `POST /api/ai/explain` queries `attempts` for an `in_progress` attempt on `q.quiz_id` for `req.user.id` and returns `403` until the attempt is submitted.
55. **How does `server/arenaWs.ts` prevent participants from forging scores or starting another host's game?**
    All state lives in server `InternalRoom` maps. `room:start` and `room:next` verify `room.hostUserId === clientUserId`, and `room:answer` grades via `evaluateQuestionResponse` on the server before broadcasting scores.
56. **How does `arenaWs.ts` prevent duplicate scoring in a single live round?**
    `room.answeredThisRound.has(clientUserId)` short-circuits any second `room:answer` message for the current `currentQuestionIndex`.
57. **How is speed + streak scoring computed in Live Arena?**
    Correct answers earn `Math.round(earnedMarks * 100) + speedBonus + streakBonus`, where `speedBonus` scales linearly up to `50` based on `remainingMs / 25000` and `streakBonus` adds `min(40, (streak - 1) * 10)`.
58. **Why does `evaluateSafeArithmetic` in `psychometrics.ts` use a custom recursive-descent parser?**
    Using `eval()` or `new Function()` on strings extracted from prompts would create an arbitrary code execution risk. The parser strictly accepts `[0-9+\-*/().]` up to 80 chars and rejects division by zero.
59. **How does `KnowledgeGlobe3D.tsx` handle software-WebGL containers without GPU acceleration?**
    It limits device pixel ratio, uses low-poly geometry, supports reduced-motion pause, and handles render timing safely so headless Chromium/SwiftShader doesn't lock the main thread.
60. **What does the rate limiter in `server/auth.ts` track and what is its scope?**
    A sliding-window timestamp array per `keyPrefix:ip` in process memory (`auth`: 20-25/min, `submit`: 30/min, `ai`: 12-20/min).

---

## Part 3: 20 Advanced Interview Questions (Deep Architecture & Trade-offs)

61. **Why is `server/arenaWs.ts` vulnerable to horizontal scaling limits today, and how would you migrate it?**
    `rooms` and `timerHandle` live in single-process memory. Scaling across instances requires sticky WebSocket routing or externalizing room state + timers into Redis (`HSET` + keyspace/delayed-job queues + Redis Pub/Sub fan-out).
62. **Walk through the exact race condition if a student's timer expires at the same instant they click Submit.**
    `/submit` checks `attempt.status !== 'in_progress'` synchronously in SQLite's single-writer transaction (`better-sqlite3` APIs are synchronous), serializing competing submit calls so the first finalizes and the second receives `{ alreadySubmitted: true }`.
63. **Why did `server/db.ts` convert JSON array fields (`options_json`, `answers_json`, `analysis_json`) to `TEXT` columns instead of normalizing every option into child tables?**
    Question schemas vary wildly across 15 formats (tolerance ranges, key-value matching maps, ordered arrays). Storing polymorphic response structures as validated JSON keeps schema migrations minimal while keeping relational joins for `quizzes`, `questions`, `attempts`, and `certificates`.
64. **What are the trade-offs of `better-sqlite3` synchronous execution in an Express event loop?**
    Synchronous C++ calls block the Node event loop during execution; in SQLite WAL mode, indexed queries complete in microseconds, avoiding async Promise microtask overhead, but heavy multi-second analytical scans on millions of rows would eventually require worker threads or PostgreSQL connection pooling.
65. **Explain the dual-token CSRF defense (`Origin` + `X-Requested-With`)—where could it fail if misconfigured?**
    If a reverse proxy strips `Origin` or mis-sets `Host` vs `X-Forwarded-Host`, legitimate cookie requests without `X-Requested-With` could get `403`. Requiring `X-Requested-With` on our own `apiFetch` client guarantees preflight verification even behind odd proxies.
66. **Why does QTI XML export use `escapeXml` and sanitize filenames with `[^a-zA-Z0-9_-]`?**
    Prevents XML injection / malformed XML from user-authored question stems containing `<`, `&`, or `"`, and prevents `Content-Disposition` header injection via path/quote characters in quiz IDs.
67. **How does `createArenaRoom` enforce privacy when a host tries to launch an Arena game?**
    `loadQuizQuestions` checks `is_published = 1 AND moderation_status = 'approved'` AND rejects `visibility === 'private'` unless `quiz.creator_id === requesterId || isAdmin`.
68. **Why does `verifyQuestionDraftWithAi` NOT mutate the author's answer key when Gemini disagrees?**
    LLMs can hallucinate edge-case interpretations. Returning an advisory `aiAudits` banner preserves human-in-the-loop accountability while flagging potential mistakes or arithmetic mismatches.
69. **How would you upgrade `computeClassicalTestTheory` to 2-Parameter Logistic (2PL) Item Response Theory?**
    Given $\ge 100$ responses per item, run marginal maximum likelihood (EM algorithm) to fit item discrimination $a_i$ and difficulty $b_i$, then compute Fisher information $I_i(\theta) = a_i^2 P_i(\theta)(1 - P_i(\theta))$ for CAT selection instead of discrete `beginner`/`intermediate`/`advanced` difficulty matching.
70. **In `arenaWs.ts`, what happens if a host disconnects mid-match?**
    Currently `sockets.delete(ws)` marks the host `connected = false` while preserving `hostUserId` so they can reconnect with the same session cookie/token. A future enhancement could add a 2-minute host-reclaim timeout or co-host transfer.
71. **Why do WebSocket messages in `arenaWs.ts` reject payloads > 64KB and non-plain objects?**
    Protects server memory against oversized frame bombs and prevents prototype-confusion / array-vs-object crashes before accessing `msg.type` or `msg.answer`.
72. **How does `server/api.test.ts` avoid polluting the developer database (`data/quizverse.db`)?**
    It sets `process.env.DB_PATH` to a unique `os.tmpdir()` filename **before** dynamically awaiting `./db`, ensuring `Database(dbPath)` binds to the temp file, and cleans up `.db`, `.db-wal`, and `.db-shm` in `after()`.
73. **What causes KR-20 reliability to sometimes read negative in small samples?**
    In $\text{KR-20} = \frac{k}{k-1}\left(1 - \frac{\sum p_i q_i}{\sigma_X^2}\right)$, when items negatively correlate (small sample or miskeyed items), $\sum p_i q_i > \sigma_X^2$. The code clamps output to `[-1, 1]` and sets `kr20Reliability: null` when `n < 5` or `totalVar === 0`.
74. **Why is `express.json({ limit: '2mb' })` configured in `server.ts`?**
    Large study-material pastes for AI question generation can reach ~12KB–100KB, while an unbounded body limit invites memory-exhaustion DoS.
75. **How does `QuizEngine.tsx` prevent stale closures in the 1-second `setInterval` auto-submit timer?**
    It keeps `answersRef.current = answers` updated on every render and reads `answersRef.current` inside `handleFinalSubmit`, so auto-submit on timeout sends the latest typed answers without recreating the interval every keystroke.
76. **Why does `parseOptionalIsoDate` validate schedule timestamps on both `POST /quizzes` and `PUT /quizzes/:id`?**
    Storing arbitrary malformed strings in `available_from`/`available_until` causes `new Date(str).getTime()` to return `NaN`, silently bypassing availability window checks (`NaN > nowMs` is `false`).
77. **Why does `/api/analytics/me` filter `status IN ('submitted', 'expired')` instead of `status = 'submitted'`?**
    Timed exams that auto-submit at deadline get `status = 'expired'`. Filtering only `'submitted'` would erase timed-out student scores from their analytics and intelligence charts.
78. **How are `in_progress` attempts prevented from skewing `avgScore` or `attemptCount` on Explore cards?**
    All aggregate subqueries in `GET /api/quizzes`, `GET /api/overview`, and `GET /api/quizzes/:id/quality` explicitly restrict `a.status IN ('submitted', 'expired')`.
79. **Why does `server.ts` attach `X-Request-Id` and structured JSON logs only on `/api`?**
    Static Vite module/asset requests would flood logs with hundreds of JS/CSS chunks; logging `/api` with duration and status gives clean operational signal without leaking cookies, tokens, or request bodies.
80. **What is the biggest security boundary for user-supplied URLs and how is it enforced?**
    Stored XSS via `javascript:` or `data:text/html` links in media URLs or resource links—enforced via `new URL()` protocol allowlisting (`http:`/`https:`) on write (`safeUrl`) and render (`sanitizeExternalUrl`).

---

## Part 4: Architecture, Database, API, Security, Debugging & Coding Challenges

### A. System Architecture Scenario
> *You need to scale QuizVerse Nexus from 500 concurrent users on 1 VM to 50,000 concurrent users across 10 regions.*
- **Bottlenecks today**: SQLite single-writer disk lock, in-memory `rooms` map in `arenaWs.ts`, and in-memory IP `rateLimit` buckets in `auth.ts`.
- **Target migration**:
  1. Swap `better-sqlite3` queries behind a repository layer to managed PostgreSQL (read replicas for catalog/analytics, primary for attempts/submissions).
  2. Move `rateLimit` and `sessions` hot lookups to Redis.
  3. Externalize `arenaWs.ts` room state to Redis + Pub/Sub so any WebSocket node can broadcast round updates.

### B. Database Design Challenge
> *Design support for scheduled proctored cohorts with per-organization question banks.*
- Add `cohorts(id, org_id, name, starts_at, ends_at)` and `cohort_members(cohort_id, user_id)`.
- Scope `quizzes.org_id` + `visibility = 'classroom'` + `cohort_id` checks inside `POST /api/attempts/start` and `GET /api/bank/questions`.

### C. API Design Challenge
> *Add batch grading feedback overrides for `long_answer` questions without violating immutability of auto-scored items.*
- `PATCH /api/instructor/attempts/:attemptId/grade` (`requireRole('instructor', 'admin')` + ownership check `quiz.creator_id === req.user.id`): accepts `[{ questionId, awardedMarks, feedback }]`, recomputes `earned_marks`, `percentage`, `passed` inside a transaction, logs `instructor.manual_grade` in `audit_logs`, and issues notification + certificate if newly passing.

### D. Security Audit Scenario
> *A penetration tester reports an IDOR vulnerability on a draft quiz endpoint.*
- Check `quiz.creatorId === req.user.id || req.user.role === 'admin'` (never trust role name `'instructor'` alone for another user's private/unpublished content). Verify `mapQuestionRow(qr, isOwnerOrAdmin)` never leaks `correctAnswer` to non-owners.

### E. Debugging Scenarios
1. **Symptom**: Clicking Assign in `GovernanceCenter` fails with `400 Valid quiz and student email are required` even though the dropdown visibly displays a quiz title.
   - **Root Cause**: `useState(quizzes[0]?.id || '')` ran before `quizzes` finished fetching asynchronously. Fix: `useEffect` syncing `assignQuizId` when `quizzes` populates.
2. **Symptom**: Unknown `/api/foo` returns HTTP `200` with `<!doctype html>...`.
   - **Root Cause**: Vite/static fallback middleware caught `/api/foo` because Express had no `/api` terminal 404 middleware before Vite. Fix: `app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }))`.

### F. Live Coding Challenges
1. Implement `computeKr20` from raw 0/1 item response vectors and test edge cases (`n = 0`, zero variance, 1 question).
2. Write a token-bucket rate limiter backed by a shared Map with periodic stale-entry pruning so memory stays bounded.

---

## Part 5: Oral Walkthroughs & Demo Checklist

### 60-Second Project Pitch
> "QuizVerse Nexus is a full-stack digital assessment and learning intelligence platform I engineered with React 19, TypeScript, Express, WebSockets, SQLite, D3.js, and Three.js. Instead of trusting the browser for quiz grading, all timing, attempt recovery, and 15-format scoring run authoritatively on the server behind dual cookie/Bearer auth and strict role checks. On top of core exam authoring and taking, it includes a real-time WebSocket multiplayer arena, Classical Test Theory item calibration with QTI XML export, Bayesian Knowledge Tracing across an interactive D3 knowledge graph, adaptive item selection calibrated around learner $\theta$, and optional server-side Gemini AI question drafting and auditing."

### 3-Minute Technical Architecture Narrative
1. **Data Integrity & Auth (45s)**: Explain SQLite WAL + foreign keys, scrypt password hashing, dual cookie/Bearer sessions, Origin/custom-header CSRF guard, and why answer keys are stripped at query-mapping time unless the caller is the quiz owner or admin.
2. **Authoritative Quiz & Arena Engines (60s)**: Walk through `POST /attempts/start` (crash recovery + server `expires_at`), transactional `POST /attempts/:id/submit` (15-type deterministic scorer + XP anti-farming + `QVN-*` certificate issuance), and `server/arenaWs.ts` (host-gated round state machine + speed/streak scoring).
3. **Educational Intelligence & Testing (75s)**: Cover `psychometrics.ts` (CTT $p$-value, upper/lower 27% discrimination, KR-20 with $N \ge 10$ guard, BKT mastery updates, adaptive $\theta$ selection, safe arithmetic parser without `eval`), D3/Three.js visualizations, and the automated `node:test` unit + HTTP/WS integration suite.

### Honest Explanation of AI Tooling Usage
- Server-side `@google/genai` (`gemini-4-hydrogen`) is isolated strictly in `server/aiService.ts` and invoked only when `GEMINI_API_KEY` is configured.
- Generated drafts are never published automatically: every draft goes through deterministic validation (`validateAiDraftQuestion`), optional arithmetic checking (`evaluateSafeArithmetic`), and explicit human approval (`Approve & Add to Quiz`) in `QuizStudio.tsx`.
- During active exam attempts, Nexus Mind (`/api/ai/explain`) locks out the student (`403`) to preserve assessment integrity.

### Live Demo Flow Checklist
1. Open Command Center (`http://localhost:3000`) -> toggle Light/Dark mode and inspect 3D Knowledge Globe.
2. Navigate to **Explore**, filter by category/difficulty, bookmark an assessment.
3. Register/Sign in -> open **Studio**, create an assessment with `maxAttempts`, add `multiple_select` & `ordering` questions, edit a question, and publish.
4. Take the assessment in **QuizEngine** (show auto-save + timer + navigator), submit, and inspect **AttemptResults** + certificate code.
5. Open **Intelligence**, verify accuracy trend, D3 topic mastery, Knowledge Graph, **Launch Adaptive Practice**, and verify the certificate ID.
6. Open **Arena** in two tabs/windows: host creates a room, second player joins via 6-char code, host starts round, both answer and see live leaderboard sync.
7. Open **Account & Governance**, verify profile preferences, assignments, admin claim/dashboard (if demoing admin), and GDPR JSON export.
