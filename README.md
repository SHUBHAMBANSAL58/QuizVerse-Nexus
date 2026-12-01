# QuizVerse Nexus

**Create. Challenge. Compete. Master.**

QuizVerse Nexus is a full-stack digital assessment, real-time multiplayer quiz arena, and educational analytics platform built with React 19, TypeScript, Express, WebSockets, SQLite, D3.js, Three.js, and server-side Gemini AI integration.

---

## Key Capabilities

- **Assessment Authoring & 15 Question Formats**: Multiple choice, multiple select (with optional partial credit and negative marking), true/false, fill-in-the-blank, short answer, rubric-checked long answer, numeric with tolerance, matching pairs, sequence ordering, math formulas, code output, image, audio, video, and scenario questions.
- **Server-Authoritative Examination Engine**: Timed attempts synchronized to server expiration timestamps, auto-save answer persistence, crash/refresh recovery, randomized question/option ordering, attempt caps, and post-submission policy enforcement (`immediate_with_answers`, `score_only`, `after_review`).
- **Live Multiplayer Arena (`/ws/arena`) & Private Peer Study Rooms (`/ws/peer-study`)**: Authoritative WebSocket multiplayer quiz rooms and temporary passcode-protected private peer study rooms (`PeerStudyHub`) with TTL countdown, shared notes/links/references, live collaborative annotations, and focus lock.
- **NEXUS PRIME — TITAN PROTOCOL ∞ (`/prime`)**: Stateful AI intelligence operating layer (`IDLE -> LISTENING -> UNDERSTANDING -> PLANNING -> APPROVAL_REQUIRED -> EXECUTING -> VERIFYING -> COMPLETED`) with multi-step goal decomposition, 11-role Swarm registry, TITAN Truth Engine deterministic verification, 3D Holodeck & Memory Palace, Skill Forge, Command Mesh connectors, and least-privilege permissions.
- **OMNIVERSE ASCENSION ∞ (`/omniverse`) & Scientific Computing (`/research`)**: Procedural 3D educational worlds, `RealityCompiler` validated declarative JSON-to-3D scene compiler, robotics kinematics/digital twins, `ScientificComputingStudio` isolated Pyodide Python notebook with safe SVG plotting, and Classical Test Theory (`KR-20`) / 2PL IRT (`N >= 15`) psychometrics.
- **Nexus Labs & Flashcard System (`/labs`)**: Interactive Science, Math & CS simulations, isolated programming sandbox, and `FlashcardSystem` synced with study notes for 3D-flip active recall practice.
- **Psychometric Calibration & Learning Intelligence**: Bayesian Knowledge Tracing (BKT), D3 Concept Knowledge Graph, Smart Revision & Adaptive Practice, QTI XML / xAPI exports, and verifiable `QVN-XXXXXXXX` certificates.
- **Governance & Privacy**: Scrypt-hashed passwords, HTTP-only session cookies + Bearer tokens + Firebase Auth exchange, CSRF origin/header enforcement, strict RBAC (`student`, `creator`, `instructor`, `organization`, `admin`), audit logs, classroom assignments, and GDPR-style JSON export & account deletion.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend UI | React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Motion |
| Visualizations & 3D | D3.js (charts & knowledge graph), Three.js (Knowledge Globe, Holodeck, Omniverse 3D), Pyodide Web Worker |
| Backend API | Node.js, Express 4, `ws` WebSocket Server (`arena`, `live-tutor`, `voice`, `peer-study`), `tsx` |
| Database | SQLite via `better-sqlite3` (WAL mode, foreign keys enforced) + Firestore optional client sync |
| AI Integration | `@google/genai` (server-side only via `/api/ai/*` and `/api/nexus-prime/*`) |
| Testing | Node built-in test runner (`node:test` + `node:assert/strict`) |

---

## Architecture Overview

```
Browser (React 19 SPA + D3 + Three.js + Pyodide Worker)
   │
   ├── HTTPS / JSON REST (/api/*) ──► Express Router (server/routes.ts & server/routes/*)
   │                                      ├── Auth & CSRF (server/auth.ts)
   │                                      ├── Scoring, BKT/CTT, TITAN & RealityCompiler (src/lib/*)
   │                                      ├── Gemini AI Proxy & NEXUS PRIME (server/nexusPrime/*)
   │                                      └── SQLite WAL DB (server/db.ts)
   │
   └── WebSockets (/ws/*) ───────────► Arena, Live Tutor, Voice, Peer Study Hubs (server/*Ws.ts)
```

---

## Folder Structure

