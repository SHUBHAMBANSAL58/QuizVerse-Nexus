import { db } from '../db';
import {
  NEXUS_MODE_PROFILES,
  NEXUS_PERMISSION_SCOPES,
  type NexusModeId,
  type NexusPermissionScope,
} from '../../src/lib/nexusPrimeCore';

import {
  TITAN_OPERATION_MODES,
  type TitanModeId,
} from '../../src/lib/titanEngines';

export type AnyNexusModeId = NexusModeId | TitanModeId;

export interface NexusPersonalizationProfile {
  userId: string;
  mode: AnyNexusModeId;
  voiceName: 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';
  speakingRate: number;
  toneStyle: 'concise' | 'balanced' | 'socratic' | 'encouraging' | 'rigorous';
  language: string;
  detailLevel: 'brief' | 'balanced' | 'deep';
  responseSpeed: 'fast' | 'balanced' | 'thorough';
  visualTheme: 'auto' | 'dark' | 'light';
  motionLevel: 'full' | 'reduced' | '2d';
  proactivityLevel: 'off' | 'opt_in' | 'active';
  autoMemoryEnabled: boolean;
  memoryRetentionDays: number;
  avatarFinish: 'obsidian' | 'sapphire' | 'amber' | 'emerald';
  showAvatar: boolean;
  deckLayout: 'cinematic' | 'compact';
  updatedAt: string;
}

const VALID_MODES = new Set<AnyNexusModeId>([
  ...NEXUS_MODE_PROFILES.map((m) => m.id),
  ...TITAN_OPERATION_MODES.map((m) => m.id),
]);
const VALID_VOICES = new Set(['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir']);
const VALID_AVATAR_FINISHES = new Set(['obsidian', 'sapphire', 'amber', 'emerald']);
const VALID_SCOPES = new Set<NexusPermissionScope>(NEXUS_PERMISSION_SCOPES.map((s) => s.scope));

export function listUserPermissions(userId: string): Array<{
  scope: NexusPermissionScope;
  label: string;
  description: string;
  granted: boolean;
  updatedAt: string | null;
}> {
  const rows = db
    .prepare('SELECT scope, granted, updated_at FROM nexus_permissions WHERE user_id = ?')
    .all(userId) as Array<{ scope: string; granted: number; updated_at: string }>;

  const rowMap = new Map(rows.map((r) => [r.scope, { granted: Boolean(r.granted), updatedAt: r.updated_at }]));
  return NEXUS_PERMISSION_SCOPES.map((def) => {
    const found = rowMap.get(def.scope);
    return {
      scope: def.scope,
      label: def.label,
      description: def.description,
      granted: found ? found.granted : def.defaultGranted,
      updatedAt: found ? found.updatedAt : null,
    };
  });
}

export function getUserGrantedScopes(userId: string): Set<NexusPermissionScope> {
  const perms = listUserPermissions(userId);
  return new Set(perms.filter((p) => p.granted).map((p) => p.scope));
}

