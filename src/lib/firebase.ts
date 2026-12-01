import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().some((a) => a.name === '[DEFAULT]')
  ? getApp()
  : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogleFirebase(): Promise<{
  user: FirebaseUser;
  idToken: string;
}> {
  const result = await signInWithPopup(auth, googleProvider);
  const idToken = await result.user.getIdToken();
  return { user: result.user, idToken };
}

export async function logoutFirebase(): Promise<void> {
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export async function getActiveFirebaseIdToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  return auth.currentUser.getIdToken();
}

export interface CloudStudyNote {
  id: string;
  userId: string;
  topic: string;
  title: string;
  content: string;
  sourceType: 'manual' | 'transcript' | 'nexus_mind';
  createdAtMs: number;
  updatedAtMs: number;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export async function syncProfileToFirestore(profile: {
  name: string;
  email: string;
  role: string;
  xp: number;
  locale: string;
  timezone: string;
}): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(fbUser.uid)) {
    return;
  }

  const allowedPublicRoles = ['student', 'creator', 'instructor', 'organization'];
  const publicRole = allowedPublicRoles.includes(profile.role) ? profile.role : 'instructor';
  const displayName = (profile.name || fbUser.displayName || 'Learner').trim().slice(0, 80) || 'Learner';
  const xp = Math.max(0, Math.round(Number(profile.xp) || 0));

  const publicPath = `users/${fbUser.uid}/public/profile`;
  const publicRef = doc(db, 'users', fbUser.uid, 'public', 'profile');
  try {
    const snap = await getDoc(publicRef);
    if (!snap.exists()) {
      await setDoc(publicRef, {
        uid: fbUser.uid,
        displayName,
        role: publicRole,
        xp,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(publicRef, {
        displayName,
        role: publicRole,
        xp,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  const privatePath = `users/${fbUser.uid}/private/info`;
  const privateRef = doc(db, 'users', fbUser.uid, 'private', 'info');
  const email = (profile.email || fbUser.email || 'user@example.com').trim().slice(0, 200);
  const locale = (profile.locale || 'en-US').trim().slice(0, 16) || 'en-US';
  const timezone = (profile.timezone || 'UTC').trim().slice(0, 64) || 'UTC';
  try {
    const snap = await getDoc(privateRef);
    if (!snap.exists()) {
      await setDoc(privateRef, {
        uid: fbUser.uid,
        email,
        locale,
        timezone,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(privateRef, {
        email,
        locale,
        timezone,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }
}

export function subscribeStudyNotes(
  uid: string,
  onNotes: (notes: CloudStudyNote[]) => void,
): Unsubscribe {
  const notesPath = `users/${uid}/studyNotes`;
  const q = query(collection(db, 'users', uid, 'studyNotes'), orderBy('updatedAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: CloudStudyNote[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          userId: String(data.userId || uid),
          topic: String(data.topic || 'General'),
          title: String(data.title || 'Untitled Note'),
          content: String(data.content || ''),
          sourceType:
            data.sourceType === 'transcript' || data.sourceType === 'nexus_mind'
              ? data.sourceType
              : 'manual',
          createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
          updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
        };
      });
      onNotes(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, notesPath);
    },
  );
}

export async function saveStudyNote(params: {
  topic: string;
  title: string;
  content: string;
  sourceType: 'manual' | 'transcript' | 'nexus_mind';
}): Promise<string> {
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Sign in with Google to save cloud study notes to Firestore.');
  }
  if (!fbUser.emailVerified) {
    throw new Error('A verified Google email is required to write cloud study notes.');
  }

  const topic = params.topic.trim().slice(0, 120) || 'General';
  const title = params.title.trim().slice(0, 160);
  const content = params.content.trim().slice(0, 8000);
  if (!title || !content) {
    throw new Error('Both a note title and content are required.');
  }

  const noteId = `note-${crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
  const notePath = `users/${fbUser.uid}/studyNotes/${noteId}`;

  try {
    await setDoc(doc(db, 'users', fbUser.uid, 'studyNotes', noteId), {
      id: noteId,
      userId: fbUser.uid,
      topic,
      title,
      content,
      sourceType: params.sourceType,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return noteId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, notePath);
  }
}

export async function deleteStudyNote(noteId: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !VALID_ID_RE.test(noteId)) {
    throw new Error('Unable to delete study note.');
  }
  const notePath = `users/${fbUser.uid}/studyNotes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'users', fbUser.uid, 'studyNotes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, notePath);
  }
}

export async function syncSharedQuizToFirestore(quiz: {
  id: string;
  creatorName: string;
  title: string;
  category: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  questionCount: number;
  isPublished: boolean;
}): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(quiz.id)) {
    return;
  }

  const path = `sharedQuizzes/${quiz.id}`;
  const ref = doc(db, 'sharedQuizzes', quiz.id);
  const status = quiz.isPublished ? 'published' : 'draft';
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: quiz.id,
        ownerId: fbUser.uid,
        creatorName: quiz.creatorName.trim().slice(0, 80) || 'Creator',
        title: quiz.title.trim().slice(0, 180) || 'Untitled Quiz',
        category: quiz.category.trim().slice(0, 80) || 'General',
        difficulty: quiz.difficulty,
        questionCount: Math.max(0, Math.round(quiz.questionCount)),
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.ownerId === fbUser.uid && snap.data()?.status !== 'archived') {
      await updateDoc(ref, {
        title: quiz.title.trim().slice(0, 180) || 'Untitled Quiz',
        category: quiz.category.trim().slice(0, 80) || 'General',
        difficulty: quiz.difficulty,
        questionCount: Math.max(0, Math.round(quiz.questionCount)),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface GlobalLeaderboardEntry {
  uid: string;
  displayName: string;
  role: 'student' | 'creator' | 'instructor' | 'organization';
  totalMasteryPct: number;
  completedAssessments: number;
  xp: number;
  recentCategory?: string;
  recentQuizTitle?: string;
  updatedAtMs: number;
}

export async function syncLeaderboardScoreToFirestore(entry: {
  displayName: string;
  role: string;
  totalMasteryPct: number;
  completedAssessments: number;
  xp: number;
  recentCategory?: string;
  recentQuizTitle?: string;
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(fbUser.uid)) {
    return false;
  }

  const allowedRoles = ['student', 'creator', 'instructor', 'organization'] as const;
  const publicRole = allowedRoles.includes(entry.role as (typeof allowedRoles)[number])
    ? (entry.role as (typeof allowedRoles)[number])
    : 'instructor';
  const displayName =
    (entry.displayName || fbUser.displayName || 'Learner').trim().slice(0, 80) || 'Learner';
  const totalMasteryPct = Math.max(
    0,
    Math.min(100, Math.round((Number(entry.totalMasteryPct) || 0) * 10) / 10),
  );
  const completedAssessments = Math.max(0, Math.round(Number(entry.completedAssessments) || 0));
  const xp = Math.max(0, Math.round(Number(entry.xp) || 0));
  const recentCategory = entry.recentCategory ? entry.recentCategory.trim().slice(0, 80) : '';
  const recentQuizTitle = entry.recentQuizTitle ? entry.recentQuizTitle.trim().slice(0, 180) : '';

  const path = `leaderboard/${fbUser.uid}`;
  const ref = doc(db, 'leaderboard', fbUser.uid);

  try {
    const snap = await getDoc(ref);
    const optionalFields = {
      ...(recentCategory ? { recentCategory } : {}),
      ...(recentQuizTitle ? { recentQuizTitle } : {}),
    };
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: fbUser.uid,
        displayName,
        role: publicRole,
        totalMasteryPct,
        completedAssessments,
        xp,
        ...optionalFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        role: publicRole,
        totalMasteryPct,
        completedAssessments,
        xp,
        ...optionalFields,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeGlobalLeaderboard(
  onEntries: (entries: GlobalLeaderboardEntry[]) => void,
  onError?: (message: string) => void,
  maxEntries = 15,
): Unsubscribe {
  const q = query(
    collection(db, 'leaderboard'),
    where('totalMasteryPct', '>=', 0),
    where('totalMasteryPct', '<=', 100),
    orderBy('totalMasteryPct', 'desc'),
    limit(maxEntries),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const entries: GlobalLeaderboardEntry[] = snapshot.docs.map((d) => {
        const data = d.data();
        const role =
          data.role === 'creator' ||
          data.role === 'instructor' ||
          data.role === 'organization'
            ? data.role
            : 'student';
        return {
          uid: String(data.uid || d.id),
          displayName: String(data.displayName || 'Learner'),
          role,
          totalMasteryPct: Math.max(
            0,
            Math.min(100, Math.round((Number(data.totalMasteryPct) || 0) * 10) / 10),
          ),
          completedAssessments: Math.max(0, Math.round(Number(data.completedAssessments) || 0)),
          xp: Math.max(0, Math.round(Number(data.xp) || 0)),
          recentCategory: typeof data.recentCategory === 'string' ? data.recentCategory : undefined,
          recentQuizTitle: typeof data.recentQuizTitle === 'string' ? data.recentQuizTitle : undefined,
          updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
        };
      });

      entries.sort(
        (a, b) =>
          b.totalMasteryPct - a.totalMasteryPct ||
          b.completedAssessments - a.completedAssessments ||
          b.xp - a.xp,
      );
      onEntries(entries);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'leaderboard');
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped.message : 'Unable to load global leaderboard.');
        }
      }
    },
  );
}

export interface FirestoreAchievementRecord {
  badgeKey: string;
  title: string;
  description: string;
  awardedAt: string;
}

export interface FirestoreUserAchievementsDoc {
  uid: string;
  displayName: string;
  earnedBadgeCount: number;
  badgeKeys: string[];
  achievements: FirestoreAchievementRecord[];
  streakDays: number;
  bestStreakDays: number;
  lastActiveDate: string;
  activeDates: string[];
  updatedAtMs: number;
}

function sanitizeStreakPayload(input?: {
  streakDays?: number;
  bestStreakDays?: number;
  lastActiveDate?: string;
  activeDates?: string[];
}) {
  const streakDays = Math.max(0, Math.min(3650, Math.round(Number(input?.streakDays) || 0)));
  const bestStreakDays = Math.max(
    streakDays,
    Math.min(3650, Math.round(Number(input?.bestStreakDays) || 0)),
  );
  const rawLast = String(input?.lastActiveDate || '').trim().slice(0, 16);
  const lastActiveDate = /^\d{4}-\d{2}-\d{2}$/.test(rawLast) ? rawLast : '';
  const activeSet = new Set<string>();
  for (const d of input?.activeDates ?? []) {
    const clean = String(d || '').trim().slice(0, 16);
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      activeSet.add(clean);
    }
  }
  if (lastActiveDate) {
    activeSet.add(lastActiveDate);
  }
  const activeDates = Array.from(activeSet).sort().slice(-31);
  return { streakDays, bestStreakDays, lastActiveDate, activeDates };
}

export async function syncAchievementsToUserDoc(params: {
  displayName: string;
  achievements: Array<{
    badgeKey: string;
    title: string;
    description: string;
    awardedAt: string;
  }>;
  streak?: {
    streakDays?: number;
    bestStreakDays?: number;
    lastActiveDate?: string;
    activeDates?: string[];
  };
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(fbUser.uid)) {
    return false;
  }

  const displayName =
    (params.displayName || fbUser.displayName || 'Learner').trim().slice(0, 80) || 'Learner';

  const dedupedMap = new Map<string, FirestoreAchievementRecord>();
  for (const item of params.achievements) {
    const badgeKey = String(item.badgeKey || '').trim().slice(0, 64);
    const title = String(item.title || '').trim().slice(0, 80);
    const description = String(item.description || '').trim().slice(0, 240);
    const awardedAt = String(item.awardedAt || new Date().toISOString()).trim().slice(0, 40);
    if (!badgeKey || !title || !description || !awardedAt) continue;
    if (!dedupedMap.has(badgeKey)) {
      dedupedMap.set(badgeKey, { badgeKey, title, description, awardedAt });
    }
    if (dedupedMap.size >= 25) break;
  }

  const sanitizedAchievements = Array.from(dedupedMap.values());
  const badgeKeys = sanitizedAchievements.map((a) => a.badgeKey);
  const earnedBadgeCount = sanitizedAchievements.length;

  const userDocPath = `users/${fbUser.uid}`;
  const userRef = doc(db, 'users', fbUser.uid);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const streak = sanitizeStreakPayload(params.streak);
      await setDoc(userRef, {
        uid: fbUser.uid,
        displayName,
        earnedBadgeCount,
        badgeKeys,
        achievements: sanitizedAchievements,
        streakDays: streak.streakDays,
        bestStreakDays: streak.bestStreakDays,
        lastActiveDate: streak.lastActiveDate,
        activeDates: streak.activeDates,
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data() || {};
      const hasCompleteStreakFields =
        typeof existing.streakDays === 'number' &&
        typeof existing.bestStreakDays === 'number' &&
        typeof existing.lastActiveDate === 'string' &&
        Array.isArray(existing.activeDates);

      if (hasCompleteStreakFields && !params.streak) {
        await updateDoc(userRef, {
          displayName,
          earnedBadgeCount,
          badgeKeys,
          achievements: sanitizedAchievements,
          updatedAt: serverTimestamp(),
        });
      } else {
        const mergedStreak = sanitizeStreakPayload({
          streakDays: params.streak?.streakDays ?? Number(existing.streakDays || 0),
          bestStreakDays: Math.max(
            Number(existing.bestStreakDays || 0),
            params.streak?.bestStreakDays ?? 0,
          ),
          lastActiveDate:
            params.streak?.lastActiveDate ?? String(existing.lastActiveDate || ''),
          activeDates: [
            ...(Array.isArray(existing.activeDates)
              ? existing.activeDates.map((d) => String(d))
              : []),
            ...(params.streak?.activeDates ?? []),
          ],
        });
        await updateDoc(userRef, {
          displayName,
          earnedBadgeCount,
          badgeKeys,
          achievements: sanitizedAchievements,
          streakDays: mergedStreak.streakDays,
          bestStreakDays: mergedStreak.bestStreakDays,
          lastActiveDate: mergedStreak.lastActiveDate,
          activeDates: mergedStreak.activeDates,
          updatedAt: serverTimestamp(),
        });
      }
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userDocPath);
  }
}

export async function syncStreakToUserDoc(params: {
  displayName: string;
  streakDays: number;
  bestStreakDays?: number;
  lastActiveDate?: string;
  activeDates?: string[];
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(fbUser.uid)) {
    return false;
  }

  const displayName =
    (params.displayName || fbUser.displayName || 'Learner').trim().slice(0, 80) || 'Learner';
  const incomingStreak = sanitizeStreakPayload(params);

  const userDocPath = `users/${fbUser.uid}`;
  const userRef = doc(db, 'users', fbUser.uid);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: fbUser.uid,
        displayName,
        earnedBadgeCount: 0,
        badgeKeys: [],
        achievements: [],
        streakDays: incomingStreak.streakDays,
        bestStreakDays: incomingStreak.bestStreakDays,
        lastActiveDate: incomingStreak.lastActiveDate,
        activeDates: incomingStreak.activeDates,
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data() || {};
      const existingDates = Array.isArray(existing.activeDates)
        ? existing.activeDates.map((d) => String(d))
        : [];
      const mergedStreak = sanitizeStreakPayload({
        streakDays: Math.max(incomingStreak.streakDays, Number(existing.streakDays || 0)),
        bestStreakDays: Math.max(
          incomingStreak.bestStreakDays,
          Number(existing.bestStreakDays || 0),
        ),
        lastActiveDate:
          incomingStreak.lastActiveDate || String(existing.lastActiveDate || ''),
        activeDates: [...existingDates, ...incomingStreak.activeDates],
      });

      const hasCompleteAchievementFields =
        typeof existing.earnedBadgeCount === 'number' &&
        Array.isArray(existing.badgeKeys) &&
        Array.isArray(existing.achievements);

      if (hasCompleteAchievementFields) {
        await updateDoc(userRef, {
          displayName,
          streakDays: mergedStreak.streakDays,
          bestStreakDays: mergedStreak.bestStreakDays,
          lastActiveDate: mergedStreak.lastActiveDate,
          activeDates: mergedStreak.activeDates,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userRef, {
          displayName,
          earnedBadgeCount: 0,
          badgeKeys: [],
          achievements: [],
          streakDays: mergedStreak.streakDays,
          bestStreakDays: mergedStreak.bestStreakDays,
          lastActiveDate: mergedStreak.lastActiveDate,
          activeDates: mergedStreak.activeDates,
          updatedAt: serverTimestamp(),
        });
      }
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userDocPath);
  }
}

export function subscribeUserAchievementsDoc(
  uid: string,
  onDoc: (record: FirestoreUserAchievementsDoc | null) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  if (!VALID_ID_RE.test(uid)) {
    onDoc(null);
    return () => {};
  }

  const userDocPath = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onDoc(null);
        return;
      }
      const data = snapshot.data();
      const rawAchievements = Array.isArray(data.achievements) ? data.achievements : [];
      const achievements: FirestoreAchievementRecord[] = rawAchievements
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 25)
        .map((item) => ({
          badgeKey: String(item.badgeKey || ''),
          title: String(item.title || ''),
          description: String(item.description || ''),
          awardedAt: String(item.awardedAt || ''),
        }))
        .filter((a) => a.badgeKey && a.title);

      const badgeKeys = Array.isArray(data.badgeKeys)
        ? data.badgeKeys.map((k) => String(k)).filter(Boolean).slice(0, 25)
        : achievements.map((a) => a.badgeKey);

      const streak = sanitizeStreakPayload({
        streakDays: Number(data.streakDays || 0),
        bestStreakDays: Number(data.bestStreakDays || 0),
        lastActiveDate: typeof data.lastActiveDate === 'string' ? data.lastActiveDate : '',
        activeDates: Array.isArray(data.activeDates)
          ? data.activeDates.map((d) => String(d))
          : [],
      });

      onDoc({
        uid: String(data.uid || uid),
        displayName: String(data.displayName || 'Learner'),
        earnedBadgeCount: Math.max(0, Math.min(25, Math.round(Number(data.earnedBadgeCount) || achievements.length))),
        badgeKeys,
        achievements,
        streakDays: streak.streakDays,
        bestStreakDays: streak.bestStreakDays,
        lastActiveDate: streak.lastActiveDate,
        activeDates: streak.activeDates,
        updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, userDocPath);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped.message : 'Unable to load user progress records.');
        }
      }
    },
  );
}

