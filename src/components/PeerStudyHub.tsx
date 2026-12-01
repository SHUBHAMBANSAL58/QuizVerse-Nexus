import {
  ArrowLeft,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Focus,
  KeyRound,
  Lock,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  appendStudyAnnotation,
  computeRemainingSeconds,
  formatCountdownSeconds,
  sanitizeStudyHttpUrl,
  upsertStudyMaterial,
  type PeerStudyAnnotation,
  type PeerStudyMaterial,
  type PeerStudyRoomState,
  type PeerStudyRoomSummary,
  type StudyMaterialType,
} from '../lib/peerStudy';
import { apiFetch, getAuthToken } from '../utils/api';
import type { User } from '../types/quiz';
import type { AppRoute } from './TopNav';
import { WorkspacePillarBar } from './ui/WorkspacePillarBar';

interface PeerStudyHubProps {
  user: User | null;
  onRequireAuth: () => void;
  onBackCommand: () => void;
  onNavigateRoute?: (route: AppRoute) => void;
}

export function PeerStudyHub({
  user,
  onRequireAuth,
  onBackCommand,
  onNavigateRoute,
}: PeerStudyHubProps) {
  const [hostedRooms, setHostedRooms] = useState<PeerStudyRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);

  // Create room form state
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('Distributed Systems');
  const [ttlMinutes, setTtlMinutes] = useState(60);
  const [passcode, setPasscode] = useState('');
  const [initialMatTitle, setInitialMatTitle] = useState('');
  const [initialMatContent, setInitialMatContent] = useState('');

  // Join room form state
  const [joinCode, setJoinCode] = useState('');
  const [joinPasscode, setJoinPasscode] = useState('');

  // Active room + real-time WebSocket state
  const [activeRoom, setActiveRoom] = useState<PeerStudyRoomState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [remainingSec, setRemainingSec] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);

  // Add / edit material state
  const [matTitle, setMatTitle] = useState('');
  const [matType, setMatType] = useState<StudyMaterialType>('note');
  const [matContent, setMatContent] = useState('');
  const [matUrl, setMatUrl] = useState('');
  const [editingMaterialId, setEditingMaterialId] = useState<string | null>(null);
  const [editMatTitle, setEditMatTitle] = useState('');
  const [editMatContent, setEditMatContent] = useState('');
  const [editMatUrl, setEditMatUrl] = useState('');

  // Annotations / real-time discussion feed
  const [noteInput, setNoteInput] = useState('');
  const [noteTargetMaterialId, setNoteTargetMaterialId] = useState<string>('');

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const activePasscodeRef = useRef<string>('');

  const loadHostedRooms = useCallback(async () => {
    if (!user) {
      setHostedRooms([]);
      return;
    }
    setLoadingRooms(true);
    try {
      const res = await apiFetch<{ rooms: PeerStudyRoomSummary[] }>('/api/peer-study/rooms');
      setHostedRooms(res.rooms || []);
    } catch {
      // ignore transient fetch errors
    } finally {
      setLoadingRooms(false);
    }
  }, [user]);

  useEffect(() => {
    void loadHostedRooms();
  }, [loadHostedRooms]);

  const disconnectSocket = useCallback(() => {
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
        }
        wsRef.current.close();
      } catch {
        // ignore close errors
      }
      wsRef.current = null;
    }
    setWsConnected(false);
  }, []);

  useEffect(() => {
    return () => {
      disconnectSocket();
    };
  }, [disconnectSocket]);

  // Live TTL countdown clock
  useEffect(() => {
    if (!activeRoom) {
      setRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = computeRemainingSeconds(activeRoom.expiresAt);
      setRemainingSec(rem);
      if (rem <= 0 && activeRoom.status === 'active') {
        setActiveRoom((prev) => (prev ? { ...prev, status: 'expired' } : prev));
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [activeRoom?.expiresAt, activeRoom?.status]);

  const connectRoomWebSocket = useCallback(
    (roomCode: string, roomPasscode = '') => {
      disconnectSocket();
      activePasscodeRef.current = roomPasscode;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getAuthToken();
      const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : '';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/peer-study${tokenQuery}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomCode,
            passcode: activePasscodeRef.current,
          }),
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data || '{}')) as Record<string, unknown>;
          const type = String(msg.type || '');

          if (type === 'study:state' && msg.room) {
            setActiveRoom(msg.room as PeerStudyRoomState);
            setErrorMsg('');
          } else if (type === 'presence:update' && Array.isArray(msg.participants)) {
            setActiveRoom((prev) =>
              prev ? { ...prev, participants: msg.participants as PeerStudyRoomState['participants'] } : prev,
            );
          } else if (type === 'material:added' && msg.material) {
            const incoming = msg.material as PeerStudyMaterial;
            setActiveRoom((prev) =>
              prev
                ? {
                    ...prev,
                    materials: upsertStudyMaterial(prev.materials, incoming),
                    activeMaterialId: (msg.activeMaterialId as string | null) ?? prev.activeMaterialId,
                  }
                : prev,
            );
          } else if (type === 'material:updated' && msg.material) {
            const incoming = msg.material as PeerStudyMaterial;
            setActiveRoom((prev) =>
              prev ? { ...prev, materials: upsertStudyMaterial(prev.materials, incoming) } : prev,
            );
          } else if (type === 'material:removed' && msg.materialId) {
            const removedId = String(msg.materialId);
            setActiveRoom((prev) =>
              prev
                ? {
                    ...prev,
                    materials: prev.materials.filter((m) => m.id !== removedId),
                    activeMaterialId: (msg.activeMaterialId as string | null) ?? null,
                  }
                : prev,
            );
          } else if (type === 'focus:changed') {
            setActiveRoom((prev) =>
              prev ? { ...prev, activeMaterialId: (msg.activeMaterialId as string | null) ?? null } : prev,
            );
            if (msg.focusedBy) {
              setStatusMsg(`${String(msg.focusedBy)} updated the shared focus item.`);
            }
          } else if (type === 'note:posted' && msg.annotation) {
            const note = msg.annotation as PeerStudyAnnotation;
            setActiveRoom((prev) =>
              prev ? { ...prev, annotations: appendStudyAnnotation(prev.annotations, note) } : prev,
            );
          } else if (type === 'room:extended' && msg.expiresAt) {
            setActiveRoom((prev) =>
              prev ? { ...prev, expiresAt: String(msg.expiresAt) } : prev,
            );
            setStatusMsg('Room expiration time was extended by the host.');
          } else if (type === 'room:closed') {
            setActiveRoom((prev) => (prev ? { ...prev, status: 'closed' } : prev));
            setStatusMsg('This private study room was closed by the host.');
            void loadHostedRooms();
          } else if (type === 'room:expired') {
            setActiveRoom((prev) => (prev ? { ...prev, status: 'expired' } : prev));
            setErrorMsg('This temporary private room has expired.');
            void loadHostedRooms();
          } else if (type === 'error' && msg.message) {
            setErrorMsg(String(msg.message));
          }
        } catch {
          // ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
      };
    },
    [disconnectSocket, loadHostedRooms],
  );

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ room: PeerStudyRoomState }>('/api/peer-study/rooms', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          topic: topic.trim() || 'Collaborative Study',
          ttlMinutes,
          passcode: passcode.trim() || undefined,
          initialMaterial: initialMatTitle.trim()
            ? {
                title: initialMatTitle.trim(),
                type: 'note',
                content: initialMatContent.trim() || initialMatTitle.trim(),
              }
            : null,
        }),
      });
      setActiveRoom(res.room);
      connectRoomWebSocket(res.room.roomCode, passcode.trim());
      setTitle('');
      setPasscode('');
      setInitialMatTitle('');
      setInitialMatContent('');
      setStatusMsg(`Private room ${res.room.roomCode} created and synced live.`);
      void loadHostedRooms();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create temporary private room.');
    }
  };

  const handleJoinRoom = async (e?: React.FormEvent, explicitCode?: string) => {
    e?.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (!user) {
      onRequireAuth();
      return;
    }
    const targetCode = (explicitCode || joinCode).trim().toUpperCase();
    if (!targetCode) {
      setErrorMsg('Enter a private room invite code to join.');
      return;
    }
    try {
      const res = await apiFetch<{ room: PeerStudyRoomState }>(
        `/api/peer-study/rooms/${encodeURIComponent(targetCode)}/join`,
        {
          method: 'POST',
          body: JSON.stringify({ passcode: joinPasscode.trim() }),
        },
      );
      setActiveRoom(res.room);
      connectRoomWebSocket(res.room.roomCode, joinPasscode.trim());
      setStatusMsg(`Joined private room ${res.room.roomCode}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to join private room.');
    }
  };

  const sendWs = (payload: Record<string, unknown>) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setErrorMsg('Live room WebSocket is reconnecting. Please retry in a moment.');
      return false;
    }
    wsRef.current.send(JSON.stringify(payload));
    return true;
  };

  const handleAddMaterial = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!matTitle.trim()) {
      setErrorMsg('Provide a title for the shared study material.');
      return;
    }
    if (
      sendWs({
        type: 'material:add',
        title: matTitle.trim(),
        materialType: matType,
        content: matContent.trim(),
        url: matUrl.trim(),
      })
    ) {
      setMatTitle('');
      setMatContent('');
      setMatUrl('');
    }
  };

  const handleSaveMaterialEdit = (id: string) => {
    setErrorMsg('');
    if (
      sendWs({
        type: 'material:update',
        id,
        title: editMatTitle.trim(),
        content: editMatContent.trim(),
        url: editMatUrl.trim(),
      })
    ) {
      setEditingMaterialId(null);
    }
  };

  const handlePostNote = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!noteInput.trim()) return;
    if (
      sendWs({
        type: 'note:post',
        body: noteInput.trim(),
        materialId: noteTargetMaterialId || null,
      })
    ) {
      setNoteInput('');
    }
  };

  const handleExtendTtl = async () => {
    if (!activeRoom) return;
    setErrorMsg('');
    try {
      const res = await apiFetch<{ expiresAt: string }>(
        `/api/peer-study/rooms/${encodeURIComponent(activeRoom.roomCode)}/extend`,
        {
          method: 'POST',
          body: JSON.stringify({ minutes: 30 }),
        },
      );
      setActiveRoom((prev) => (prev ? { ...prev, expiresAt: res.expiresAt } : prev));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to extend room time.');
    }
  };

  const handleCloseRoom = async (code: string) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/peer-study/rooms/${encodeURIComponent(code)}/close`, {
        method: 'POST',
      });
      if (activeRoom?.roomCode === code) {
        setActiveRoom((prev) => (prev ? { ...prev, status: 'closed' } : prev));
      }
      void loadHostedRooms();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to close room.');
    }
  };

  const activeFocusedMaterial = useMemo(
    () => activeRoom?.materials.find((m) => m.id === activeRoom.activeMaterialId) || null,
    [activeRoom],
  );

  const isHost = Boolean(user && activeRoom && activeRoom.hostUserId === user.id);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      {onNavigateRoute && <WorkspacePillarBar currentRoute="peer_study" onNavigate={onNavigateRoute} />}

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackCommand}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Command Center
          </button>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <Users className="w-6 h-6 text-blue-600 dark:text-sky-400" />
            Peer Study Hub
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Temporary, private study rooms for authenticated learners to review notes, links, and prompts together in real time.
          </p>
        </div>

        {activeRoom && (
          <button
            type="button"
            onClick={() => {
              disconnectSocket();
              setActiveRoom(null);
              void loadHostedRooms();
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Leave Active Room
          </button>
        )}
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      {/* UNAUTHENTICATED GATE */}
      {!user ? (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-8 sm:p-12 text-center max-w-2xl mx-auto space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600/10 text-blue-600 dark:text-sky-400">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Authenticated Access Required
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Peer Study Hub rooms are private and temporary by design. Sign in to create an invite-only study room, protect it with an optional passcode, and collaborate on shared study materials in real time.
          </p>
          <div>
            <button
              type="button"
              onClick={onRequireAuth}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white"
            >
              Sign In to Enter Peer Study Hub
            </button>
          </div>
        </section>
      ) : !activeRoom ? (
        /* LOBBY: CREATE OR JOIN PRIVATE ROOM */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create Temporary Private Room */}
          <form
            onSubmit={handleCreateRoom}
            className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                Create Temporary Private Room
              </h2>
              <p className="text-xs text-slate-500">
                Rooms receive a unique invite code and automatically expire when their timer completes.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Room Title</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Midterm Consensus Review"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Study Topic</span>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Computer Science"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Auto-Expire Duration</span>
                <select
                  value={ttlMinutes}
                  onChange={(e) => setTtlMinutes(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                >
                  <option value={30}>30 minutes</option>
                  <option value={60}>60 minutes</option>
                  <option value={90}>90 minutes</option>
                  <option value={120}>2 hours</option>
                  <option value={180}>3 hours</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Optional Passcode (4+ chars)
                </span>
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Leave blank for invite-code only"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Optional Starter Study Material
              </p>
              <input
                type="text"
                value={initialMatTitle}
                onChange={(e) => setInitialMatTitle(e.target.value)}
                placeholder="Material title (e.g. Raft Election Rules)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <textarea
                rows={3}
                value={initialMatContent}
                onChange={(e) => setInitialMatContent(e.target.value)}
                placeholder="Paste excerpt, study outline, or key formulas to review together..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Private Study Room
            </button>
          </form>

          {/* Join by Invite Code + Hosted Rooms */}
          <div className="lg:col-span-5 space-y-6">
            <form
              onSubmit={(e) => void handleJoinRoom(e)}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-3.5"
            >
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                Join by Private Invite Code
              </h2>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Room Invite Code</span>
                <input
                  type="text"
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="e.g. PS-A1B2C3D4"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono-tabular uppercase"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Room Passcode (if required)</span>
                <input
                  type="password"
                  value={joinPasscode}
                  onChange={(e) => setJoinPasscode(e.target.value)}
                  placeholder="Optional passcode"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </label>
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 text-white py-2 text-xs font-semibold"
              >
                Enter Private Room
              </button>
            </form>

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Your Hosted Temporary Rooms ({hostedRooms.length})
              </h3>
              {loadingRooms ? (
                <p className="text-xs text-slate-500">Loading your private rooms...</p>
              ) : hostedRooms.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No private rooms hosted yet. Create one on the left to invite peers.
                </p>
              ) : (
                <div className="space-y-2">
                  {hostedRooms.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{r.title}</p>
                        <p className="text-[11px] font-mono-tabular text-slate-500">
                          {r.roomCode} · {r.status} · {r.materialCount} materials
                        </p>
                      </div>
                      {r.status === 'active' && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleJoinRoom(undefined, r.roomCode)}
                            className="rounded bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCloseRoom(r.roomCode)}
                            aria-label={`Close room ${r.roomCode}`}
                            className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 hover:text-red-500"
                          >
                            Close
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : (
        /* ACTIVE REAL-TIME ROOM WORKSPACE */
        <div className="space-y-6">
          {/* Room Status Header */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono-tabular font-bold text-blue-600 dark:text-sky-400">
                  {activeRoom.roomCode}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(activeRoom.roomCode);
                    setCopiedCode(true);
                    window.setTimeout(() => setCopiedCode(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Copy className="w-3 h-3" />
                  {copiedCode ? 'Copied' : 'Copy Code'}
                </button>
                {activeRoom.hasPasscode && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                    <Lock className="w-3 h-3" />
                    Passcode Protected
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                    wsConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                  {wsConnected ? 'Live Sync Connected' : 'Reconnecting'}
                </span>
              </div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                {activeRoom.title}
              </h2>
              <p className="text-xs text-slate-500">
                Topic: {activeRoom.topic} · Host: {activeRoom.hostName}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-mono-tabular flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                {activeRoom.status === 'active'
                  ? `Expires in ${formatCountdownSeconds(remainingSec)}`
                  : `Room ${activeRoom.status}`}
              </div>
              {isHost && activeRoom.status === 'active' && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleExtendTtl()}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    +30m Extend
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCloseRoom(activeRoom.roomCode)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/20"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Close Room
                  </button>
                </>
              )}
            </div>
          </section>

          {/* Active Shared Focus Spotlight */}
          {activeFocusedMaterial && (
            <section
              aria-label="Focused Shared Material"
              className="rounded-xl border border-blue-500/40 bg-blue-500/5 p-5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-blue-600 dark:text-sky-400 flex items-center gap-1.5">
                  <Focus className="w-4 h-4" />
                  Synced Study Spotlight · {activeFocusedMaterial.type.replace('_', ' ')}
                </span>
                <span className="text-[11px] text-slate-500">
                  Shared by {activeFocusedMaterial.authorName}
                </span>
              </div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {activeFocusedMaterial.title}
              </h3>
              <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                {activeFocusedMaterial.content}
              </p>
              {activeFocusedMaterial.url && sanitizeStudyHttpUrl(activeFocusedMaterial.url) && (
                <a
                  href={sanitizeStudyHttpUrl(activeFocusedMaterial.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                >
                  Open Reference Link
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Shared Study Materials Panel */}
            <div className="lg:col-span-7 space-y-4">
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Shared Study Materials ({activeRoom.materials.length})
                </h3>

                {activeRoom.materials.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No materials shared yet. Add notes, excerpts, or study links below.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {activeRoom.materials.map((mat) => {
                      const canEdit = Boolean(user && (mat.authorId === user.id || isHost));
                      const isFocused = activeRoom.activeMaterialId === mat.id;
                      const safeLink = sanitizeStudyHttpUrl(mat.url);
                      const isEditing = editingMaterialId === mat.id;

                      return (
                        <article
                          key={mat.id}
                          className={`rounded-lg border p-4 space-y-2 ${
                            isFocused
                              ? 'border-blue-500/60 bg-blue-500/5'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40'
                          }`}
                        >
                          {isEditing ? (
                            <div className="space-y-2">
                              <input
                                type="text"
                                value={editMatTitle}
                                onChange={(e) => setEditMatTitle(e.target.value)}
                                className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold"
                              />
                              <textarea
                                rows={3}
                                value={editMatContent}
                                onChange={(e) => setEditMatContent(e.target.value)}
                                className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                              />
                              <input
                                type="url"
                                value={editMatUrl}
                                onChange={(e) => setEditMatUrl(e.target.value)}
                                placeholder="Optional https:// link"
                                className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingMaterialId(null)}
                                  className="text-xs text-slate-500 hover:underline"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveMaterialEdit(mat.id)}
                                  className="rounded bg-blue-600 px-3 py-1 text-xs font-semibold text-white"
                                >
                                  Save Update
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    {mat.title}
                                  </h4>
                                  <p className="text-[11px] text-slate-500">
                                    {mat.type.replace('_', ' ')} · By {mat.authorName}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={activeRoom.status !== 'active'}
                                    onClick={() => sendWs({ type: 'focus:set', materialId: mat.id })}
                                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                                      isFocused
                                        ? 'bg-blue-600 text-white'
                                        : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500'
                                    }`}
                                  >
                                    <Focus className="w-3 h-3" />
                                    {isFocused ? 'Focused' : 'Focus Together'}
                                  </button>
                                  {canEdit && activeRoom.status === 'active' && (
                                    <>
                                      <button
                                        type="button"
                                        aria-label={`Edit material ${mat.title}`}
                                        onClick={() => {
                                          setEditingMaterialId(mat.id);
                                          setEditMatTitle(mat.title);
                                          setEditMatContent(mat.content);
                                          setEditMatUrl(mat.url);
                                        }}
                                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Remove material ${mat.title}`}
                                        onClick={() => sendWs({ type: 'material:remove', id: mat.id })}
                                        className="p-1 text-slate-400 hover:text-red-500"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                              <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                                {mat.content}
                              </p>
                              {safeLink && (
                                <a
                                  href={safeLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-sky-400 hover:underline"
                                >
                                  {safeLink}
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}

                {activeRoom.status === 'active' && (
                  <form onSubmit={handleAddMaterial} className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Share Study Material with Room
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        required
                        value={matTitle}
                        onChange={(e) => setMatTitle(e.target.value)}
                        placeholder="Material title..."
                        className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                      />
                      <select
                        aria-label="Study material type"
                        value={matType}
                        onChange={(e) => setMatType(e.target.value as StudyMaterialType)}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                      >
                        <option value="note">Study Note</option>
                        <option value="excerpt">Reading Excerpt</option>
                        <option value="question_prompt">Practice Prompt</option>
                        <option value="link">Reference Link</option>
                      </select>
                    </div>
                    <textarea
                      rows={3}
                      value={matContent}
                      onChange={(e) => setMatContent(e.target.value)}
                      placeholder="Write notes, definitions, or review prompt..."
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="url"
                        value={matUrl}
                        onChange={(e) => setMatUrl(e.target.value)}
                        placeholder="Optional https:// reference link"
                        className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Share Material
                      </button>
                    </div>
                  </form>
                )}
              </section>
            </div>

            {/* Right Column: Live Presence & Annotations Feed */}
            <div className="lg:col-span-5 space-y-5">
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                  Live Peers in Room ({activeRoom.participants.length})
                </h3>
                <ul className="space-y-2">
                  {activeRoom.participants.map((p) => (
                    <li
                      key={p.userId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {p.userName}
                        {p.userId === activeRoom.hostUserId ? ' (Host)' : ''}
                      </span>
                      <span className="text-[11px] font-mono-tabular text-emerald-600 dark:text-emerald-400">
                        {p.connected ? 'Active' : 'Away'}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                  Live Discussion &amp; Annotations ({activeRoom.annotations.length})
                </h3>

                <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                  {activeRoom.annotations.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      No annotations yet. Post a thought or question for your study group.
                    </p>
                  ) : (
                    activeRoom.annotations.map((ann) => {
                      const refMat = ann.materialId
                        ? activeRoom.materials.find((m) => m.id === ann.materialId)
                        : null;
                      return (
                        <div
                          key={ann.id}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-3 py-2 space-y-1 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">{ann.userName}</span>
                            <span className="font-mono-tabular">
                              {new Date(ann.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          {refMat && (
                            <p className="text-[11px] text-blue-600 dark:text-sky-400">
                              Re: {refMat.title}
                            </p>
                          )}
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{ann.body}</p>
                        </div>
                      );
                    })
                  )}
                </div>

                {activeRoom.status === 'active' && (
                  <form onSubmit={handlePostNote} className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    {activeRoom.materials.length > 0 && (
                      <select
                        aria-label="Link note to study material"
                        value={noteTargetMaterialId}
                        onChange={(e) => setNoteTargetMaterialId(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px]"
                      >
                        <option value="">General room note</option>
                        {activeRoom.materials.map((m) => (
                          <option key={m.id} value={m.id}>
                            About: {m.title}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        placeholder="Share an annotation or question..."
                        className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        aria-label="Send annotation"
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Send
                      </button>
                    </div>
                  </form>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