export function setUserPermissionScope(
  userId: string,
  scope: NexusPermissionScope,
  granted: boolean,
): Array<{
  scope: NexusPermissionScope;
  label: string;
  description: string;
  granted: boolean;
  updatedAt: string | null;
}> {
  if (!VALID_SCOPES.has(scope)) {
    throw new Error(`Unsupported permission scope: ${scope}`);
  }
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO nexus_permissions (user_id, scope, granted, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, scope) DO UPDATE SET granted = excluded.granted, updated_at = excluded.updated_at
  `).run(userId, scope, granted ? 1 : 0, now);

  return listUserPermissions(userId);
}

export function getPersonalizationProfile(userId: string): NexusPersonalizationProfile {
  const row = db
    .prepare('SELECT * FROM nexus_personalization WHERE user_id = ?')
    .get(userId) as Record<string, unknown> | undefined;

  if (!row) {
    return {
      userId,
      mode: 'commander',
      voiceName: 'Zephyr',
      speakingRate: 1.0,
      toneStyle: 'balanced',
      language: 'en-US',
      detailLevel: 'balanced',
      responseSpeed: 'balanced',
      visualTheme: 'auto',
      motionLevel: 'full',
      proactivityLevel: 'opt_in',
      autoMemoryEnabled: false,
      memoryRetentionDays: 90,
      avatarFinish: 'obsidian',
      showAvatar: true,
      deckLayout: 'cinematic',
      updatedAt: new Date().toISOString(),
    };
  }

  const rawMode = String(row.mode || 'commander') as AnyNexusModeId;
  const rawVoice = String(row.voice_name || 'Zephyr');
  const rawFinish = String(row.avatar_finish || 'obsidian');
  return {
    userId,
    mode: VALID_MODES.has(rawMode) ? rawMode : 'commander',
    voiceName: (VALID_VOICES.has(rawVoice) ? rawVoice : 'Zephyr') as NexusPersonalizationProfile['voiceName'],
    speakingRate: Math.max(0.7, Math.min(1.5, Number(row.speaking_rate) || 1.0)),
    toneStyle: (['concise', 'balanced', 'socratic', 'encouraging', 'rigorous'].includes(String(row.tone_style))
      ? String(row.tone_style)
      : 'balanced') as NexusPersonalizationProfile['toneStyle'],
    language: String(row.language || 'en-US').slice(0, 16),
    detailLevel: (['brief', 'balanced', 'deep'].includes(String(row.detail_level))
      ? String(row.detail_level)
      : 'balanced') as NexusPersonalizationProfile['detailLevel'],
    responseSpeed: (['fast', 'balanced', 'thorough'].includes(String(row.response_speed))
      ? String(row.response_speed)
      : 'balanced') as NexusPersonalizationProfile['responseSpeed'],
    visualTheme: (['auto', 'dark', 'light'].includes(String(row.visual_theme))
      ? String(row.visual_theme)
      : 'auto') as NexusPersonalizationProfile['visualTheme'],
    motionLevel: (['full', 'reduced', '2d'].includes(String(row.motion_level))
      ? String(row.motion_level)
      : 'full') as NexusPersonalizationProfile['motionLevel'],
    proactivityLevel: (['off', 'opt_in', 'active'].includes(String(row.proactivity_level))
      ? String(row.proactivity_level)
      : 'opt_in') as NexusPersonalizationProfile['proactivityLevel'],
    autoMemoryEnabled: Boolean(row.auto_memory_enabled),
    memoryRetentionDays: Math.max(7, Math.min(3650, Number(row.memory_retention_days) || 90)),
    avatarFinish: (VALID_AVATAR_FINISHES.has(rawFinish)
      ? rawFinish
      : 'obsidian') as NexusPersonalizationProfile['avatarFinish'],
    showAvatar: row.show_avatar === undefined || row.show_avatar === null ? true : Boolean(row.show_avatar),
    deckLayout: String(row.deck_layout) === 'compact' ? 'compact' : 'cinematic',
    updatedAt: String(row.updated_at),
  };
}

export function updatePersonalizationProfile(
  userId: string,
  patch: Partial<Omit<NexusPersonalizationProfile, 'userId' | 'updatedAt'>>,
): NexusPersonalizationProfile {
  const current = getPersonalizationProfile(userId);
  const next: NexusPersonalizationProfile = {
    userId,
    mode: patch.mode && VALID_MODES.has(patch.mode) ? patch.mode : current.mode,
    voiceName:
      patch.voiceName && VALID_VOICES.has(patch.voiceName) ? patch.voiceName : current.voiceName,
    speakingRate:
      typeof patch.speakingRate === 'number' && Number.isFinite(patch.speakingRate)
        ? Math.max(0.7, Math.min(1.5, Math.round(patch.speakingRate * 100) / 100))
        : current.speakingRate,
    toneStyle:
      patch.toneStyle &&
      ['concise', 'balanced', 'socratic', 'encouraging', 'rigorous'].includes(patch.toneStyle)
        ? patch.toneStyle
        : current.toneStyle,
    language:
      typeof patch.language === 'string' && patch.language.trim()
        ? patch.language.trim().slice(0, 16)
        : current.language,
    detailLevel:
      patch.detailLevel && ['brief', 'balanced', 'deep'].includes(patch.detailLevel)
        ? patch.detailLevel
        : current.detailLevel,
    responseSpeed:
      patch.responseSpeed && ['fast', 'balanced', 'thorough'].includes(patch.responseSpeed)
        ? patch.responseSpeed
        : current.responseSpeed,
    visualTheme:
      patch.visualTheme && ['auto', 'dark', 'light'].includes(patch.visualTheme)
        ? patch.visualTheme
        : current.visualTheme,
    motionLevel:
      patch.motionLevel && ['full', 'reduced', '2d'].includes(patch.motionLevel)
        ? patch.motionLevel
        : current.motionLevel,
    proactivityLevel:
      patch.proactivityLevel && ['off', 'opt_in', 'active'].includes(patch.proactivityLevel)
        ? patch.proactivityLevel
        : current.proactivityLevel,
    autoMemoryEnabled:
      typeof patch.autoMemoryEnabled === 'boolean'
        ? patch.autoMemoryEnabled
        : current.autoMemoryEnabled,
    memoryRetentionDays:
      typeof patch.memoryRetentionDays === 'number' && Number.isFinite(patch.memoryRetentionDays)
        ? Math.max(7, Math.min(3650, Math.round(patch.memoryRetentionDays)))
        : current.memoryRetentionDays,
    avatarFinish:
      patch.avatarFinish && VALID_AVATAR_FINISHES.has(patch.avatarFinish)
        ? patch.avatarFinish
        : current.avatarFinish,
    showAvatar: typeof patch.showAvatar === 'boolean' ? patch.showAvatar : current.showAvatar,
    deckLayout:
      patch.deckLayout === 'compact' || patch.deckLayout === 'cinematic'
        ? patch.deckLayout
        : current.deckLayout,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(`
    INSERT INTO nexus_personalization (
      user_id, mode, voice_name, speaking_rate, tone_style, language, detail_level,
      response_speed, visual_theme, motion_level, proactivity_level, auto_memory_enabled,
      memory_retention_days, avatar_finish, show_avatar, deck_layout, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      mode = excluded.mode,
      voice_name = excluded.voice_name,
      speaking_rate = excluded.speaking_rate,
      tone_style = excluded.tone_style,
      language = excluded.language,
      detail_level = excluded.detail_level,
      response_speed = excluded.response_speed,
      visual_theme = excluded.visual_theme,
      motion_level = excluded.motion_level,
      proactivity_level = excluded.proactivity_level,
      auto_memory_enabled = excluded.auto_memory_enabled,
      memory_retention_days = excluded.memory_retention_days,
      avatar_finish = excluded.avatar_finish,
      show_avatar = excluded.show_avatar,
      deck_layout = excluded.deck_layout,
      updated_at = excluded.updated_at
  `).run(
    next.userId,
    next.mode,
    next.voiceName,
    next.speakingRate,
    next.toneStyle,
    next.language,
    next.detailLevel,
    next.responseSpeed,
    next.visualTheme,
    next.motionLevel,
    next.proactivityLevel,
    next.autoMemoryEnabled ? 1 : 0,
    next.memoryRetentionDays,
    next.avatarFinish,
    next.showAvatar ? 1 : 0,
    next.deckLayout,
    next.updatedAt,
  );

  return next;
}

export function getSeparatedMemoryOverview(userId: string, activeConversationId?: string) {
  const nowIso = new Date().toISOString();

  // Purge expired persistent memories lazily
  db.prepare('DELETE FROM learning_memories WHERE user_id = ? AND expires_at IS NOT NULL AND expires_at <= ?').run(
    userId,
    nowIso,
  );

  const temporaryContext = activeConversationId
    ? (db
        .prepare(
          'SELECT id, role, content, created_at as createdAt FROM nexus_messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 12',
        )
        .all(activeConversationId, userId) as Array<Record<string, unknown>>)
    : [];

  const persistentMemories = db
    .prepare(
      'SELECT id, memory_type as memoryType, topic, content, source, expires_at as expiresAt, user_approved as userApproved, updated_at as updatedAt, created_at as createdAt FROM learning_memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT 80',
    )
    .all(userId) as Array<Record<string, unknown>>;

  const activityHistory = db
    .prepare(
      `SELECT a.id as attemptId, a.quiz_id as quizId, q.title as quizTitle, q.category as category,
              a.percentage, a.passed, COALESCE(a.submitted_at, a.started_at) as recordedAt
       FROM attempts a
       JOIN quizzes q ON q.id = a.quiz_id
       WHERE a.user_id = ? AND a.status IN ('submitted', 'expired')
       ORDER BY recordedAt DESC
       LIMIT 20`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  const institutionalRecords = {
    certificates: db
      .prepare(
        'SELECT id, cert_code as certCode, quiz_title as quizTitle, score_pct as scorePct, issued_at as issuedAt FROM certificates WHERE user_id = ? ORDER BY issued_at DESC LIMIT 20',
      )
      .all(userId),
    classrooms: db
      .prepare(
        `SELECT c.id, c.name, c.subject, cm.role
         FROM classroom_members cm
         JOIN classrooms c ON c.id = cm.classroom_id
         WHERE cm.user_id = ?`,
      )
      .all(userId),
  };

  return {
    temporaryContext: temporaryContext.reverse(),
    persistentMemories: persistentMemories.map((m) => ({
      ...m,
      userApproved: Boolean(m.userApproved),
    })),
    activityHistory,
    institutionalRecords,
  };
}