export interface CloudQuizDraft {
  id: string;
  ownerId: string;
  title: string;
  category: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  durationMinutes: number;
  passingScore: number;
  extendedTime: boolean;
  randomizeQuestions: boolean;
  questionCount: number;
  draftPayload: {
    description?: string;
    instructions?: string;
    questions?: unknown[];
  };
  updatedAtMs: number;
}

export async function saveQuizDraftToFirestore(params: {
  id?: string;
  title: string;
  description: string;
  instructions?: string;
  category: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  durationMinutes: number;
  passingScore: number;
  extendedTime: boolean;
  randomizeQuestions: boolean;
  questions: unknown[];
}): Promise<string | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(fbUser.uid)) {
    return null;
  }

  const draftId =
    params.id && VALID_ID_RE.test(params.id)
      ? params.id
      : `draft-${crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
  const path = `quizDrafts/${draftId}`;
  const ref = doc(db, 'quizDrafts', draftId);
  const title = params.title.trim().slice(0, 180) || 'Untitled Draft';
  const category = params.category.trim().slice(0, 80) || 'General';
  const draftJson = JSON.stringify({
    description: params.description.slice(0, 1500),
    instructions: (params.instructions || '').slice(0, 1500),
    questions: params.questions.slice(0, 50),
  }).slice(0, 31900);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: draftId,
        ownerId: fbUser.uid,
        title,
        category,
        difficulty: params.difficulty,
        durationMinutes: Math.max(1, Math.min(240, Math.round(params.durationMinutes || 15))),
        passingScore: Math.max(1, Math.min(100, Math.round(params.passingScore || 60))),
        extendedTime: Boolean(params.extendedTime),
        randomizeQuestions: Boolean(params.randomizeQuestions),
        questionCount: Math.max(0, Math.min(200, params.questions.length)),
        draftJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.ownerId === fbUser.uid) {
      await updateDoc(ref, {
        title,
        category,
        difficulty: params.difficulty,
        durationMinutes: Math.max(1, Math.min(240, Math.round(params.durationMinutes || 15))),
        passingScore: Math.max(1, Math.min(100, Math.round(params.passingScore || 60))),
        extendedTime: Boolean(params.extendedTime),
        randomizeQuestions: Boolean(params.randomizeQuestions),
        questionCount: Math.max(0, Math.min(200, params.questions.length)),
        draftJson,
        updatedAt: serverTimestamp(),
      });
    }
    return draftId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserQuizDrafts(
  uid: string,
  onDrafts: (drafts: CloudQuizDraft[]) => void,
): Unsubscribe {
  if (!VALID_ID_RE.test(uid)) {
    onDrafts([]);
    return () => {};
  }
  const q = query(collection(db, 'quizDrafts'), where('ownerId', '==', uid), limit(25));
  return onSnapshot(
    q,
    (snapshot) => {
      const drafts: CloudQuizDraft[] = snapshot.docs.map((d) => {
        const data = d.data();
        let parsed: CloudQuizDraft['draftPayload'] = {};
        try {
          parsed = JSON.parse(String(data.draftJson || '{}')) as CloudQuizDraft['draftPayload'];
        } catch {
          parsed = {};
        }
        return {
          id: String(data.id || d.id),
          ownerId: String(data.ownerId || uid),
          title: String(data.title || 'Untitled Draft'),
          category: String(data.category || 'General'),
          difficulty:
            data.difficulty === 'beginner' || data.difficulty === 'advanced'
              ? data.difficulty
              : 'intermediate',
          durationMinutes: Number(data.durationMinutes || 15),
          passingScore: Number(data.passingScore || 60),
          extendedTime: Boolean(data.extendedTime),
          randomizeQuestions: Boolean(data.randomizeQuestions),
          questionCount: Number(data.questionCount || 0),
          draftPayload: parsed,
          updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
        };
      });
      drafts.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onDrafts(drafts);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'quizDrafts');
    },
  );
}

export async function deleteQuizDraftFromFirestore(draftId: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !VALID_ID_RE.test(draftId)) return;
  try {
    await deleteDoc(doc(db, 'quizDrafts', draftId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `quizDrafts/${draftId}`);
  }
}

export async function submitPeerReviewToFirestore(params: {
  quizId: string;
  reviewerName: string;
  rating: number;
  clarityScore: number;
  accuracyScore: number;
  feedback: string;
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(params.quizId)) return false;

  const reviewId = `${params.quizId}_${fbUser.uid}`.slice(0, 128);
  const path = `quizPeerReviews/${reviewId}`;
  const ref = doc(db, 'quizPeerReviews', reviewId);
  const feedback = params.feedback.trim().slice(0, 1200);
  if (feedback.length < 10) return false;

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: reviewId,
        quizId: params.quizId,
        reviewerId: fbUser.uid,
        reviewerName: params.reviewerName.trim().slice(0, 80) || 'Peer Reviewer',
        rating: Math.max(1, Math.min(5, Math.round(params.rating))),
        clarityScore: Math.max(1, Math.min(5, Math.round(params.clarityScore))),
        accuracyScore: Math.max(1, Math.min(5, Math.round(params.accuracyScore))),
        feedback,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        reviewerName: params.reviewerName.trim().slice(0, 80) || 'Peer Reviewer',
        rating: Math.max(1, Math.min(5, Math.round(params.rating))),
        clarityScore: Math.max(1, Math.min(5, Math.round(params.clarityScore))),
        accuracyScore: Math.max(1, Math.min(5, Math.round(params.accuracyScore))),
        feedback,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function submitDifficultyRatingToFirestore(params: {
  quizId: string;
  perceivedDifficulty: number;
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(params.quizId)) return false;

  const ratingId = `${params.quizId}_${fbUser.uid}`.slice(0, 128);
  const path = `quizDifficultyRatings/${ratingId}`;
  try {
    await setDoc(doc(db, 'quizDifficultyRatings', ratingId), {
      id: ratingId,
      quizId: params.quizId,
      userId: fbUser.uid,
      perceivedDifficulty: Math.max(1, Math.min(5, Math.round(params.perceivedDifficulty))),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function logDailyCheckInToFirestore(params: {
  displayName: string;
  dateIso: string;
  reflection: string;
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(fbUser.uid)) return false;

  const displayName = (params.displayName || fbUser.displayName || 'Learner').trim().slice(0, 80) || 'Learner';
  const reflection = params.reflection.trim().slice(0, 280);
  const dateIso = params.dateIso.trim().slice(0, 16);
  if (!reflection || !dateIso) return false;

  const userDocPath = `users/${fbUser.uid}`;
  const userRef = doc(db, 'users', fbUser.uid);

  try {
    const snap = await getDoc(userRef);
    const entry = { dateIso, reflection };
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: fbUser.uid,
        displayName,
        earnedBadgeCount: 0,
        badgeKeys: [],
        achievements: [],
        streakDays: 0,
        bestStreakDays: 0,
        lastActiveDate: '',
        activeDates: [],
        lastCheckInDate: dateIso,
        lastReflection: reflection,
        checkInCount: 1,
        recentCheckIns: [entry],
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data() || {};
      const prevCheckIns = Array.isArray(existing.recentCheckIns) ? existing.recentCheckIns : [];
      const filtered = prevCheckIns.filter(
        (c): c is { dateIso: string; reflection: string } =>
          Boolean(c && typeof c === 'object' && String((c as { dateIso?: unknown }).dateIso) !== dateIso),
      );
      const nextCheckIns = [entry, ...filtered].slice(0, 14);
      await updateDoc(userRef, {
        displayName,
        lastCheckInDate: dateIso,
        lastReflection: reflection,
        checkInCount: Math.max(nextCheckIns.length, Number(existing.checkInCount || 0) + (existing.lastCheckInDate === dateIso ? 0 : 1)),
        recentCheckIns: nextCheckIns,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userDocPath);
  }
}

export async function syncWeeklyChallengeProgressToFirestore(challenge: {
  id: string;
  title: string;
  progress: number;
  target: number;
  completed: boolean;
  deadlineIso: string;
}): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(challenge.id)) return;
  const path = `users/${fbUser.uid}/challengeProgress/${challenge.id}`;
  try {
    await setDoc(doc(db, 'users', fbUser.uid, 'challengeProgress', challenge.id), {
      challengeId: challenge.id,
      userId: fbUser.uid,
      title: challenge.title.slice(0, 120),
      progress: Math.max(0, Math.min(100, Math.round(challenge.progress))),
      target: Math.max(1, Math.min(100, Math.round(challenge.target))),
      completed: Boolean(challenge.completed),
      deadlineIso: challenge.deadlineIso.slice(0, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function voteCommunityPollInFirestore(pollId: string, optionId: string): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(pollId)) return false;
  const path = `communityPolls/${pollId}/votes/${fbUser.uid}`;
  try {
    await setDoc(doc(db, 'communityPolls', pollId, 'votes', fbUser.uid), {
      pollId,
      userId: fbUser.uid,
      optionId: optionId.slice(0, 64),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncDuelLeaderboardToFirestore(entry: {
  displayName: string;
  wins: number;
  losses: number;
  draws: number;
  duelPoints: number;
}): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(fbUser.uid)) return;
  const path = `duelLeaderboard/${fbUser.uid}`;
  try {
    await setDoc(doc(db, 'duelLeaderboard', fbUser.uid), {
      userId: fbUser.uid,
      displayName: (entry.displayName || fbUser.displayName || 'Duelist').trim().slice(0, 80),
      wins: Math.max(0, Math.round(entry.wins)),
      losses: Math.max(0, Math.round(entry.losses)),
      draws: Math.max(0, Math.round(entry.draws)),
      duelPoints: Math.max(0, Math.round(entry.duelPoints)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface FirestorePerformanceSummary {
  uid: string;
  overallAccuracy: number;
  completedCount: number;
  trendDeltaPct: number;
  weakTopics: Array<{ topic: string; masteryPct: number }>;
  categoryMastery: Array<{ category: string; masteryPct: number; attempts: number }>;
  completedQuizIds: string[];
  updatedAtMs: number;
}

export async function syncPerformanceSummaryToFirestore(params: {
  overallAccuracy: number;
  completedCount: number;
  trendDeltaPct: number;
  weakTopics: Array<{ topic: string; masteryPct: number }>;
  categoryMastery: Array<{ category: string; masteryPct: number; attempts: number }>;
  completedQuizIds: string[];
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(fbUser.uid)) {
    return false;
  }

  const weakTopics = params.weakTopics
    .map((w) => ({
      topic: String(w.topic || '').trim().slice(0, 100),
      masteryPct: Math.max(0, Math.min(100, Math.round(Number(w.masteryPct) || 0))),
    }))
    .filter((w) => w.topic.length > 0)
    .slice(0, 10);

  const categoryMastery = params.categoryMastery
    .map((c) => ({
      category: String(c.category || '').trim().slice(0, 80),
      masteryPct: Math.max(0, Math.min(100, Math.round(Number(c.masteryPct) || 0))),
      attempts: Math.max(0, Math.min(10000, Math.round(Number(c.attempts) || 0))),
    }))
    .filter((c) => c.category.length > 0)
    .slice(0, 15);

  const completedQuizIds = Array.from(
    new Set(
      params.completedQuizIds
        .map((id) => String(id || '').trim().slice(0, 128))
        .filter(Boolean),
    ),
  ).slice(0, 50);

  const payload = {
    uid: fbUser.uid,
    overallAccuracy: Math.max(0, Math.min(100, Math.round(Number(params.overallAccuracy) || 0))),
    completedCount: Math.max(0, Math.min(10000, Math.round(Number(params.completedCount) || 0))),
    trendDeltaPct: Math.max(-100, Math.min(100, Math.round(Number(params.trendDeltaPct) || 0))),
    weakTopics,
    categoryMastery,
    completedQuizIds,
    updatedAt: serverTimestamp(),
  };

  const summaryPath = `users/${fbUser.uid}/performance/summary`;
  const summaryRef = doc(db, 'users', fbUser.uid, 'performance', 'summary');
  try {
    const snap = await getDoc(summaryRef);
    if (!snap.exists()) {
      await setDoc(summaryRef, payload);
    } else {
      await updateDoc(summaryRef, {
        overallAccuracy: payload.overallAccuracy,
        completedCount: payload.completedCount,
        trendDeltaPct: payload.trendDeltaPct,
        weakTopics: payload.weakTopics,
        categoryMastery: payload.categoryMastery,
        completedQuizIds: payload.completedQuizIds,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, summaryPath);
  }
}

export function subscribeUserPerformanceSummary(
  uid: string,
  onSummary: (summary: FirestorePerformanceSummary | null) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  if (!VALID_ID_RE.test(uid)) {
    onSummary(null);
    return () => {};
  }

  const summaryPath = `users/${uid}/performance/summary`;
  return onSnapshot(
    doc(db, 'users', uid, 'performance', 'summary'),
    (snapshot) => {
      if (!snapshot.exists()) {
        onSummary(null);
        return;
      }
      const data = snapshot.data();
      const weakTopics = Array.isArray(data.weakTopics)
        ? data.weakTopics
            .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
            .slice(0, 10)
            .map((w) => ({
              topic: String(w.topic || '').trim(),
              masteryPct: Math.max(0, Math.min(100, Math.round(Number(w.masteryPct) || 0))),
            }))
            .filter((w) => w.topic.length > 0)
        : [];

      const categoryMastery = Array.isArray(data.categoryMastery)
        ? data.categoryMastery
            .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
            .slice(0, 15)
            .map((c) => ({
              category: String(c.category || '').trim(),
              masteryPct: Math.max(0, Math.min(100, Math.round(Number(c.masteryPct) || 0))),
              attempts: Math.max(0, Math.min(10000, Math.round(Number(c.attempts) || 0))),
            }))
            .filter((c) => c.category.length > 0)
        : [];

      const completedQuizIds = Array.isArray(data.completedQuizIds)
        ? data.completedQuizIds.map((id) => String(id)).filter(Boolean).slice(0, 50)
        : [];

      onSummary({
        uid: String(data.uid || uid),
        overallAccuracy: Math.max(0, Math.min(100, Math.round(Number(data.overallAccuracy) || 0))),
        completedCount: Math.max(0, Math.min(10000, Math.round(Number(data.completedCount) || 0))),
        trendDeltaPct: Math.max(-100, Math.min(100, Math.round(Number(data.trendDeltaPct) || 0))),
        weakTopics,
        categoryMastery,
        completedQuizIds,
        updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, summaryPath);
      } catch (wrapped) {
        if (onError) {
          onError(
            wrapped instanceof Error
              ? wrapped.message
              : 'Unable to load performance trends from Firestore.',
          );
        }
      }
    },
  );
}

export interface PublicActivityItem {
  id: string;
  actorId: string;
  actorAlias: string;
  category: string;
  quizTitle: string;
  scorePct: number;
  passed: boolean;
  createdAtIso: string;
}

export async function publishPublicActivityToFirestore(params: {
  actorAlias: string;
  category: string;
  quizTitle: string;
  scorePct: number;
  passed: boolean;
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified || !VALID_ID_RE.test(fbUser.uid)) {
    return false;
  }

  const activityId = `act-${crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
  const path = `publicActivity/${activityId}`;
  const actorAlias = params.actorAlias.trim().slice(0, 40) || 'Scholar #0000';
  const category = params.category.trim().slice(0, 80) || 'General';
  const quizTitle = params.quizTitle.trim().slice(0, 180) || 'Assessment';
  const scorePct = Math.max(0, Math.min(100, Math.round(Number(params.scorePct) || 0)));

  try {
    await setDoc(doc(db, 'publicActivity', activityId), {
      id: activityId,
      actorId: fbUser.uid,
      actorAlias,
      category,
      quizTitle,
      scorePct,
      passed: Boolean(params.passed),
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribePublicActivityStream(
  onItems: (items: PublicActivityItem[]) => void,
  onError?: (message: string) => void,
  maxItems = 12,
): Unsubscribe {
  const q = query(
    collection(db, 'publicActivity'),
    where('scorePct', '>=', 0),
    where('scorePct', '<=', 100),
    limit(Math.max(1, Math.min(25, maxItems))),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: PublicActivityItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        const ms = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
        return {
          id: String(data.id || d.id),
          actorId: String(data.actorId || ''),
          actorAlias: String(data.actorAlias || 'Scholar #0000'),
          category: String(data.category || 'General'),
          quizTitle: String(data.quizTitle || 'Assessment'),
          scorePct: Math.max(0, Math.min(100, Math.round(Number(data.scorePct) || 0))),
          passed: Boolean(data.passed),
          createdAtIso: new Date(ms).toISOString(),
        };
      });
      items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onItems(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'publicActivity');
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped.message : 'Unable to load public activity stream.');
        }
      }
    },
  );
}

