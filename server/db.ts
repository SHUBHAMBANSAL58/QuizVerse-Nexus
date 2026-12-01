import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const defaultDataDir = path.resolve(process.cwd(), 'data');
const dbPath = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(defaultDataDir, 'quizverse.db');
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','creator','instructor','organization','admin')),
      xp INTEGER NOT NULL DEFAULT 0,
      streak_days INTEGER NOT NULL DEFAULT 0,
      last_active_date TEXT,
      locale TEXT NOT NULL DEFAULT 'en-US',
      timezone TEXT NOT NULL DEFAULT 'UTC',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS org_members (
      org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      org_role TEXT NOT NULL DEFAULT 'member',
      PRIMARY KEY (org_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      org_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'General',
      difficulty TEXT NOT NULL DEFAULT 'intermediate' CHECK (difficulty IN ('beginner','intermediate','advanced')),
      instructions TEXT NOT NULL DEFAULT '',
      duration_minutes INTEGER NOT NULL DEFAULT 15,
      passing_score INTEGER NOT NULL DEFAULT 60,
      max_attempts INTEGER NOT NULL DEFAULT 0,
      is_published INTEGER NOT NULL DEFAULT 0,
      visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private','classroom')),
      randomize_questions INTEGER NOT NULL DEFAULT 0,
      randomize_options INTEGER NOT NULL DEFAULT 0,
      negative_marking INTEGER NOT NULL DEFAULT 0,
      partial_credit INTEGER NOT NULL DEFAULT 0,
      result_visibility TEXT NOT NULL DEFAULT 'immediate_with_answers' CHECK (result_visibility IN ('immediate_with_answers','score_only','after_review')),
      available_from TEXT,
      available_until TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      resources_json TEXT NOT NULL DEFAULT '[]',
      moderation_status TEXT NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('approved','flagged','removed')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      quiz_id TEXT REFERENCES quizzes(id) ON DELETE CASCADE,
      creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL DEFAULT 'multiple_choice',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      options_json TEXT NOT NULL DEFAULT '[]',
      matching_pairs_json TEXT NOT NULL DEFAULT '[]',
      correct_answer_json TEXT NOT NULL DEFAULT '""',
      explanation TEXT NOT NULL DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT 'intermediate' CHECK (difficulty IN ('beginner','intermediate','advanced')),
      topic TEXT NOT NULL DEFAULT 'General',
      subtopic TEXT NOT NULL DEFAULT '',
      marks REAL NOT NULL DEFAULT 1,
      negative_marks REAL NOT NULL DEFAULT 0,
      partial_credit INTEGER NOT NULL DEFAULT 0,
      time_limit_sec INTEGER,
      media_url TEXT NOT NULL DEFAULT '',
      media_type TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      learning_objective TEXT NOT NULL DEFAULT '',
      in_question_bank INTEGER NOT NULL DEFAULT 0,
      is_ai_draft INTEGER NOT NULL DEFAULT 0,
      ai_source_ref TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','submitted','expired')),
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      submitted_at TEXT,
      time_taken_sec INTEGER NOT NULL DEFAULT 0,
      total_marks REAL NOT NULL DEFAULT 0,
      earned_marks REAL NOT NULL DEFAULT 0,
      percentage REAL NOT NULL DEFAULT 0,
      passed INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      incorrect_count INTEGER NOT NULL DEFAULT 0,
      unanswered_count INTEGER NOT NULL DEFAULT 0,
      question_order_json TEXT NOT NULL DEFAULT '[]',
      answers_json TEXT NOT NULL DEFAULT '{}',
      analysis_json TEXT NOT NULL DEFAULT '{}',
      integrity_events_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id TEXT PRIMARY KEY,
      cert_code TEXT NOT NULL UNIQUE,
      attempt_id TEXT NOT NULL UNIQUE REFERENCES attempts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      recipient_name TEXT NOT NULL,
      quiz_title TEXT NOT NULL,
      score_pct REAL NOT NULL,
      issued_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS achievements (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      badge_key TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      awarded_at TEXT NOT NULL,
      UNIQUE (user_id, badge_key)
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (quiz_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, quiz_id)
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      instructor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_email TEXT NOT NULL,
      due_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'info',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_generations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL,
      topic TEXT NOT NULL,
      model TEXT NOT NULL,
      question_count INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shared_results (
      id TEXT PRIMARY KEY,
      share_token TEXT NOT NULL UNIQUE,
      attempt_id TEXT NOT NULL UNIQUE REFERENCES attempts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_name TEXT NOT NULL,
      quiz_id TEXT NOT NULL,
      quiz_title TEXT NOT NULL,
      category TEXT NOT NULL,
      percentage REAL NOT NULL,
      earned_marks REAL NOT NULL,
      total_marks REAL NOT NULL,
      grade_label TEXT NOT NULL,
      passed INTEGER NOT NULL,
      correct_count INTEGER NOT NULL,
      incorrect_count INTEGER NOT NULL,
      unanswered_count INTEGER NOT NULL,
      time_taken_sec INTEGER NOT NULL,
      topic_breakdown_json TEXT NOT NULL DEFAULT '[]',
      certificate_code TEXT,
      submitted_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS difficulty_ratings (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      perceived_difficulty INTEGER NOT NULL CHECK (perceived_difficulty BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (quiz_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS peer_reviews (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      reviewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reviewer_name TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      clarity_score INTEGER NOT NULL CHECK (clarity_score BETWEEN 1 AND 5),
      accuracy_score INTEGER NOT NULL CHECK (accuracy_score BETWEEN 1 AND 5),
      feedback TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (quiz_id, reviewer_id)
    );

    CREATE TABLE IF NOT EXISTS daily_checkins (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date_iso TEXT NOT NULL,
      reflection TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (user_id, date_iso)
    );

    CREATE TABLE IF NOT EXISTS community_polls (
      id TEXT PRIMARY KEY,
      question TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Platform',
      options_json TEXT NOT NULL,
      closes_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      poll_id TEXT NOT NULL REFERENCES community_polls(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      option_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (poll_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS quiz_duels (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      quiz_title TEXT NOT NULL,
      challenger_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      challenger_name TEXT NOT NULL,
      opponent_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      opponent_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','completed','declined')),
      challenger_score INTEGER NOT NULL DEFAULT 0,
      opponent_score INTEGER NOT NULL DEFAULT 0,
      winner_id TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS duel_stats (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      draws INTEGER NOT NULL DEFAULT 0,
      duel_points INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_challenge_claims (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date_iso TEXT NOT NULL,
      quiz_id TEXT NOT NULL,
      claim_type TEXT NOT NULL CHECK (claim_type IN ('quiz_bonus','daily_trio_bonus')),
      xp_awarded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE (user_id, date_iso, claim_type, quiz_id)
    );

    CREATE TABLE IF NOT EXISTS ai_call_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      task_type TEXT NOT NULL,
      agent_id TEXT NOT NULL DEFAULT 'router',
      model TEXT NOT NULL,
      prompt_version TEXT NOT NULL DEFAULT 'v1',
      cache_hit INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('success','cached','error','circuit_open')),
      latency_ms INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      error_code TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS domain_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','processed','failed')),
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      processed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS feature_flags (
      key TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      rollout_pct INTEGER NOT NULL DEFAULT 100 CHECK (rollout_pct BETWEEN 0 AND 100),
      description TEXT NOT NULL DEFAULT '',
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS learning_memories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      memory_type TEXT NOT NULL CHECK (memory_type IN ('goal','topic_note','misconception','preference','revision_plan')),
      topic TEXT NOT NULL DEFAULT 'General',
      content TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'user',
      private_only INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_council_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      topic TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'quiz_pipeline',
      status TEXT NOT NULL CHECK (status IN ('completed','partial','failed')),
      agent_trace_json TEXT NOT NULL DEFAULT '[]',
      result_json TEXT NOT NULL DEFAULT '{}',
      latency_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mastery_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      attempt_id TEXT NOT NULL,
      quiz_id TEXT NOT NULL,
      quiz_title TEXT NOT NULL,
      category TEXT NOT NULL,
      percentage REAL NOT NULL,
      earned_marks REAL NOT NULL DEFAULT 0,
      total_marks REAL NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS privacy_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      memory_retention_days INTEGER NOT NULL DEFAULT 180,
      share_anonymized_pulse INTEGER NOT NULL DEFAULT 1,
      store_teach_back_memories INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      in_app_milestones INTEGER NOT NULL DEFAULT 1,
      duel_invites INTEGER NOT NULL DEFAULT 1,
      study_room_alerts INTEGER NOT NULL DEFAULT 1,
      weekly_digest INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS developer_api_keys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      scopes_json TEXT NOT NULL DEFAULT '[]',
      last_used_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS developer_webhooks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      events_json TEXT NOT NULL DEFAULT '[]',
      secret_hash TEXT NOT NULL,
      secret_hint TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      last_status_code INTEGER,
      last_delivered_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classrooms (
      id TEXT PRIMARY KEY,
      instructor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT 'General',
      join_code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classroom_members (
      classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('instructor','student')),
      joined_at TEXT NOT NULL,
      PRIMARY KEY (classroom_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS quiz_versions (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      summary TEXT NOT NULL DEFAULT '',
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tournaments (
      id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      starts_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','live','completed')),
      max_participants INTEGER NOT NULL DEFAULT 32,
      room_code TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tournament_participants (
      tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      best_percentage REAL NOT NULL DEFAULT 0,
      rank INTEGER,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (tournament_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_quizzes_published ON quizzes(is_published, visibility, moderation_status);
    CREATE INDEX IF NOT EXISTS idx_questions_quiz ON questions(quiz_id, position);
    CREATE INDEX IF NOT EXISTS idx_questions_bank ON questions(in_question_bank, topic, difficulty);
    CREATE INDEX IF NOT EXISTS idx_attempts_user ON attempts(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_attempts_quiz ON attempts(quiz_id, status);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_shared_results_token ON shared_results(share_token);
    CREATE INDEX IF NOT EXISTS idx_duels_users ON quiz_duels(challenger_id, opponent_id, status);
    CREATE INDEX IF NOT EXISTS idx_daily_claims_user_date ON daily_challenge_claims(user_id, date_iso);
    CREATE INDEX IF NOT EXISTS idx_ai_call_logs_created ON ai_call_logs(created_at, task_type, status);
    CREATE INDEX IF NOT EXISTS idx_domain_events_type ON domain_events(event_type, created_at);
    CREATE INDEX IF NOT EXISTS idx_learning_memories_user ON learning_memories(user_id, memory_type, updated_at);
    CREATE INDEX IF NOT EXISTS idx_ai_council_runs_user ON ai_council_runs(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_mastery_history_user ON mastery_history(user_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_developer_keys_user ON developer_api_keys(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_developer_webhooks_user ON developer_webhooks(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_classrooms_instructor ON classrooms(instructor_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_classroom_members_user ON classroom_members(user_id, classroom_id);
    CREATE INDEX IF NOT EXISTS idx_quiz_versions_quiz ON quiz_versions(quiz_id, version_number);
    CREATE INDEX IF NOT EXISTS idx_tournaments_status ON tournaments(status, starts_at);

    CREATE TABLE IF NOT EXISTS nexus_conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'tutor',
      state TEXT NOT NULL DEFAULT 'IDLE',
      summary TEXT NOT NULL DEFAULT '',
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nexus_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES nexus_conversations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user','assistant','system','tool')),
      content TEXT NOT NULL,
      state_at_emit TEXT NOT NULL DEFAULT 'COMPLETED',
      model TEXT NOT NULL DEFAULT '',
      citations_json TEXT NOT NULL DEFAULT '[]',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nexus_tasks (
      id TEXT PRIMARY KEY,
      conversation_id TEXT REFERENCES nexus_conversations(id) ON DELETE SET NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      goal TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'tutor',
      state TEXT NOT NULL DEFAULT 'IDLE',
      requires_approval INTEGER NOT NULL DEFAULT 0,
      approval_reason TEXT NOT NULL DEFAULT '',
      resource_estimate_json TEXT NOT NULL DEFAULT '{}',
      verification_json TEXT NOT NULL DEFAULT '{}',
      completion_summary TEXT NOT NULL DEFAULT '',
      next_steps_json TEXT NOT NULL DEFAULT '[]',
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nexus_task_steps (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES nexus_tasks(id) ON DELETE CASCADE,
      step_index INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      agent_role TEXT NOT NULL DEFAULT 'ORCHESTRATOR',
      tool_name TEXT NOT NULL DEFAULT '',
      args_json TEXT NOT NULL DEFAULT '{}',
      depends_on_json TEXT NOT NULL DEFAULT '[]',
      requires_approval INTEGER NOT NULL DEFAULT 0,
      approved INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approval_required','running','verifying','completed','skipped','failed','cancelled','interrupted')),
      output_json TEXT NOT NULL DEFAULT '{}',
      verification_notes TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      started_at TEXT,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS nexus_tool_invocations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT REFERENCES nexus_tasks(id) ON DELETE SET NULL,
      step_id TEXT,
      idempotency_key TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      category TEXT NOT NULL,
      required_scope TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending_approval','approved','executed','blocked_permission','rejected','failed','verified')),
      args_json TEXT NOT NULL DEFAULT '{}',
      result_json TEXT NOT NULL DEFAULT '{}',
      verification_status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (user_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS nexus_permissions (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL,
      granted INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, scope)
    );

    CREATE TABLE IF NOT EXISTS nexus_personalization (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL DEFAULT 'tutor',
      voice_name TEXT NOT NULL DEFAULT 'Zephyr',
      speaking_rate REAL NOT NULL DEFAULT 1.0,
      tone_style TEXT NOT NULL DEFAULT 'balanced',
      language TEXT NOT NULL DEFAULT 'en-US',
      detail_level TEXT NOT NULL DEFAULT 'balanced',
      response_speed TEXT NOT NULL DEFAULT 'balanced',
      visual_theme TEXT NOT NULL DEFAULT 'auto',
      motion_level TEXT NOT NULL DEFAULT 'full',
      proactivity_level TEXT NOT NULL DEFAULT 'opt_in',
      auto_memory_enabled INTEGER NOT NULL DEFAULT 0,
      memory_retention_days INTEGER NOT NULL DEFAULT 90,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nexus_study_plans (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      focus_topics_json TEXT NOT NULL DEFAULT '[]',
      schedule_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','completed')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nexus_flashcards (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      topic TEXT NOT NULL,
      front TEXT NOT NULL,
      back TEXT NOT NULL,
      next_review_at TEXT NOT NULL,
      interval_days INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS titan_holodeck_scenes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      preset_id TEXT NOT NULL,
      scene_config_json TEXT NOT NULL,
      share_token TEXT NOT NULL UNIQUE,
      is_shared INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS titan_forged_skills (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('assessment_template','interactive_visualizer','study_widget','data_chart','simulation_preset')),
      stage TEXT NOT NULL DEFAULT 'sandbox' CHECK (stage IN ('specification','validated','sandbox','published','rejected')),
      spec_json TEXT NOT NULL,
      validation_report_json TEXT NOT NULL,
      approved INTEGER NOT NULL DEFAULT 0,
      published INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS titan_connectors (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK (provider IN ('github','google_workspace','microsoft_365','cloud_storage','lms_xapi','mcp_server')),
      label TEXT NOT NULL,
      scopes_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','revoked','degraded')),
      credential_hint TEXT NOT NULL DEFAULT '',
      endpoint_url TEXT NOT NULL DEFAULT '',
      last_health_check_at TEXT,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS titan_truth_audits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT REFERENCES nexus_tasks(id) ON DELETE SET NULL,
      subject TEXT NOT NULL,
      verdict TEXT NOT NULL CHECK (verdict IN ('verified','cautioned','failed')),
      confidence_score REAL NOT NULL DEFAULT 0,
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_nexus_conv_user ON nexus_conversations(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_nexus_msg_conv ON nexus_messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_nexus_task_user ON nexus_tasks(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_nexus_step_task ON nexus_task_steps(task_id, step_index);
    CREATE INDEX IF NOT EXISTS idx_nexus_tool_user ON nexus_tool_invocations(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_nexus_study_user ON nexus_study_plans(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_nexus_flash_user ON nexus_flashcards(user_id, next_review_at);
    CREATE INDEX IF NOT EXISTS idx_titan_holodeck_user ON titan_holodeck_scenes(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_titan_holodeck_share ON titan_holodeck_scenes(share_token);
    CREATE INDEX IF NOT EXISTS idx_titan_forge_user ON titan_forged_skills(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_titan_conn_user ON titan_connectors(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_titan_truth_user ON titan_truth_audits(user_id, created_at);
    CREATE TABLE IF NOT EXISTS omniverse_worlds (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      preset_id TEXT NOT NULL,
      prompt TEXT NOT NULL DEFAULT '',
      schema_json TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      versions_json TEXT NOT NULL DEFAULT '[]',
      is_public INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_multiverse_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT 'physics',
      branches_json TEXT NOT NULL,
      comparison_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_custom_agents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      goal TEXT NOT NULL,
      allowed_tools_json TEXT NOT NULL DEFAULT '[]',
      max_steps INTEGER NOT NULL DEFAULT 5,
      strict_grounding INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_arena_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_prompt TEXT NOT NULL,
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_digital_twins (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      domain TEXT NOT NULL,
      load_factor REAL NOT NULL DEFAULT 0.72,
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_iot_devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      twin_id TEXT NOT NULL REFERENCES omniverse_digital_twins(id) ON DELETE CASCADE,
      device_name TEXT NOT NULL,
      sensor_key TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT '',
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      last_value REAL,
      last_ingested_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_workflows (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      graph_json TEXT NOT NULL,
      last_run_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_spatial_rooms (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL UNIQUE,
      host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      host_name TEXT NOT NULL,
      title TEXT NOT NULL,
      world_id TEXT REFERENCES omniverse_worlds(id) ON DELETE SET NULL,
      is_private INTEGER NOT NULL DEFAULT 1,
      instructor_locked INTEGER NOT NULL DEFAULT 0,
      recording_enabled INTEGER NOT NULL DEFAULT 0,
      participants_json TEXT NOT NULL DEFAULT '[]',
      objects_json TEXT NOT NULL DEFAULT '[]',
      annotations_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_genesis_projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      goal TEXT NOT NULL,
      kind TEXT NOT NULL,
      stage TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      versions_json TEXT NOT NULL DEFAULT '[]',
      spec_json TEXT NOT NULL,
      approved INTEGER NOT NULL DEFAULT 0,
      published INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_time_machine_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS omniverse_marketplace_templates (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      author_name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('scene','character','agent','workflow','mission')),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      license TEXT NOT NULL DEFAULT 'CC-BY-4.0',
      payload_json TEXT NOT NULL,
      clones_count INTEGER NOT NULL DEFAULT 0,
      rating_sum INTEGER NOT NULL DEFAULT 0,
      rating_count INTEGER NOT NULL DEFAULT 0,
      is_public INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS flashcards (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      topic TEXT NOT NULL DEFAULT 'Study Notes',
      front TEXT NOT NULL,
      back TEXT NOT NULL,
      hint TEXT NOT NULL DEFAULT '',
      source_note_title TEXT NOT NULL DEFAULT 'Manual Study Notes',
      tags_json TEXT NOT NULL DEFAULT '[]',
      mastery_level INTEGER NOT NULL DEFAULT 0,
      review_count INTEGER NOT NULL DEFAULT 0,
      last_rating TEXT,
      next_review_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS peer_study_rooms (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL UNIQUE,
      host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      host_name TEXT NOT NULL,
      title TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT 'General Study',
      passcode_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','closed')),
      active_material_id TEXT,
      materials_json TEXT NOT NULL DEFAULT '[]',
      annotations_json TEXT NOT NULL DEFAULT '[]',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_omni_worlds_user ON omniverse_worlds(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_omni_multi_user ON omniverse_multiverse_runs(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_omni_agents_user ON omniverse_custom_agents(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_omni_arena_user ON omniverse_arena_runs(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_omni_twins_user ON omniverse_digital_twins(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_omni_iot_twin ON omniverse_iot_devices(twin_id, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_omni_workflows_user ON omniverse_workflows(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_omni_rooms_code ON omniverse_spatial_rooms(room_code, updated_at);
    CREATE INDEX IF NOT EXISTS idx_omni_genesis_user ON omniverse_genesis_projects(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_omni_timemachine_user ON omniverse_time_machine_events(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_omni_market_cat ON omniverse_marketplace_templates(category, is_public, clones_count);
    CREATE INDEX IF NOT EXISTS idx_flashcards_user ON flashcards(user_id, next_review_at);
    CREATE INDEX IF NOT EXISTS idx_peer_study_rooms_code ON peer_study_rooms(room_code, status, expires_at);
  `);

  ensureColumn('quizzes', 'extended_time', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('attempts', 'expert_mode', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('attempts', 'xp_multiplier', 'REAL NOT NULL DEFAULT 1');
  ensureColumn('attempts', 'confidence_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('assignments', 'classroom_id', 'TEXT');
  ensureColumn('developer_webhooks', 'secret_ciphertext', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('ai_call_logs', 'retry_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('ai_call_logs', 'fallback_used', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('ai_call_logs', 'estimated_cost_usd', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('questions', 'cognitive_level', "TEXT NOT NULL DEFAULT 'apply'");
  ensureColumn('questions', 'source_origin', "TEXT NOT NULL DEFAULT 'manual'");
  ensureColumn('questions', 'genome_tags_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('users', 'preferred_explanation_style', "TEXT NOT NULL DEFAULT 'detailed'");
  ensureColumn('learning_memories', 'occurrence_count', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('learning_memories', 'last_reviewed_at', 'TEXT');
  ensureColumn('learning_memories', 'expires_at', 'TEXT');
  ensureColumn('learning_memories', 'user_approved', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('nexus_tasks', 'completion_criteria_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('nexus_tasks', 'verification_requirements_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('nexus_tasks', 'handoff_log_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('nexus_personalization', 'avatar_finish', "TEXT NOT NULL DEFAULT 'obsidian'");
  ensureColumn('nexus_personalization', 'show_avatar', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('nexus_personalization', 'deck_layout', "TEXT NOT NULL DEFAULT 'cinematic'");

  seedFeatureFlags();
  seedInitialCatalog();
  seedCommunityPolls();
  seedOmniverseMarketplace();
}

function seedFeatureFlags() {
  const now = new Date().toISOString();
  const flags = [
    {
      key: 'response_cache_enabled',
      enabled: 1,
      rolloutPct: 100,
      description: 'Enable TTL response caching on deterministic AI explanations and draft audits.',
    },
    {
      key: 'memory_engine_enabled',
      enabled: 1,
      rolloutPct: 100,
      description: 'Allow learners to inspect, edit, export, and automatically track learning memory notes.',
    },
    {
      key: 'multimodal_vision_enabled',
      enabled: 1,
      rolloutPct: 100,
      description: 'Enable document section extraction and Gemini Vision diagram analysis in QuizStudio.',
    },
    {
      key: 'ai_council_enabled',
      enabled: 1,
      rolloutPct: 100,
      description: 'Enable multi-agent Nexus AI Council 2.0 sequential and parallel assessment pipeline.',
    },
    {
      key: 'stem_sandbox_enabled',
      enabled: 1,
      rolloutPct: 100,
      description: 'Enable isolated Web Worker code runner and interactive STEM simulation labs.',
    },
  ];
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO feature_flags (key, enabled, rollout_pct, description, updated_by, updated_at)
    VALUES (?, ?, ?, ?, 'system', ?)
  `);
  for (const f of flags) {
    stmt.run(f.key, f.enabled, f.rolloutPct, f.description, now);
  }
}

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function seedCommunityPolls() {
  const existingPolls = (db.prepare('SELECT COUNT(*) as cnt FROM community_polls').get() as { cnt: number }).cnt;
  if (existingPolls > 0) return;

  const now = new Date();
  const closesAt = new Date(now.getTime() + 14 * 86400000).toISOString();
  const createdAt = now.toISOString();

  const polls = [
    {
      id: 'poll-next-topic-pack',
      question: 'Which topic pack should be prioritized for next week’s Community Challenge?',
      category: 'Curriculum',
      options: [
        { id: 'opt-sys', label: 'System Design & Scalability' },
        { id: 'opt-ml', label: 'Applied Machine Learning' },
        { id: 'opt-sec', label: 'Cloud & Cryptography' },
        { id: 'opt-bio', label: 'Molecular & Cellular Biology' },
      ],
    },
    {
      id: 'poll-arena-format',
      question: 'What Live Arena mode helps you retain complex concepts best?',
      category: 'Platform',
      options: [
        { id: 'opt-duel', label: '1v1 Speed Quiz Duels' },
        { id: 'opt-study', label: 'Collaborative Study Rooms + Whiteboard' },
        { id: 'opt-expert', label: 'Expert Mode Timed Drills' },
      ],
    },
  ];

  const stmt = db.prepare(`
    INSERT INTO community_polls (id, question, category, options_json, closes_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const p of polls) {
    stmt.run(p.id, p.question, p.category, JSON.stringify(p.options), closesAt, createdAt);
  }
}

function seedInitialCatalog() {
  const existingQuizCount = (db.prepare('SELECT COUNT(*) as cnt FROM quizzes').get() as { cnt: number }).cnt;
  if (existingQuizCount > 0) return;

  const now = new Date().toISOString();
  const curatorId = 'system-curator-nexus';

  // Locked editorial curator account (cannot be signed into directly; owns starter public assessments)
  const salt = crypto.randomBytes(16).toString('hex');
  const lockedHash = `${salt}:${crypto.scryptSync(crypto.randomBytes(32).toString('hex'), salt, 64).toString('hex')}`;

  db.prepare(`
    INSERT OR IGNORE INTO users (id, name, email, password_hash, role, xp, streak_days, created_at)
    VALUES (?, ?, ?, ?, 'creator', 1250, 7, ?)
  `).run(curatorId, 'Dr. Elena Vance', 'curator@quizversenexus.internal', lockedHash, now);

  const quizzes = [
    {
      id: 'quiz-distributed-systems',
      title: 'Distributed Systems & Consensus Architecture',
      description: 'Evaluate mastery of CAP theorem trade-offs, Raft leader election, vector clocks, and fault-tolerant replication.',
      category: 'Computer Science',
      difficulty: 'advanced',
      instructions: 'Read each scenario carefully. Partial credit is enabled for multi-select questions; no negative marking applies.',
      durationMinutes: 20,
      passingScore: 70,
      partialCredit: 1,
      tags: ['Distributed Systems', 'Raft', 'CAP Theorem'],
      resources: [
        {
          title: 'Consensus Protocol Reference Sheet',
          type: 'study_guide',
          url: '',
          notes: 'Key invariants: Raft guarantees Election Safety, Log Matching, and Leader Completeness across quorum intersections.',
        },
      ],
      questions: [
        {
          id: 'q-ds-1',
          type: 'multiple_choice',
          title: 'Under the CAP theorem, when a network partition occurs in a distributed datastore, what fundamental trade-off must a system choose between?',
          options: [
            { id: 'a', text: 'Linearizable Consistency vs. High Availability' },
            { id: 'b', text: 'Durability vs. Encryption' },
            { id: 'c', text: 'Horizontal Sharding vs. Vertical Scaling' },
            { id: 'd', text: 'Asynchronous I/O vs. Thread Pooling' },
          ],
          correctAnswer: 'a',
          explanation: 'During a network partition (P), nodes cannot synchronize state across segments, forcing a choice between rejecting writes/reads (Consistency) or serving potentially stale data (Availability).',
          difficulty: 'intermediate',
          topic: 'Distributed Consensus',
          subtopic: 'CAP Theorem',
          marks: 2,
          learningObjective: 'Distinguish consistency and availability guarantees during partitions.',
        },
        {
          id: 'q-ds-2',
          type: 'multiple_select',
          title: 'Which properties are guaranteed by the Raft consensus protocol under normal leader operation? (Select all that apply)',
          options: [
            { id: 'a', text: 'At most one leader can be elected in a given term' },
            { id: 'b', text: 'Byzantine fault tolerance against malicious nodes' },
            { id: 'c', text: 'Committed log entries are never overwritten by future leaders' },
            { id: 'd', text: 'Zero network round-trips required for client writes' },
          ],
          correctAnswer: ['a', 'c'],
          explanation: 'Raft guarantees Election Safety (one leader per term) and Leader Completeness/State Machine Safety, though it assumes crash-recovery rather than Byzantine faults.',
          difficulty: 'advanced',
          topic: 'Distributed Consensus',
          subtopic: 'Raft',
          marks: 4,
          partialCredit: 1,
          learningObjective: 'Identify formal safety invariants of Raft.',
        },
        {
          id: 'q-ds-3',
          type: 'numeric',
          title: 'In a cluster of 7 Raft nodes, what is the minimum quorum size required to elect a leader and commit entries?',
          options: [],
          correctAnswer: { value: 4, tolerance: 0 },
          explanation: 'A majority quorum is floor(N / 2) + 1. For N = 7, floor(7 / 2) + 1 = 4 nodes.',
          difficulty: 'beginner',
          topic: 'Quorum Math',
          subtopic: 'Majority Consensus',
          marks: 2,
          learningObjective: 'Compute majority quorum thresholds.',
        },
        {
          id: 'q-ds-4',
          type: 'ordering',
          title: 'Order the stages of a standard Two-Phase Commit (2PC) transaction from initiation to completion.',
          options: [
            { id: '1', text: 'Coordinator sends Prepare request to all participants' },
            { id: '2', text: 'Participants write undo/redo logs and vote Yes or Abort' },
            { id: '3', text: 'Coordinator logs Commit decision upon unanimous Yes votes' },
            { id: '4', text: 'Participants apply commit, release locks, and send Ack' },
          ],
          correctAnswer: [
            'Coordinator sends Prepare request to all participants',
            'Participants write undo/redo logs and vote Yes or Abort',
            'Coordinator logs Commit decision upon unanimous Yes votes',
            'Participants apply commit, release locks, and send Ack',
          ],
          explanation: '2PC proceeds strictly through Prepare -> Vote -> Decision Log -> Commit/Ack so recovery remains deterministic.',
          difficulty: 'intermediate',
          topic: 'Distributed Transactions',
          subtopic: '2PC',
          marks: 4,
          partialCredit: 1,
          learningObjective: 'Sequence distributed commit protocol phases.',
        },
        {
          id: 'q-ds-5',
          type: 'true_false',
          title: 'True or False: Lamport logical clocks alone can determine whether two concurrent events had a causal relationship without comparing vector components.',
          options: [
            { id: 'true', text: 'True' },
            { id: 'false', text: 'False' },
          ],
          correctAnswer: 'false',
          explanation: 'Lamport timestamps guarantee A -> B implies L(A) < L(B), but L(A) < L(B) does NOT imply causality. Vector clocks are required to detect concurrency.',
          difficulty: 'intermediate',
          topic: 'Logical Time',
          subtopic: 'Lamport vs Vector Clocks',
          marks: 2,
          learningObjective: 'Contrast Lamport timestamps and vector clocks.',
        },
      ],
    },
    {
      id: 'quiz-quantum-foundations',
      title: 'Quantum Mechanics & Wave-Particle Foundations',
      description: 'Core conceptual and quantitative assessment on Planck quantization, Heisenberg uncertainty, and orbital wavefunctions.',
      category: 'Physics',
      difficulty: 'intermediate',
      instructions: 'Use standard SI constants where numeric values are requested. Formula reference notes are attached.',
      durationMinutes: 15,
      passingScore: 60,
      partialCredit: 0,
      tags: ['Quantum Physics', 'Wavefunctions', 'Uncertainty'],
      resources: [
        {
          title: 'Quantum Constants & Operators Formula Sheet',
          type: 'formula_sheet',
          url: '',
          notes: 'E = hf = hc/λ | Δx·Δp ≥ ħ/2 | Schrödinger: iħ ∂ψ/∂t = Ĥψ',
        },
      ],
      questions: [
        {
          id: 'q-qm-1',
          type: 'multiple_choice',
          title: 'What physical quantity is represented by |ψ(x, t)|² in Born’s statistical interpretation of the wavefunction?',
          options: [
            { id: 'a', text: 'Probability density of finding the particle at position x at time t' },
            { id: 'b', text: 'Instantaneous kinetic energy of the particle' },
            { id: 'c', text: 'Phase velocity of the matter wave' },
            { id: 'd', text: 'Magnetic dipole moment' },
          ],
          correctAnswer: 'a',
          explanation: 'Max Born showed that the squared modulus of the complex wavefunction gives the spatial probability density.',
          difficulty: 'beginner',
          topic: 'Wavefunctions',
          subtopic: 'Born Rule',
          marks: 2,
          learningObjective: 'Interpret wavefunction probability density.',
        },
        {
          id: 'q-qm-2',
          type: 'formula',
          title: 'Write the mathematical inequality expression for Heisenberg’s position-momentum uncertainty relation (use hbar for ħ, >= for ≥).',
          options: [],
          correctAnswer: ['dx*dp >= hbar/2', 'delta x * delta p >= hbar/2', 'Δx*Δp >= hbar/2'],
          explanation: 'The product of standard deviations in position and momentum satisfies Δx · Δp ≥ ħ/2.',
          difficulty: 'intermediate',
          topic: 'Uncertainty Principle',
          subtopic: 'Canonical Conjugates',
          marks: 3,
          learningObjective: 'State the canonical uncertainty inequality.',
        },
        {
          id: 'q-qm-3',
          type: 'matching',
          title: 'Match each quantum number to the atomic orbital property it governs.',
          options: [],
          matchingPairs: [
            { prompt: 'Principal (n)', match: 'Energy shell & radial size' },
            { prompt: 'Azimuthal (l)', match: 'Orbital angular momentum shape' },
            { prompt: 'Magnetic (m_l)', match: 'Spatial orientation in a field' },
            { prompt: 'Spin (m_s)', match: 'Intrinsic two-state angular momentum' },
          ],
          correctAnswer: {
            'Principal (n)': 'Energy shell & radial size',
            'Azimuthal (l)': 'Orbital angular momentum shape',
            'Magnetic (m_l)': 'Spatial orientation in a field',
            'Spin (m_s)': 'Intrinsic two-state angular momentum',
          },
          explanation: 'Each quantum number uniquely constrains shell energy, subshell geometry, orientation, and intrinsic spin.',
          difficulty: 'intermediate',
          topic: 'Atomic Structure',
          subtopic: 'Quantum Numbers',
          marks: 4,
          learningObjective: 'Classify the four electronic quantum numbers.',
        },
        {
          id: 'q-qm-4',
          type: 'fill_blank',
          title: 'The phenomenon where two particles share a non-separable quantum state regardless of spatial separation is called quantum ______.',
          options: [],
          correctAnswer: ['entanglement'],
          explanation: 'Quantum entanglement yields correlations between measurement outcomes that violate Bell inequalities.',
          difficulty: 'beginner',
          topic: 'Quantum Information',
          subtopic: 'Non-separability',
          marks: 2,
          learningObjective: 'Define quantum entanglement.',
        },
      ],
    },
    {
      id: 'quiz-applied-calculus',
      title: 'Applied Calculus & Linear Optimization',
      description: 'Test derivatives, eigenvalues, gradient descent intuition, and definite integration precision.',
      category: 'Mathematics',
      difficulty: 'intermediate',
      instructions: 'Numeric answers accept ±0.05 tolerance unless noted.',
      durationMinutes: 15,
      passingScore: 65,
      partialCredit: 1,
      tags: ['Calculus', 'Linear Algebra', 'Optimization'],
      resources: [],
      questions: [
        {
          id: 'q-math-1',
          type: 'numeric',
          title: 'Evaluate the definite integral ∫₀² (3x² + 2x) dx.',
          options: [],
          correctAnswer: { value: 12, tolerance: 0.01 },
          explanation: 'Antiderivative is x³ + x². Evaluated from 0 to 2: (8 + 4) - 0 = 12.',
          difficulty: 'beginner',
          topic: 'Integral Calculus',
          subtopic: 'Definite Integrals',
          marks: 2,
          learningObjective: 'Apply the Fundamental Theorem of Calculus.',
        },
        {
          id: 'q-math-2',
          type: 'multiple_choice',
          title: 'For a differentiable scalar function f(x, y), which vector points in the direction of steepest ascent?',
          options: [
            { id: 'a', text: 'The gradient vector ∇f(x, y)' },
            { id: 'b', text: 'The negative Hessian determinant' },
            { id: 'c', text: 'The curl of the tangent plane' },
            { id: 'd', text: 'The orthogonal null-space basis' },
          ],
          correctAnswer: 'a',
          explanation: 'By directional derivative properties, D_u f = ∇f · u is maximized when unit vector u aligns with ∇f.',
          difficulty: 'intermediate',
          topic: 'Multivariable Calculus',
          subtopic: 'Gradients',
          marks: 2,
          learningObjective: 'Identify steepest ascent direction.',
        },
        {
          id: 'q-math-3',
          type: 'code_output',
          title: 'What is the output printed by this Python-style matrix trace & determinant check?\nA = [[3, 0], [0, 5]]\nprint(trace(A) * det(A))',
          options: [],
          correctAnswer: ['120'],
          explanation: 'trace(A) = 3 + 5 = 8. det(A) = 3 * 5 = 15. Product = 8 * 15 = 120.',
          difficulty: 'intermediate',
          topic: 'Linear Algebra',
          subtopic: 'Eigenvalues & Trace',
          marks: 3,
          learningObjective: 'Compute trace and determinant of diagonal matrices.',
        },
        {
          id: 'q-math-4',
          type: 'true_false',
          title: 'True or False: Every real symmetric matrix has exclusively real eigenvalues and admits an orthogonal eigenbasis.',
          options: [
            { id: 'true', text: 'True' },
            { id: 'false', text: 'False' },
          ],
          correctAnswer: 'true',
          explanation: 'By the Spectral Theorem, real symmetric matrices are orthogonally diagonalizable with real eigenvalues.',
          difficulty: 'advanced',
          topic: 'Linear Algebra',
          subtopic: 'Spectral Theorem',
          marks: 3,
          learningObjective: 'Recall the Spectral Theorem.',
        },
      ],
    },
    {
      id: 'quiz-security-engineering',
      title: 'Application Security & Cryptography Essentials',
      description: 'Assess practical knowledge of password hashing, parameterized queries, CSRF mitigations, and least-privilege access.',
      category: 'Cybersecurity',
      difficulty: 'beginner',
      instructions: 'Designed for full-stack engineers reviewing defensive controls.',
      durationMinutes: 12,
      passingScore: 70,
      partialCredit: 1,
      tags: ['Security', 'OWASP', 'Cryptography'],
      resources: [],
      questions: [
        {
          id: 'q-sec-1',
          type: 'multiple_choice',
          title: 'Which database query pattern prevents SQL injection even when handling arbitrary user-supplied search strings?',
          options: [
            { id: 'a', text: 'Parameterized prepared statements with bound placeholders' },
            { id: 'b', text: 'Base64-encoding the raw SQL string before concatenation' },
            { id: 'c', text: 'Stripping single quotes via client-side JavaScript only' },
            { id: 'd', text: 'Increasing the database connection pool size' },
          ],
          correctAnswer: 'a',
          explanation: 'Prepared statements separate SQL structure from data parameters so user input cannot alter query syntax.',
          difficulty: 'beginner',
          topic: 'Injection Defense',
          subtopic: 'SQL Parameterization',
          marks: 2,
          learningObjective: 'Prevent SQL injection using prepared statements.',
        },
        {
          id: 'q-sec-2',
          type: 'multiple_select',
          title: 'Which algorithms are memory-hard or key-stretching functions suitable for storing user passwords? (Select all that apply)',
          options: [
            { id: 'a', text: 'Argon2id' },
            { id: 'b', text: 'scrypt' },
            { id: 'c', text: 'Unsalted SHA-256' },
            { id: 'd', text: 'MD5' },
          ],
          correctAnswer: ['a', 'b'],
          explanation: 'Argon2id and scrypt resist GPU/ASIC brute-force attacks through configurable work factors and memory hardness.',
          difficulty: 'intermediate',
          topic: 'Authentication Security',
          subtopic: 'Password Hashing',
          marks: 3,
          partialCredit: 1,
          learningObjective: 'Select appropriate password hashing KDFs.',
        },
        {
          id: 'q-sec-3',
          type: 'short_answer',
          title: 'What security principle dictates granting a user or service only the minimum permissions strictly required to perform its task?',
          options: [],
          correctAnswer: ['least privilege', 'principle of least privilege'],
          explanation: 'The Principle of Least Privilege limits blast radius if a credential or component is compromised.',
          difficulty: 'beginner',
          topic: 'Access Control',
          subtopic: 'Authorization',
          marks: 2,
          learningObjective: 'Define Principle of Least Privilege.',
        },
      ],
    },
  ];

  const insertQuiz = db.prepare(`
    INSERT INTO quizzes (
      id, creator_id, title, description, category, difficulty, instructions,
      duration_minutes, passing_score, max_attempts, is_published, visibility,
      randomize_questions, randomize_options, negative_marking, partial_credit,
      result_visibility, tags_json, resources_json, moderation_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 'public', 0, 0, 0, ?, 'immediate_with_answers', ?, ?, 'approved', ?, ?)
  `);

  const insertQuestion = db.prepare(`
    INSERT INTO questions (
      id, quiz_id, creator_id, type, title, description, options_json, matching_pairs_json,
      correct_answer_json, explanation, difficulty, topic, subtopic, marks, negative_marks,
      partial_credit, tags_json, learning_objective, in_question_bank, is_ai_draft,
      ai_source_ref, version, position, created_at
    ) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, '[]', ?, 1, 0, '', 1, ?, ?)
  `);

  const runSeed = db.transaction(() => {
    for (const qz of quizzes) {
      insertQuiz.run(
        qz.id,
        curatorId,
        qz.title,
        qz.description,
        qz.category,
        qz.difficulty,
        qz.instructions,
        qz.durationMinutes,
        qz.passingScore,
        qz.partialCredit,
        JSON.stringify(qz.tags),
        JSON.stringify(qz.resources),
        now,
        now,
      );

      qz.questions.forEach((q, idx) => {
        insertQuestion.run(
          q.id,
          qz.id,
          curatorId,
          q.type,
          q.title,
          JSON.stringify(q.options ?? []),
          JSON.stringify((q as { matchingPairs?: unknown[] }).matchingPairs ?? []),
          JSON.stringify(q.correctAnswer),
          q.explanation,
          q.difficulty,
          q.topic,
          q.subtopic,
          q.marks,
          (q as { partialCredit?: number }).partialCredit ?? 0,
          q.learningObjective,
          idx,
          now,
        );
      });
    }
  });

  runSeed();
}

function seedOmniverseMarketplace() {
  const existing = (db.prepare('SELECT COUNT(*) as cnt FROM omniverse_marketplace_templates').get() as { cnt: number }).cnt;
  if (existing > 0) return;

  const curatorId = 'system-curator-nexus';
  const curatorExists = db.prepare('SELECT id FROM users WHERE id = ?').get(curatorId);
  if (!curatorExists) return;

  const now = new Date().toISOString();
  const templates = [
    {
      id: 'mkt-scene-os-kernel',
      category: 'scene',
      title: 'Operating System Kernel Lab',
      description: 'Interactive 3D OS Kernel topology covering CFS scheduler, MMU/TLB paging, NVMe I/O, and privilege rings.',
      license: 'CC-BY-4.0',
      payload: { presetId: 'os_kernel', prompt: 'Create an interactive 3D environment that teaches me operating systems' },
      clones: 24,
      ratingSum: 48,
      ratingCount: 10,
    },
    {
      id: 'mkt-scene-cyber-zero-trust',
      category: 'scene',
      title: 'Zero-Trust Perimeter Topology',
      description: 'Interactive 3D cybersecurity gateway, token verifier, SIEM collector, and database enclave graph.',
      license: 'CC-BY-4.0',
      payload: { presetId: 'cyber_topology', prompt: 'Generate an interactive cybersecurity network topology world' },
      clones: 19,
      ratingSum: 45,
      ratingCount: 10,
    },
    {
      id: 'mkt-agent-proof-verifier',
      category: 'agent',
      title: 'Formal Invariant Auditor Agent',
      description: 'Strict citation-enforced agent template tuned for counterexample search and distributed systems audits.',
      license: 'MIT',
      payload: {
        name: 'Invariant Auditor Pro',
        role: 'Verification Critic',
        goal: 'Validate formal invariants and reject ungrounded consensus claims.',
        allowedTools: ['proof_checker', 'data_observatory', 'source_grounding'],
        maxSteps: 5,
        strictGrounding: true,
      },
      clones: 16,
      ratingSum: 47,
      ratingCount: 10,
    },
    {
      id: 'mkt-workflow-ke-safety',
      category: 'workflow',
      title: 'Kinetic Energy & Safety Gate DAG',
      description: 'Typed visual program computing 0.5*m*v^2 with threshold condition branch and step-through trace.',
      license: 'CC0-1.0',
      payload: { templateKey: 'default_newton' },
      clones: 14,
      ratingSum: 42,
      ratingCount: 9,
    },
    {
      id: 'mkt-mission-zero-trust',
      category: 'mission',
      title: 'Mission: Zero-Trust Perimeter Containment',
      description: 'Cross-environment security containment mission linking topology inspection with verification checks.',
      license: 'CC-BY-4.0',
      payload: { missionId: 'mission-zero-trust' },
      clones: 11,
      ratingSum: 46,
      ratingCount: 10,
    },
  ];

  const stmt = db.prepare(`
    INSERT INTO omniverse_marketplace_templates (
      id, author_id, author_name, category, title, description, license, payload_json,
      clones_count, rating_sum, rating_count, is_public, created_at, updated_at
    ) VALUES (?, ?, 'QuizVerse Curators', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);

  for (const t of templates) {
    stmt.run(
      t.id,
      curatorId,
      t.category,
      t.title,
      t.description,
      t.license,
      JSON.stringify(t.payload),
      t.clones,
      t.ratingSum,
      t.ratingCount,
      now,
      now,
    );
  }
}

