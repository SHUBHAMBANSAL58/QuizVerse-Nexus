import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { cloudAttempts, cloudQuizzes, users } from './schema.ts';

export async function getOrCreateCloudUser(uid: string, email: string, displayName: string, role = 'student') {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName,
        role,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Cloud SQL getOrCreateCloudUser failed:', error);
    throw new Error('Failed to synchronize user profile with Cloud SQL.', { cause: error });
  }
}

export async function upsertCloudQuiz(params: {
  externalQuizId: string;
  ownerUid: string;
  title: string;
  category: string;
  difficulty: string;
  questionCount: number;
  isPublished: boolean;
}) {
  try {
    const result = await db
      .insert(cloudQuizzes)
      .values({
        externalQuizId: params.externalQuizId,
        ownerUid: params.ownerUid,
        title: params.title,
        category: params.category,
        difficulty: params.difficulty,
        questionCount: params.questionCount,
        isPublished: params.isPublished,
      })
      .onConflictDoUpdate({
        target: cloudQuizzes.externalQuizId,
        set: {
          title: params.title,
          category: params.category,
          difficulty: params.difficulty,
          questionCount: params.questionCount,
          isPublished: params.isPublished,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Cloud SQL upsertCloudQuiz failed:', error);
    throw new Error('Failed to synchronize quiz record with Cloud SQL.', { cause: error });
  }
}

export async function recordCloudAttempt(params: {
  externalAttemptId: string;
  userUid: string;
  quizId: string;
  quizTitle: string;
  percentage: number;
  passed: boolean;
  earnedMarks: number;
  totalMarks: number;
  xpBonus: number;
}) {
  try {
    const inserted = await db
      .insert(cloudAttempts)
      .values({
        externalAttemptId: params.externalAttemptId,
        userUid: params.userUid,
        quizId: params.quizId,
        quizTitle: params.quizTitle,
        percentage: params.percentage,
        passed: params.passed,
        earnedMarks: params.earnedMarks,
        totalMarks: params.totalMarks,
      })
      .onConflictDoNothing({ target: cloudAttempts.externalAttemptId })
      .returning();

    if (inserted.length > 0 && params.xpBonus > 0) {
      const [current] = await db.select().from(users).where(eq(users.uid, params.userUid));
      if (current) {
        await db
          .update(users)
          .set({ xp: current.xp + params.xpBonus, updatedAt: new Date() })
          .where(eq(users.uid, params.userUid));
      }
    }

    return inserted[0] ?? null;
  } catch (error) {
    console.error('Cloud SQL recordCloudAttempt failed:', error);
    throw new Error('Failed to record attempt in Cloud SQL.', { cause: error });
  }
}

export async function getCloudUserOverview(uid: string) {
  try {
    const [profile] = await db.select().from(users).where(eq(users.uid, uid));
    const recentAttempts = await db
      .select()
      .from(cloudAttempts)
      .where(eq(cloudAttempts.userUid, uid))
      .orderBy(desc(cloudAttempts.submittedAt))
      .limit(20);

    return {
      profile: profile ?? null,
      attempts: recentAttempts,
    };
  } catch (error) {
    console.error('Cloud SQL getCloudUserOverview failed:', error);
    throw new Error('Failed to query Cloud SQL learner overview.', { cause: error });
  }
}
