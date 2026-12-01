import { relations } from 'drizzle-orm';
import { boolean, integer, pgTable, real, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Learner'),
  role: text('role').notNull().default('student'),
  xp: integer('xp').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const cloudQuizzes = pgTable('cloud_quizzes', {
  id: serial('id').primaryKey(),
  externalQuizId: text('external_quiz_id').notNull().unique(),
  ownerUid: text('owner_uid')
    .references(() => users.uid)
    .notNull(),
  title: text('title').notNull(),
  category: text('category').notNull().default('General'),
  difficulty: text('difficulty').notNull().default('intermediate'),
  questionCount: integer('question_count').notNull().default(0),
  isPublished: boolean('is_published').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

export const cloudAttempts = pgTable('cloud_attempts', {
  id: serial('id').primaryKey(),
  externalAttemptId: text('external_attempt_id').notNull().unique(),
  userUid: text('user_uid')
    .references(() => users.uid)
    .notNull(),
  quizId: text('quiz_id').notNull(),
  quizTitle: text('quiz_title').notNull(),
  percentage: real('percentage').notNull(),
  passed: boolean('passed').notNull().default(false),
  earnedMarks: real('earned_marks').notNull().default(0),
  totalMarks: real('total_marks').notNull().default(0),
  submittedAt: timestamp('submitted_at').defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  quizzes: many(cloudQuizzes),
  attempts: many(cloudAttempts),
}));

export const cloudQuizzesRelations = relations(cloudQuizzes, ({ one }) => ({
  owner: one(users, {
    fields: [cloudQuizzes.ownerUid],
    references: [users.uid],
  }),
}));

export const cloudAttemptsRelations = relations(cloudAttempts, ({ one }) => ({
  learner: one(users, {
    fields: [cloudAttempts.userUid],
    references: [users.uid],
  }),
}));
