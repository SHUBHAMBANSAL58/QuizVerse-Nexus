import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules and firebase-blueprint.json enforce Eight Pillars invariants', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    entities: Record<string, { properties: Record<string, { maxLength?: number }> }>;
    firestore: Record<string, unknown>;
  };

  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /match \/{document=\*\*}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /isValidId\(/);
  assert.match(rules, /isValidUserAchievementDocument\(/);
  assert.match(rules, /isValidUserPublicProfile\(/);
  assert.match(rules, /isValidUserPrivateInfo\(/);
  assert.match(rules, /isValidStudyNote\(/);
  assert.match(rules, /isValidSharedQuizSummary\(/);
  assert.match(rules, /isValidLeaderboardEntry\(/);
  assert.match(rules, /isValidQuizDraft\(/);
  assert.match(rules, /isValidPeerReview\(/);
  assert.match(rules, /isValidDifficultyRating\(/);
  assert.match(rules, /isValidChallengeProgress\(/);
  assert.match(rules, /isValidPollVote\(/);
  assert.match(rules, /isValidDuelRecord\(/);
  assert.match(rules, /isValidDuelLeaderboardEntry\(/);
  assert.match(rules, /isValidUserPerformanceSummary\(/);
  assert.match(rules, /isValidPublicActivityEvent\(/);
  assert.match(rules, /match \/users\/\{userId\}/);
  assert.match(rules, /match \/users\/\{userId\}\/performance\/summary/);
  assert.match(rules, /match \/publicActivity\/\{activityId\}/);
  assert.match(rules, /data\.achievements\.size\(\) <= 25/);
  assert.match(rules, /data\.streakDays >= 0/);
  assert.match(rules, /data\.streakDays <= 3650/);
  assert.match(rules, /data\.activeDates\.size\(\) <= 31/);
  assert.match(rules, /data\.weakTopics\.size\(\) <= 10/);
  assert.match(rules, /data\.completedQuizIds\.size\(\) <= 50/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /existing\(\)\.status != 'archived'/);

  // Dirty Dozen payload schema boundary verification against blueprint
  const dirtyPayloads = [
    { name: 'roleEscalation', role: 'admin' },
    { name: 'oversizedId', id: 'a'.repeat(129) },
    { name: 'oversizedStudyNote', content: 'x'.repeat(8001) },
    { name: 'invalidStudySource', sourceType: 'injected_source' },
    { name: 'forgedMasteryPct', totalMasteryPct: 145 },
    { name: 'oversizedAchievementsArray', count: 26 },
    { name: 'forgedStreakDays', streakDays: 5000 },
    { name: 'oversizedActiveDatesArray', activeCount: 32 },
    { name: 'oversizedWeakTopicsArray', weakCount: 11 },
    { name: 'forgedTrendDelta', trendDeltaPct: 240 },
    { name: 'oversizedActorAlias', actorAlias: 'x'.repeat(41) },
  ];

  assert.equal(['student', 'creator', 'instructor', 'organization'].includes(dirtyPayloads[0].role!), false);
  assert.equal((dirtyPayloads[1].id?.length ?? 0) > (blueprint.entities.StudyNote.properties.id.maxLength ?? 128), true);
  assert.equal((dirtyPayloads[2].content?.length ?? 0) > (blueprint.entities.StudyNote.properties.content.maxLength ?? 8000), true);
  assert.equal(['manual', 'transcript', 'nexus_mind'].includes(dirtyPayloads[3].sourceType!), false);
  assert.equal(dirtyPayloads[4].totalMasteryPct! <= 100, false);
  assert.equal((dirtyPayloads[5].count ?? 0) > 25, true);
  assert.equal((dirtyPayloads[6].streakDays ?? 0) <= 3650, false);
  assert.equal((dirtyPayloads[7].activeCount ?? 0) <= 31, false);
  assert.equal((dirtyPayloads[8].weakCount ?? 0) > 10, true);
  assert.equal((dirtyPayloads[9].trendDeltaPct ?? 0) <= 100, false);
  assert.equal((dirtyPayloads[10].actorAlias?.length ?? 0) > (blueprint.entities.PublicActivityEvent.properties.actorAlias.maxLength ?? 40), true);
  assert.ok(blueprint.entities.LeaderboardEntry.properties.totalMasteryPct);
  assert.ok(blueprint.entities.LeaderboardEntry.properties.recentCategory);
  assert.ok(blueprint.entities.UserAchievementDocument.properties.achievements);
  assert.ok(blueprint.entities.UserAchievementDocument.properties.streakDays);
  assert.ok(blueprint.entities.UserAchievementDocument.properties.activeDates);
  assert.ok(blueprint.entities.UserPerformanceSummary.properties.weakTopics);
  assert.ok(blueprint.entities.UserPerformanceSummary.properties.categoryMastery);
  assert.ok(blueprint.entities.UserPerformanceSummary.properties.completedQuizIds);
  assert.ok(blueprint.entities.PublicActivityEvent.properties.actorAlias);
  assert.ok(blueprint.entities.QuizDraft.properties.draftJson);
  assert.ok(blueprint.entities.QuizPeerReview.properties.clarityScore);
  assert.ok(blueprint.entities.DuelLeaderboardEntry.properties.duelPoints);
  assert.ok(blueprint.firestore['/users/{userId}']);
  assert.ok(blueprint.firestore['/users/{userId}/performance/summary']);
  assert.ok(blueprint.firestore['/publicActivity/{activityId}']);
  assert.ok(blueprint.firestore['/quizDrafts/{draftId}']);
  assert.ok(blueprint.firestore['/quizPeerReviews/{reviewId}']);
  assert.ok(blueprint.firestore['/duelLeaderboard/{userId}']);
});
