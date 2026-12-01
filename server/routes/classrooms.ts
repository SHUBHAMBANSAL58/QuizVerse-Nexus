import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { db } from '../db';
import { logAudit, requireAuth, requireRole, type AuthedRequest } from '../auth';

function generateJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  const exists = db.prepare('SELECT id FROM classrooms WHERE join_code = ?').get(code);
  return exists ? generateJoinCode() : code;
}

export function createClassroomsRouter(): Router {
  const router = Router();

  router.get('/classrooms', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(`
        SELECT DISTINCT
          c.id,
          c.instructor_id as instructorId,
          u.name as instructorName,
          c.name,
          c.subject,
          c.join_code as joinCode,
          c.created_at as createdAt,
          COALESCE(cm.role, CASE WHEN c.instructor_id = ? THEN 'instructor' ELSE 'student' END) as role,
          (SELECT COUNT(*) FROM classroom_members m WHERE m.classroom_id = c.id) as memberCount,
          (SELECT COUNT(DISTINCT quiz_id) FROM assignments a WHERE a.classroom_id = c.id) as assignmentCount
        FROM classrooms c
        JOIN users u ON u.id = c.instructor_id
        LEFT JOIN classroom_members cm ON cm.classroom_id = c.id AND cm.user_id = ?
        WHERE c.instructor_id = ? OR cm.user_id = ?
        ORDER BY c.created_at DESC
        LIMIT 50
      `)
      .all(req.user!.id, req.user!.id, req.user!.id, req.user!.id);

    res.json({ classrooms: rows });
  });

  router.post(
    '/classrooms',
    requireRole('instructor', 'organization', 'admin'),
    (req: AuthedRequest, res: Response) => {
      const name = String(req.body?.name || '').trim().slice(0, 100);
      const subject = String(req.body?.subject || 'General').trim().slice(0, 60) || 'General';
      if (name.length < 3) {
        return res.status(400).json({ error: 'Classroom cohort name must be at least 3 characters.' });
      }

      const id = `cls-${crypto.randomUUID().slice(0, 12)}`;
      const joinCode = generateJoinCode();
      const now = new Date().toISOString();

      const tx = db.transaction(() => {
        db.prepare(`
          INSERT INTO classrooms (id, instructor_id, name, subject, join_code, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, req.user!.id, name, subject, joinCode, now);

        db.prepare(`
          INSERT INTO classroom_members (classroom_id, user_id, role, joined_at)
          VALUES (?, ?, 'instructor', ?)
        `).run(id, req.user!.id, now);
      });
      tx();

      logAudit(req.user!.id, 'classroom.create', 'classroom', id, { name, joinCode });
      res.status(201).json({
        classroom: {
          id,
          instructorId: req.user!.id,
          instructorName: req.user!.name,
          name,
          subject,
          joinCode,
          memberCount: 1,
          assignmentCount: 0,
          role: 'instructor',
          createdAt: now,
        },
      });
    },
  );

  router.post('/classrooms/join', requireAuth, (req: AuthedRequest, res: Response) => {
    const joinCode = String(req.body?.joinCode || '').trim().toUpperCase();
    if (!joinCode || joinCode.length < 4) {
      return res.status(400).json({ error: 'Enter a valid classroom join code.' });
    }

    const classroom = db
      .prepare('SELECT id, name, subject, instructor_id as instructorId FROM classrooms WHERE join_code = ?')
      .get(joinCode) as { id: string; name: string; subject: string; instructorId: string } | undefined;

    if (!classroom) {
      return res.status(404).json({ error: 'Classroom join code not found.' });
    }

    const now = new Date().toISOString();
    const role = classroom.instructorId === req.user!.id ? 'instructor' : 'student';
    db.prepare(`
      INSERT OR IGNORE INTO classroom_members (classroom_id, user_id, role, joined_at)
      VALUES (?, ?, ?, ?)
    `).run(classroom.id, req.user!.id, role, now);

    logAudit(req.user!.id, 'classroom.join', 'classroom', classroom.id, { joinCode });
    res.json({ ok: true, classroomId: classroom.id, name: classroom.name });
  });

  router.get('/classrooms/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const classroom = db
      .prepare(`
        SELECT c.id, c.instructor_id as instructorId, u.name as instructorName,
               c.name, c.subject, c.join_code as joinCode, c.created_at as createdAt,
               (SELECT COUNT(*) FROM classroom_members m WHERE m.classroom_id = c.id) as memberCount,
               (SELECT COUNT(DISTINCT quiz_id) FROM assignments a WHERE a.classroom_id = c.id) as assignmentCount
        FROM classrooms c
        JOIN users u ON u.id = c.instructor_id
        WHERE c.id = ?
      `)
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!classroom) {
      return res.status(404).json({ error: 'Classroom not found.' });
    }

    const membership = db
      .prepare('SELECT role FROM classroom_members WHERE classroom_id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as { role: 'instructor' | 'student' } | undefined;

    const isPrivileged =
      String(classroom.instructorId) === req.user!.id || req.user!.role === 'admin';

    if (!membership && !isPrivileged) {
      return res.status(403).json({ error: 'You are not enrolled in this classroom.' });
    }

    const members = db
      .prepare(`
        SELECT m.user_id as userId, u.name, u.email, m.role, m.joined_at as joinedAt
        FROM classroom_members m
        JOIN users u ON u.id = m.user_id
        WHERE m.classroom_id = ?
        ORDER BY CASE WHEN m.role = 'instructor' THEN 0 ELSE 1 END, m.joined_at ASC
      `)
      .all(req.params.id);

    const assignments = db
      .prepare(`
        SELECT MIN(a.id) as id, a.quiz_id as quizId, q.title as quizTitle,
               MAX(a.due_at) as dueAt, COUNT(*) as assignedCount, MAX(a.created_at) as createdAt
        FROM assignments a
        JOIN quizzes q ON q.id = a.quiz_id
        WHERE a.classroom_id = ?
        GROUP BY a.quiz_id
        ORDER BY createdAt DESC
      `)
      .all(req.params.id);

    res.json({
      classroom: {
        ...classroom,
        role: membership?.role || (isPrivileged ? 'instructor' : 'student'),
      },
      members,
      assignments,
    });
  });

  router.post(
    '/classrooms/:id/assign',
    requireRole('instructor', 'organization', 'admin'),
    (req: AuthedRequest, res: Response) => {
      const classroom = db
        .prepare('SELECT id, instructor_id as instructorId, name FROM classrooms WHERE id = ?')
        .get(req.params.id) as { id: string; instructorId: string; name: string } | undefined;
      if (!classroom) {
        return res.status(404).json({ error: 'Classroom not found.' });
      }
      if (classroom.instructorId !== req.user!.id && req.user!.role !== 'admin') {
        return res.status(403).json({ error: 'Only the classroom instructor or an admin can assign assessments.' });
      }

      const quizId = String(req.body?.quizId || '').trim();
      const quiz = db
        .prepare('SELECT id, title, creator_id, is_published, visibility FROM quizzes WHERE id = ?')
        .get(quizId) as
        | { id: string; title: string; creator_id: string; is_published: number; visibility: string }
        | undefined;
      if (!quiz) {
        return res.status(404).json({ error: 'Assessment not found.' });
      }
      const canAssignQuiz =
        quiz.creator_id === req.user!.id ||
        req.user!.role === 'admin' ||
        (Boolean(quiz.is_published) && quiz.visibility === 'public');
      if (!canAssignQuiz) {
        return res.status(403).json({ error: 'You cannot assign another creator’s private or unpublished quiz.' });
      }

      let dueAt: string | null = null;
      if (req.body?.dueAt) {
        const d = new Date(String(req.body.dueAt));
        if (Number.isNaN(d.getTime())) {
          return res.status(400).json({ error: 'Invalid due date timestamp.' });
        }
        dueAt = d.toISOString();
      }

      const students = db
        .prepare(`
          SELECT u.id, u.email
          FROM classroom_members cm
          JOIN users u ON u.id = cm.user_id
          WHERE cm.classroom_id = ? AND cm.role = 'student'
        `)
        .all(classroom.id) as Array<{ id: string; email: string }>;

      const now = new Date().toISOString();
      const insertStmt = db.prepare(`
        INSERT INTO assignments (id, quiz_id, instructor_id, student_email, due_at, classroom_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const notifStmt = db.prepare(`
        INSERT INTO notifications (id, user_id, title, body, type, is_read, created_at)
        VALUES (?, ?, ?, ?, 'assignment', 0, ?)
      `);

      const tx = db.transaction(() => {
        for (const member of students) {
          insertStmt.run(
            crypto.randomUUID(),
            quiz.id,
            req.user!.id,
            member.email.toLowerCase(),
            dueAt,
            classroom.id,
            now,
          );
          if (member.id !== req.user!.id) {
            notifStmt.run(
              crypto.randomUUID(),
              member.id,
              `Assigned in ${classroom.name}`,
              `Your instructor assigned "${quiz.title}".`,
              now,
            );
          }
        }
      });
      tx();

      logAudit(req.user!.id, 'classroom.assign_quiz', 'classroom', classroom.id, {
        quizId: quiz.id,
        recipientCount: students.length,
      });

      res.status(201).json({
        ok: true,
        assignedCount: students.length,
        quizTitle: quiz.title,
        dueAt,
      });
    },
  );

  router.delete('/classrooms/:id/members/:userId', requireAuth, (req: AuthedRequest, res: Response) => {
    const classroom = db
      .prepare('SELECT instructor_id as instructorId FROM classrooms WHERE id = ?')
      .get(req.params.id) as { instructorId: string } | undefined;
    if (!classroom) {
      return res.status(404).json({ error: 'Classroom not found.' });
    }
    const isSelfLeave = req.params.userId === req.user!.id;
    const isOwnerOrAdmin = classroom.instructorId === req.user!.id || req.user!.role === 'admin';
    if (!isSelfLeave && !isOwnerOrAdmin) {
      return res.status(403).json({ error: 'Permission denied.' });
    }
    if (req.params.userId === classroom.instructorId) {
      return res.status(400).json({ error: 'Classroom lead instructor cannot be removed from roster.' });
    }

    db.prepare('DELETE FROM classroom_members WHERE classroom_id = ? AND user_id = ?').run(
      req.params.id,
      req.params.userId,
    );
    res.json({ ok: true });
  });

  return router;
}