```
.
├── server.ts                  # Express + Vite middleware + WS bootstrap + error handling
├── server/
│   ├── db.ts                  # SQLite schema, indexes, and initial quiz catalog seed
│   ├── auth.ts                # Scrypt hashing, sessions, cookies, CSRF guard, RBAC, audit logs
│   ├── routes.ts              # Core REST API endpoints (/api/health, /quizzes, /attempts, /ai, /admin)
│   ├── routes/                # Modular routers (nexusPrime, omniverse, peerStudy, flashcards, research, etc.)
│   ├── nexusPrime/            # TITAN orchestrator, permissions, toolExecutor, voiceWs, titanServices
│   ├── peerStudyWs.ts         # Private temporary WebSocket collaboration hub
│   ├── arenaWs.ts             # WebSocket live multiplayer room state machine
│   └── *.test.ts              # End-to-end HTTP API & WebSocket integration test suites
├── src/
│   ├── App.tsx                # Root shell, ErrorBoundary, theme/session reconciliation, route & 404 handling
│   ├── lib/                   # Pure business logic & unit tests (*.test.ts): scoring, BKT/CTT, TITAN, RealityCompiler, PeerStudy, Flashcards
│   ├── components/            # Modular UI views (CommandCenter, Explore, Studio, NexusPrime, Omniverse, Labs, PeerStudyHub, Research, etc.)
│   ├── types/quiz.ts          # Shared frontend/backend TypeScript interfaces
│   └── utils/api.ts           # Fetch wrapper with token storage, CSRF header, 401 session sync, and URL sanitizer
└── docs/
    ├── LEARNING_GUIDE.md      # Codebase walkthrough & hands-on engineering exercises
    ├── INTERVIEW_PREP.md      # 80 interview Q&As + architecture/debugging/coding challenges
    └── PRD_AND_ARCHITECTURE.md# Product requirements, ADRs, failure contracts & release checklist
```

---

## Environment Variables

Defined in `.env.example` (do not commit secrets):

- `GEMINI_API_KEY` — Optional at boot; required at runtime to use `/api/ai/generate-questions`, `/api/ai/explain`, and `/api/ai/verify-question`. When absent, AI endpoints cleanly return HTTP `503`.
- `APP_URL` — Hosting URL used for self-referential links.
- `ADMIN_PASSCODE` — Optional environment override for administrator elevation. When omitted, the first user can claim admin access via `/api/admin/claim` (`minimum 8 characters`), after which the salted scrypt hash is stored in `system_settings`.
- `DB_PATH` — Optional SQLite database file path override (defaults to `data/quizverse.db`).
- `PORT` — HTTP server port (defaults to `3000`).

---

## Setup, Test, Build, and Deployment

```bash
# 1. Install dependencies
npm install

# 2. Run development server (Express API + Vite middleware + WS on port 3000)
npm run dev

# 3. Type-check and security rules lint
npm run lint
npx eslint firestore.rules

# 4. Run pure logic unit tests + full HTTP/WebSocket API integration tests
npx --yes tsx --test --test-concurrency=1 src/lib/*.test.ts src/utils/*.test.ts
npx --yes tsx --test --test-concurrency=1 server/*.test.ts

# 5. Build production frontend bundle and start production server
npm run build
npm start
```

---

## Known Limitations

- **Live AI Features**: Question generation, independent AI verification, and Nexus Mind explanations require a valid `GEMINI_API_KEY` environment secret; without it, those routes return an explicit `503` diagnostic message rather than fabricated placeholder outputs.
- **Single-Node Arena State**: Live multiplayer Arena rooms are held in Node.js process memory (`server/arenaWs.ts`). Horizontal multi-instance scaling would require moving room state to Redis pub/sub.
- **Single-File SQLite Storage**: `better-sqlite3` runs locally on disk (`data/quizverse.db`). High-concurrency multi-region deployments would migrate the relational schema to PostgreSQL.

---

## Repository Metadata Suggestions

- **Suggested GitHub Repo Name**: `quizverse-nexus`
- **Suggested Description**: Full-stack AI-assisted assessment platform with server-authoritative scoring, WebSocket multiplayer arena, D3/Three.js learning analytics, and Classical Test Theory psychometrics.
- **Topics**: `typescript`, `react`, `express`, `sqlite`, `websockets`, `d3js`, `threejs`, `edtech`, `psychometrics`, `gemini-api`
- **Conventional Commit Strategy**: Use prefixes `feat:`, `fix:`, `security:`, `test:`, `docs:`, and `chore:` (e.g., `feat(adaptive): add /api/intelligence/adaptive-practice and hub launcher`).
