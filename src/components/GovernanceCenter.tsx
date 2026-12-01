import { Bell, Building2, Copy, Download, GraduationCap, LogOut, Search, ShieldCheck, Trash2, UserCheck, UserMinus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { logoutFirebase } from '../lib/firebase';
import { apiFetch, getAuthToken, setAuthToken } from '../utils/api';
import { AdminObservabilityPanel } from './AdminObservabilityPanel';
import { GoogleChatPanel } from './GoogleChatPanel';
import type { AppRoute } from './TopNav';
import { WorkspacePillarBar } from './ui/WorkspacePillarBar';
import type { ClassroomDetail, ClassroomSummary, QuizRecord, User, UserRole } from '../types/quiz';

interface GovernanceCenterProps {
  user: User | null;
  quizzes: QuizRecord[];
  adminClaimed: boolean;
  onUserUpdated: (user: User | null) => void;
  onStartQuiz: (quizId: string) => void;
  onRequireAuth: () => void;
  onNavigateRoute?: (route: AppRoute) => void;
}

export function GovernanceCenter({
  user,
  quizzes,
  adminClaimed,
  onUserUpdated,
  onStartQuiz,
  onRequireAuth,
  onNavigateRoute,
}: GovernanceCenterProps) {
  const [name, setName] = useState(user?.name || '');
  const [locale, setLocale] = useState(user?.locale || 'en-US');
  const [timezone, setTimezone] = useState(user?.timezone || 'UTC');
  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; body: string; isRead: number; createdAt: string }>>([]);
  const [studentAssignments, setStudentAssignments] = useState<Array<{ id: string; quizId: string; quizTitle: string; instructorName: string; dueAt: string | null }>>([]);

  // Instructor state
  const [assignQuizId, setAssignQuizId] = useState(quizzes[0]?.id || '');
  const [assignEmail, setAssignEmail] = useState('');
  const [instructorOverview, setInstructorOverview] = useState<{
    assignments: Array<{ id: string; quizTitle: string; student_email: string; due_at: string | null }>;
    submissions: Array<{ id: string; studentName: string; studentEmail: string; quizTitle: string; percentage: number; passed: number }>;
  } | null>(null);

  // Organization state
  const [orgName, setOrgName] = useState('');
  const [orgs, setOrgs] = useState<Array<{ id: string; name: string; orgRole: string; memberCount: number }>>([]);

  // Admin state
  const [adminPasscode, setAdminPasscode] = useState('');
  const [adminData, setAdminData] = useState<{
    users: Array<{ id: string; name: string; email: string; role: UserRole; xp: number }>;
    quizzes: Array<{ id: string; title: string; category: string; moderationStatus: string; creatorName: string }>;
    reports: Array<{ id: string; quizTitle: string; reason: string; status: string; reporterEmail: string }>;
    auditLogs: Array<{ id: string; action: string; targetType: string; targetId: string; createdAt: string }>;
  } | null>(null);

  // Classrooms & Cohorts state
  const [classrooms, setClassrooms] = useState<ClassroomSummary[]>([]);
  const [activeClassroom, setActiveClassroom] = useState<ClassroomDetail | null>(null);
  const [newCohortName, setNewCohortName] = useState('');
  const [newCohortDesc, setNewCohortDesc] = useState('');
  const [joinCohortCode, setJoinCohortCode] = useState('');
  const [cohortAssignQuizId, setCohortAssignQuizId] = useState('');
  const [adminFilter, setAdminFilter] = useState('');

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadAccountData = useCallback(async () => {
    if (!user) return;
    try {
      const [notifs, asgs, myOrgs, clsRes] = await Promise.all([
        apiFetch<{ notifications: typeof notifications }>('/api/notifications'),
        apiFetch<{ assignments: typeof studentAssignments }>('/api/student/assignments'),
        apiFetch<{ organizations: typeof orgs }>('/api/organizations/me'),
        apiFetch<{ classrooms: ClassroomSummary[] }>('/api/classrooms'),
      ]);
      setNotifications(notifs.notifications);
      setStudentAssignments(asgs.assignments);
      setOrgs(myOrgs.organizations);
      setClassrooms(clsRes.classrooms || []);

      if (user.role === 'instructor' || user.role === 'organization' || user.role === 'admin') {
        const inst = await apiFetch<NonNullable<typeof instructorOverview>>('/api/instructor/overview');
        setInstructorOverview(inst);
      }
      if (user.role === 'admin') {
        const adm = await apiFetch<NonNullable<typeof adminData>>('/api/admin/dashboard');
        setAdminData(adm);
      }
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    if (!assignQuizId && quizzes.length > 0) {
      setAssignQuizId(quizzes[0].id);
    }
    if (!cohortAssignQuizId && quizzes.length > 0) {
      setCohortAssignQuizId(quizzes[0].id);
    }
  }, [assignQuizId, cohortAssignQuizId, quizzes]);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setLocale(user.locale);
      setTimezone(user.timezone);
      loadAccountData();
    }
  }, [user, loadAccountData]);

  if (!user) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
        {onNavigateRoute && <WorkspacePillarBar currentRoute="governance" onNavigate={onNavigateRoute} />}
        <div className="mx-auto max-w-3xl py-10 text-center space-y-4">
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100">
            Account & Governance Center
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sign in to manage your profile, timezone preferences, classroom cohorts, assignments, organizations, or admin controls.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign In / Register
          </button>
        </div>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name, locale, timezone }),
      });
      onUserUpdated(res.user);
      setMsg('Profile & localization preferences updated.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to save profile.');
    }
  };

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await logoutFirebase().catch(() => {});
    setAuthToken(null);
    onUserUpdated(null);
  };

  const handleAssignQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/instructor/assign', {
        method: 'POST',
        body: JSON.stringify({ quizId: assignQuizId, studentEmail: assignEmail }),
      });
      setAssignEmail('');
      setMsg('Quiz assigned to student.');
      loadAccountData();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to assign quiz.');
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: orgName }),
      });
      setOrgName('');
      setMsg('Organization workspace created.');
      loadAccountData();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to create organization.');
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/admin/claim', {
        method: 'POST',
        body: JSON.stringify({ passcode: adminPasscode }),
      });
      setAdminPasscode('');
      onUserUpdated({ ...user, role: 'admin' });
      setMsg('Administrator access verified.');
      loadAccountData();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Admin verification failed.');
    }
  };

  const handleRoleChange = async (userId: string, role: UserRole) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      loadAccountData();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to update user role.');
    }
  };

  const handleModerateQuiz = async (quizId: string, moderationStatus: string) => {
    try {
      await apiFetch(`/api/admin/quizzes/${quizId}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ moderationStatus }),
      });
      onUserUpdated({ ...user });
      loadAccountData();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to moderate quiz.');
    }
  };

  const handleLoadClassroomDetail = async (classroomId: string) => {
    setErr('');
    try {
      const detail = await apiFetch<ClassroomDetail>(`/api/classrooms/${classroomId}`);
      setActiveClassroom(detail);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to load classroom roster.');
    }
  };

  const handleCreateClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ classroom: ClassroomSummary }>('/api/classrooms', {
        method: 'POST',
        body: JSON.stringify({ name: newCohortName.trim(), subject: newCohortDesc.trim() || 'General' }),
      });
      setNewCohortName('');
      setNewCohortDesc('');
      setMsg(`Classroom "${res.classroom.name}" created with Join Code ${res.classroom.joinCode}.`);
      await loadAccountData();
      await handleLoadClassroomDetail(res.classroom.id);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to create classroom.');
    }
  };

  const handleJoinClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ ok: boolean; classroomId: string; name: string }>('/api/classrooms/join', {
        method: 'POST',
        body: JSON.stringify({ joinCode: joinCohortCode.trim().toUpperCase() }),
      });
      setJoinCohortCode('');
      setMsg(`Joined classroom "${res.name}".`);
      await loadAccountData();
      await handleLoadClassroomDetail(res.classroomId);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Invalid classroom join code.');
    }
  };

  const handleBatchAssignClassroom = async (classroomId: string) => {
    if (!cohortAssignQuizId) return;
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ assignedCount: number }>(`/api/classrooms/${classroomId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ quizId: cohortAssignQuizId }),
      });
      setMsg(`Assigned quiz to ${res.assignedCount} cohort member(s).`);
      await loadAccountData();
      await handleLoadClassroomDetail(classroomId);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to assign quiz to cohort.');
    }
  };

  const handleRemoveClassroomMember = async (classroomId: string, memberUserId: string) => {
    setErr('');
    try {
      await apiFetch(`/api/classrooms/${classroomId}/members/${memberUserId}`, { method: 'DELETE' });
      setMsg('Removed student from classroom.');
      await loadAccountData();
      await handleLoadClassroomDetail(classroomId);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to remove member.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
      {onNavigateRoute && <WorkspacePillarBar currentRoute="governance" onNavigate={onNavigateRoute} />}
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            {user.email} · <span className="capitalize">{user.role}</span>
          </p>
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100">
            Account & Governance Center
          </h1>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}
      {err && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {err}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profile & Localization */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Profile & Localization
          </h2>
          <div>
            <label htmlFor="prof-name" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Display Name
            </label>
            <input
              id="prof-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="prof-locale" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Language / Locale
              </label>
              <select
                id="prof-locale"
                value={locale}
                onChange={(e) => setLocale(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
              >
                <option value="en-US">English (US)</option>
                <option value="en-GB">English (UK)</option>
                <option value="es-ES">Español</option>
                <option value="fr-FR">Français</option>
                <option value="de-DE">Deutsch</option>
                <option value="ar-SA">العربية (RTL)</option>
              </select>
            </div>
            <div>
              <label htmlFor="prof-tz" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Timezone
              </label>
              <input
                id="prof-tz"
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
            Save Preferences
          </button>
        </form>

        {/* Notifications & Student Assignments */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-500" />
              Notifications & Assigned Assessments
            </h2>
            {notifications.some((n) => !n.isRead) && (
              <button
                type="button"
                onClick={async () => {
                  await apiFetch('/api/notifications/read', { method: 'POST' });
                  loadAccountData();
                }}
                className="text-xs text-blue-600 dark:text-sky-400 hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>

          {studentAssignments.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">Assigned to You</p>
              {studentAssignments.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{a.quizTitle}</p>
                    <p className="text-slate-500">Assigned by {a.instructorName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartQuiz(a.quizId)}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white"
                  >
                    Start
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500">No recent notifications.</p>
            ) : (
              notifications.slice(0, 5).map((n) => (
                <div key={n.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{n.title}</p>
                  <p className="mt-0.5 text-slate-500">{n.body}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Instructor & Organization Panels */}
      {(user.role === 'instructor' || user.role === 'organization' || user.role === 'admin') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-blue-500" />
              Classroom Assignment & Submissions
            </h2>
            <form onSubmit={handleAssignQuiz} className="flex flex-wrap gap-2">
              <select
                aria-label="Select quiz to assign"
                value={assignQuizId}
                onChange={(e) => setAssignQuizId(e.target.value)}
                className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              >
                {quizzes.map((q) => (
                  <option key={q.id} value={q.id}>{q.title}</option>
                ))}
              </select>
              <input
                type="email"
                required
                aria-label="Student email address"
                value={assignEmail}
                onChange={(e) => setAssignEmail(e.target.value)}
                placeholder="student@school.edu"
                className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white">
                Assign
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="text-xs text-slate-500">Export submissions for selected assessment</span>
              <button
                type="button"
                disabled={!assignQuizId}
                onClick={async () => {
                  setErr('');
                  try {
                    const token = getAuthToken();
                    const headers: Record<string, string> = {};
                    if (token) headers['Authorization'] = `Bearer ${token}`;
                    const res = await fetch(`/api/instructor/quizzes/${assignQuizId}/gradebook.csv`, {
                      headers,
                      credentials: 'include',
                    });
                    if (!res.ok) {
                      const body = await res.json().catch(() => ({}));
                      throw new Error(body.error || `Export failed (${res.status})`);
                    }
                    const csvText = await res.text();
                    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `gradebook-${assignQuizId}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                    setMsg('Gradebook CSV exported.');
                  } catch (error) {
                    setErr(error instanceof Error ? error.message : 'Unable to export gradebook CSV.');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                Export Gradebook (CSV)
              </button>
            </div>

            {instructorOverview && instructorOverview.submissions.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-500">Recent Student Submissions</p>
                {instructorOverview.submissions.slice(0, 6).map((s) => (
                  <div key={s.id} className="flex justify-between text-xs py-1">
                    <span>{s.studentName} · {s.quizTitle}</span>
                    <span className="font-mono-tabular font-semibold">{s.percentage}%</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-500" />
              Organizations & Teams
            </h2>
            <form onSubmit={handleCreateOrg} className="flex gap-2">
              <input
                type="text"
                required
                aria-label="Organization name"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="Institution or Team Name"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
                Create Org
              </button>
            </form>
            {orgs.map((o) => (
              <div key={o.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex justify-between text-xs">
                <strong>{o.name}</strong>
                <span className="text-slate-500 capitalize">{o.orgRole} · {o.memberCount} members</span>
              </div>
            ))}
          </section>
        </div>
      )}

      {/* Classrooms & Cohorts */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-blue-600 dark:text-sky-400" />
              Classrooms &amp; Learning Cohorts ({classrooms.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Join an instructor cohort with a 6-character code or manage group rosters and classroom-scoped assessments.
            </p>
          </div>

          <form onSubmit={handleJoinClassroom} className="flex items-center gap-2">
            <input
              type="text"
              required
              maxLength={10}
              aria-label="Classroom join code"
              value={joinCohortCode}
              onChange={(e) => setJoinCohortCode(e.target.value.toUpperCase())}
              placeholder="Enter Join Code"
              className="w-36 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono-tabular uppercase"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              Join Cohort
            </button>
          </form>
        </div>

        {(user.role === 'instructor' || user.role === 'organization' || user.role === 'admin' || user.role === 'creator') && (
          <form onSubmit={handleCreateClassroom} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <input
              type="text"
              required
              aria-label="New classroom name"
              value={newCohortName}
              onChange={(e) => setNewCohortName(e.target.value)}
              placeholder="New cohort name (e.g. AP Physics Fall 2026)"
              className="sm:col-span-5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            />
            <input
              type="text"
              aria-label="New classroom description"
              value={newCohortDesc}
              onChange={(e) => setNewCohortDesc(e.target.value)}
              placeholder="Cohort syllabus or notes (optional)"
              className="sm:col-span-5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="sm:col-span-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:opacity-95 px-4 py-2 text-xs font-semibold text-white"
            >
              Create Cohort
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-2">
            {classrooms.length === 0 ? (
              <p className="text-xs text-slate-500">No classrooms yet. Join a cohort using an instructor code or create one above.</p>
            ) : (
              classrooms.map((c) => {
                const selected = activeClassroom?.classroom.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void handleLoadClassroomDetail(c.id)}
                    className={`w-full text-left rounded-lg border p-3.5 transition-colors space-y-1 ${
                      selected
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <strong className="text-slate-900 dark:text-slate-100 truncate">{c.name}</strong>
                      <span className="font-mono-tabular text-blue-600 dark:text-sky-400 shrink-0">
                        Code: {c.joinCode}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {c.instructorName} · {c.memberCount} members · Role: <span className="capitalize">{c.role}</span>
                    </p>
                  </button>
                );
              })
            )}
          </div>

          <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-4 space-y-4">
            {!activeClassroom ? (
              <p className="text-xs text-slate-500">Select a classroom on the left to inspect its roster, copy the invite code, or assign cohort assessments.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {activeClassroom.classroom.name}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      {activeClassroom.classroom.subject} · Instructor: {activeClassroom.classroom.instructorName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(activeClassroom.classroom.joinCode);
                      setMsg(`Copied join code ${activeClassroom.classroom.joinCode}.`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono-tabular font-semibold"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {activeClassroom.classroom.joinCode}
                  </button>
                </div>

                {(activeClassroom.classroom.role === 'instructor' || user.role === 'admin') && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Select quiz to batch assign to classroom"
                      value={cohortAssignQuizId}
                      onChange={(e) => setCohortAssignQuizId(e.target.value)}
                      className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                    >
                      {quizzes.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.title} ({q.visibility})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleBatchAssignClassroom(activeClassroom.classroom.id)}
                      className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      Assign to Cohort
                    </button>
                  </div>
                )}

                {activeClassroom.assignments.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Cohort Assignments ({activeClassroom.assignments.length})
                    </p>
                    {activeClassroom.assignments.map((a) => (
                      <div key={a.id} className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] px-3 py-2 text-xs">
                        <span className="font-medium truncate">{a.quizTitle}</span>
                        <button
                          type="button"
                          onClick={() => onStartQuiz(a.quizId)}
                          className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white shrink-0"
                        >
                          Open
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Roster ({activeClassroom.members.length})
                  </p>
                  <div className="max-h-40 overflow-y-auto space-y-1.5">
                    {activeClassroom.members.map((m) => (
                      <div key={m.userId} className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-semibold">{m.name}</span>
                          <span className="text-slate-500 ml-1.5">{m.email} · {m.role}</span>
                        </div>
                        {(activeClassroom.classroom.role === 'instructor' || user.role === 'admin') && m.role !== 'instructor' && (
                          <button
                            type="button"
                            aria-label={`Remove ${m.name} from classroom`}
                            onClick={() => void handleRemoveClassroomMember(activeClassroom.classroom.id, m.userId)}
                            className="text-slate-400 hover:text-red-500 p-1"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Admin Claim / Command Center */}
      {user.role !== 'admin' ? (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-500" />
            {adminClaimed ? 'Administrator Elevation' : 'First-Run Administrator Setup'}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {adminClaimed
              ? 'Enter the server administrator passcode to unlock platform moderation and audit controls.'
              : 'No platform administrator has been claimed yet. Choose an administrator passcode (minimum 8 characters) to claim initial admin privileges.'}
          </p>
          <form onSubmit={handleClaimAdmin} className="flex flex-wrap gap-2 max-w-md">
            <input
              type="password"
              required
              minLength={8}
              aria-label="Administrator passcode"
              value={adminPasscode}
              onChange={(e) => setAdminPasscode(e.target.value)}
              placeholder={adminClaimed ? 'Enter admin passcode' : 'Set initial admin passcode'}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            />
            <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
              {adminClaimed ? 'Verify Admin' : 'Claim Admin Access'}
            </button>
          </form>
        </section>
      ) : (
        adminData && (
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-blue-500" />
                Admin Command Center
              </h2>
              <label className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Filter users, quizzes, and audit logs"
                  value={adminFilter}
                  onChange={(e) => setAdminFilter(e.target.value)}
                  placeholder="Filter users, quizzes, or logs..."
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs w-64"
                />
              </label>
            </div>

            {(() => {
              const q = adminFilter.trim().toLowerCase();
              const filteredUsers = q
                ? adminData.users.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.role.toLowerCase().includes(q))
                : adminData.users;
              const filteredQuizzes = q
                ? adminData.quizzes.filter((qz) => qz.title.toLowerCase().includes(q) || qz.creatorName.toLowerCase().includes(q) || qz.moderationStatus.toLowerCase().includes(q))
                : adminData.quizzes;
              const filteredLogs = q
                ? adminData.auditLogs.filter((log) => log.action.toLowerCase().includes(q) || log.targetType.toLowerCase().includes(q) || log.targetId.toLowerCase().includes(q))
                : adminData.auditLogs;

              return (
                <>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold">Users & Roles ({filteredUsers.length})</h3>
                      <div className="max-h-60 overflow-y-auto space-y-2">
                        {filteredUsers.map((u) => (
                          <div key={u.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs">
                            <span className="truncate">{u.name} ({u.email})</span>
                            <select
                              aria-label={`Role for ${u.email}`}
                              value={u.role}
                              onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                            >
                              <option value="student">student</option>
                              <option value="creator">creator</option>
                              <option value="instructor">instructor</option>
                              <option value="organization">organization</option>
                              <option value="admin">admin</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold">Quiz Moderation ({filteredQuizzes.length})</h3>
                      <div className="max-h-60 overflow-y-auto space-y-2">
                        {filteredQuizzes.map((qz) => (
                          <div key={qz.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs">
                            <span className="truncate">{qz.title} · {qz.creatorName}</span>
                            <select
                              aria-label={`Moderation status for ${qz.title}`}
                              value={qz.moderationStatus}
                              onChange={(e) => handleModerateQuiz(qz.id, e.target.value)}
                              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                            >
                              <option value="approved">approved</option>
                              <option value="flagged">flagged</option>
                              <option value="removed">removed</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                    <h3 className="text-sm font-semibold">Recent Audit Logs ({filteredLogs.length})</h3>
                    <div className="max-h-48 overflow-y-auto space-y-1 text-xs font-mono-tabular text-slate-500">
                      {filteredLogs.map((log) => (
                        <div key={log.id} className="flex justify-between gap-4 py-1 border-b border-slate-100 dark:border-slate-800/60">
                          <span>{log.action} · {log.targetType}:{log.targetId.slice(0, 14)}</span>
                          <span>{new Date(log.createdAt).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              );
            })()}
          </section>
        )
      )}

      {user.role === 'admin' && <AdminObservabilityPanel />}

      {/* Google Chat Workspace Integration */}
      <GoogleChatPanel quizzes={quizzes} />

      {/* Privacy & Data Governance */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Privacy & Data Governance
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Export a portable copy of your profile, assessments, attempts, and certificates, or permanently delete your account.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={async () => {
              setErr('');
              try {
                const data = await apiFetch<Record<string, unknown>>('/api/privacy/export');
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'quizverse-nexus-data-export.json';
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
                setMsg('Personal data export downloaded.');
              } catch (error) {
                setErr(error instanceof Error ? error.message : 'Export failed.');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            Export My Data (JSON)
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-900 px-3.5 py-2 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Account
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  setErr('');
                  try {
                    await apiFetch('/api/privacy/account', { method: 'DELETE' });
                    setAuthToken(null);
                    onUserUpdated(null);
                  } catch (error) {
                    setErr(error instanceof Error ? error.message : 'Account deletion failed.');
                    setDeleting(false);
                  }
                }}
                className="rounded-lg bg-red-600 hover:bg-red-700 px-3.5 py-2 text-xs font-semibold text-white"
              >
                {deleting ? 'Deleting...' : 'Confirm Permanent Deletion'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
