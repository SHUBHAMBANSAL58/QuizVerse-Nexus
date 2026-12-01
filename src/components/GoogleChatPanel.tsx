import { ExternalLink, MessageSquare, RefreshCw, Send, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  CHAT_CONSOLE_CONFIG_URL,
  getChatAccessToken,
  GoogleChatApiError,
  initChatAuth,
  listChatSpaces,
  listSpaceMessages,
  postChatMessage,
  signInGoogleChat,
  signOutGoogleChat,
  type ChatMessageItem,
  type ChatSpace,
} from '../lib/workspaceChat';
import type { QuizRecord } from '../types/quiz';

interface GoogleChatPanelProps {
  quizzes: QuizRecord[];
}

export function GoogleChatPanel({ quizzes }: GoogleChatPanelProps) {
  const [chatUser, setChatUser] = useState<FirebaseUser | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [spaces, setSpaces] = useState<ChatSpace[]>([]);
  const [selectedSpace, setSelectedSpace] = useState('');
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [draftText, setDraftText] = useState('');
  const [selectedQuizId, setSelectedQuizId] = useState(quizzes[0]?.id || '');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorInfo, setErrorInfo] = useState<{ message: string; showConsoleLink: boolean } | null>(null);

  useEffect(() => {
    const unsub = initChatAuth((u) => {
      setChatUser(u);
      setHasToken(Boolean(u && getChatAccessToken()));
      if (!u) {
        setSpaces([]);
        setSelectedSpace('');
        setMessages([]);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!selectedQuizId && quizzes.length > 0) {
      setSelectedQuizId(quizzes[0].id);
    }
  }, [quizzes, selectedQuizId]);

  const handleLoadSpaces = async () => {
    setErrorInfo(null);
    setStatusMsg('');
    setLoading(true);
    try {
      const list = await listChatSpaces();
      setSpaces(list);
      if (list.length > 0 && !selectedSpace) {
        setSelectedSpace(list[0].name);
      }
      setStatusMsg(list.length === 0 ? 'No Google Chat spaces found for this Workspace account.' : `Loaded ${list.length} Google Chat space(s).`);
    } catch (err) {
      if (err instanceof GoogleChatApiError) {
        setErrorInfo({ message: err.message, showConsoleLink: err.isAppNotConfigured });
        if (err.status === 401) setHasToken(false);
      } else {
        setErrorInfo({ message: err instanceof Error ? err.message : 'Unable to fetch Google Chat spaces.', showConsoleLink: false });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLoadMessages = async (spaceName: string) => {
    if (!spaceName) return;
    setErrorInfo(null);
    setLoading(true);
    try {
      const list = await listSpaceMessages(spaceName);
      setMessages(list);
    } catch (err) {
      if (err instanceof GoogleChatApiError) {
        setErrorInfo({ message: err.message, showConsoleLink: err.isAppNotConfigured });
        if (err.status === 401) setHasToken(false);
      } else {
        setErrorInfo({ message: err instanceof Error ? err.message : 'Unable to load space messages.', showConsoleLink: false });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleConnectChat = async () => {
    setErrorInfo(null);
    setStatusMsg('');
    setLoading(true);
    try {
      const res = await signInGoogleChat();
      setChatUser(res.user);
      setHasToken(res.hasToken);
      if (res.hasToken) {
        await handleLoadSpaces();
      } else {
        setErrorInfo({
          message: 'Google Sign-In succeeded, but no Chat OAuth access token was granted. Retry and approve Chat permissions.',
          showConsoleLink: false,
        });
      }
    } catch (err) {
      setErrorInfo({
        message: err instanceof Error ? err.message : 'Google Chat OAuth authorization failed.',
        showConsoleLink: false,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleInsertQuizTemplate = () => {
    const qz = quizzes.find((q) => q.id === selectedQuizId);
    if (!qz) return;
    const url = `${window.location.origin}/?autostart=1`;
    setDraftText(
      `QuizVerse Nexus Assessment Invite: "${qz.title}" (${qz.category}, ${qz.durationMinutes} min). Launch here: ${url}`,
    );
  };

  const handleConfirmedSend = async () => {
    if (!selectedSpace || !draftText.trim()) return;
    setSending(true);
    setErrorInfo(null);
    setStatusMsg('');
    try {
      await postChatMessage(selectedSpace, draftText);
      setDraftText('');
      setConfirmOpen(false);
      setStatusMsg('Message posted to Google Chat space.');
      await handleLoadMessages(selectedSpace);
    } catch (err) {
      setConfirmOpen(false);
      if (err instanceof GoogleChatApiError) {
        setErrorInfo({ message: err.message, showConsoleLink: err.isAppNotConfigured });
      } else {
        setErrorInfo({ message: err instanceof Error ? err.message : 'Failed to send Google Chat message.', showConsoleLink: false });
      }
    } finally {
      setSending(false);
    }
  };

  const selectedSpaceObj = spaces.find((s) => s.name === selectedSpace);

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-blue-500" />
            Google Chat Workspace Announcements
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Browse your Workspace Chat spaces, review threads, and share QuizVerse Nexus assessment invitations with confirmation.
          </p>
        </div>

        {chatUser && hasToken ? (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-300">
              {chatUser.email}
            </span>
            <button
              type="button"
              onClick={() => void signOutGoogleChat()}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Disconnect Chat
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={loading}
            onClick={handleConnectChat}
            className="inline-flex items-center gap-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
            </svg>
            {loading ? 'Connecting...' : 'Authorize Google Chat'}
          </button>
        )}
      </div>

      {/* Explicit Workspace Prerequisite Notice */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-3">
        <p>
          Requires a <strong>Business or Enterprise Google Workspace account</strong> (consumer <span className="font-mono-tabular">@gmail.com</span> accounts are unsupported by the Google Chat API) and one-time Chat app setup in Google Cloud Console.
        </p>
        <a
          href={CHAT_CONSOLE_CONFIG_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-sky-400 hover:underline shrink-0"
        >
          Configure Chat App in GCP Console
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      {errorInfo && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300 space-y-2">
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <p>{errorInfo.message}</p>
          </div>
          {errorInfo.showConsoleLink && (
            <a
              href={CHAT_CONSOLE_CONFIG_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              Open Google Chat API Configuration Page
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      )}

      {chatUser && hasToken && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="chat-space-select" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Workspace Spaces ({spaces.length})
              </label>
              <button
                type="button"
                disabled={loading}
                onClick={handleLoadSpaces}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-sky-400 hover:underline"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh Spaces
              </button>
            </div>

            <select
              id="chat-space-select"
              value={selectedSpace}
              onChange={(e) => {
                setSelectedSpace(e.target.value);
                void handleLoadMessages(e.target.value);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            >
              {spaces.length === 0 ? (
                <option value="">No spaces loaded</option>
              ) : (
                spaces.map((sp) => (
                  <option key={sp.name} value={sp.name}>
                    {sp.displayName || sp.name} ({sp.spaceType || sp.type || 'SPACE'})
                  </option>
                ))
              )}
            </select>

            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <label htmlFor="chat-quiz-tpl" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Insert Assessment Invite Template
              </label>
              <div className="flex gap-2">
                <select
                  id="chat-quiz-tpl"
                  value={selectedQuizId}
                  onChange={(e) => setSelectedQuizId(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                >
                  {quizzes.map((q) => (
                    <option key={q.id} value={q.id}>{q.title}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!selectedQuizId}
                  onClick={handleInsertQuizTemplate}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Insert
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="chat-draft-msg" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Announcement Message
              </label>
              <textarea
                id="chat-draft-msg"
                rows={3}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Write a classroom update or assessment invitation..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={!selectedSpace || !draftText.trim() || sending}
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
              >
                <Send className="w-3.5 h-3.5" />
                Review & Send to Chat
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Recent Messages {selectedSpaceObj ? `in ${selectedSpaceObj.displayName || selectedSpaceObj.name}` : ''}
              </h3>
              {selectedSpace && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleLoadMessages(selectedSpace)}
                  className="text-xs text-blue-600 dark:text-sky-400 hover:underline"
                >
                  Reload Messages
                </button>
              )}
            </div>

            <div className="max-h-72 overflow-y-auto space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/50 dark:bg-slate-950/40">
              {messages.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  {selectedSpace ? 'No recent messages loaded for this space yet.' : 'Select a space to inspect messages.'}
                </p>
              ) : (
                messages.map((m) => (
                  <div key={m.name} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {m.sender?.displayName || m.sender?.type || 'Workspace Member'}
                      </span>
                      {m.createTime && (
                        <span className="font-mono-tabular">{new Date(m.createTime).toLocaleString()}</span>
                      )}
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{m.text || '(Attachment / Card message)'}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Confirmation Modal before any Google Chat write */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-6 space-y-4 shadow-2xl">
            <h3 id="chat-confirm-title" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Confirm Google Chat Post
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              You are about to post the following message to{' '}
              <strong>{selectedSpaceObj?.displayName || selectedSpace}</strong>:
            </p>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-3 text-xs whitespace-pre-wrap text-slate-800 dark:text-slate-200">
              {draftText}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => setConfirmOpen(false)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={handleConfirmedSend}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
              >
                {sending ? 'Posting...' : 'Confirm & Send'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
