# QuizVerse Nexus — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default Deny**: Any path not explicitly matched under `/databases/{database}/documents` is rejected (`allow read, write: if false`).
2. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Path Variable Hardening**: Single-document operations (`get`, `create`, `update`, `delete`) require `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
4. **PII Isolation**: `/users/{userId}/private/info` (email, locale, timezone) is readable and writable ONLY by the owning user (`request.auth.uid == userId`).
5. **Immutable Identity & Timestamps**: `uid`, `userId`, `ownerId`, and `createdAt` cannot be modified after document creation; `createdAt` and `updatedAt` are validated as bounded ISO strings or server timestamps (`request.time` / strict schema). Wait: Firestore client SDK writes often pass `serverTimestamp()` (`request.time`) OR ISO string timestamps; our rules enforce `request.time` via `serverTimestamp()` for temporal integrity!
6. **Shadow Field Rejection**: Every write requires `keys().hasAll(...)` and `keys().hasOnly(...)` on create, and `affectedKeys().hasOnly(...)` on update.
7. **Secure List Queries**: `allow list` on `/sharedQuizzes/{quizId}` explicitly enforces `resource.data.status == 'published' || (isSignedIn() && resource.data.ownerId == request.auth.uid)` and `allow list` on `/leaderboard/{userId}` explicitly enforces `resource.data.totalMasteryPct >= 0 && resource.data.totalMasteryPct <= 100` with zero `get()`/`exists()` lookups.
8. **Global Leaderboard Non-PII Isolation**: `/leaderboard/{userId}` stores only public display name, role, totalMasteryPct (`0..100`), completedAssessments (`>= 0`), xp (`>= 0`), uid, and server timestamp (`request.time`), writable only by the verified owner (`request.auth.uid == userId`).
9. **User Progress Document (`/users/{userId}`) Isolation & Array Bounds**: Stores `{ uid, displayName, earnedBadgeCount, badgeKeys, achievements, streakDays, bestStreakDays, lastActiveDate, activeDates, updatedAt }` with zero PII, readable (`get` only) and writable only by the owning user (`request.auth.uid == userId`), enforcing `badgeKeys.size() <= 25`, `achievements.size() <= 25`, `0 <= earnedBadgeCount <= 25`, `0 <= streakDays <= 3650`, `0 <= bestStreakDays <= 3650`, `lastActiveDate.size() <= 16`, `activeDates.size() <= 31`, and `updatedAt == request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: Creating `/sharedQuizzes/q1`, `/leaderboard/u1`, or `/users/u1` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: Creating `/users/u1/studyNotes/n1`, `/leaderboard/u1`, or `/users/u1` with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User `u1` creating `/users/u1/studyNotes/n1` with `userId: "u2"`, `/leaderboard/u2`, or `/users/u2` while signed in as `u1` -> `PERMISSION_DENIED`.
4. **Cross-Tenant Private PII & Achievement Read**: User `u2` reading `/users/u1/private/info` or `/users/u1` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: User `u1` creating `/users/u1/public/profile` with `isAdmin: true`, `/leaderboard/u1` with PII `email`, or `/users/u1` with `email` / `role` -> `PERMISSION_DENIED`.
6. **Role Escalation**: User `u1` setting `role: "admin"` on `/users/u1/public/profile` or `/leaderboard/u1` -> `PERMISSION_DENIED`.
7. **Path Poisoning (Oversized ID)**: Writing `/sharedQuizzes/<200-char-junk>` -> `PERMISSION_DENIED`.
8. **Payload Exhaustion & Out-of-Range Arrays/Scores**: Writing `StudyNote.content > 8000` chars, `LeaderboardEntry.totalMasteryPct > 100` / `< 0`, `UserAchievementDocument.achievements.size() > 25`, `streakDays > 3650` / `< 0`, or `activeDates.size() > 31` -> `PERMISSION_DENIED`.
9. **Immortal Owner Mutation**: User `u1` updating `/sharedQuizzes/q1` to change `ownerId` to `"u2"` -> `PERMISSION_DENIED`.
10. **Immortal CreatedAt Mutation**: User `u1` updating `/users/u1/studyNotes/n1` to backdate `createdAt` -> `PERMISSION_DENIED`.
11. **Terminal Archive Lock**: User `u1` modifying `/sharedQuizzes/q1` once `status == 'archived'` -> `PERMISSION_DENIED`.
12. **Unfiltered Draft Scraping (`list`)**: User `u2` listing `/sharedQuizzes` without filtering out `u1`'s `status == 'draft'` records, or listing `/users` -> `PERMISSION_DENIED`.
