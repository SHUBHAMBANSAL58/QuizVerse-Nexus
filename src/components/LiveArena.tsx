import {
  Mic,
  MicOff,
  PenTool,
  Play,
  RefreshCw,
  SkipForward,
  Swords,
  Trophy,
  Users,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { syncDuelLeaderboardToFirestore } from '../lib/firebase';
import { apiFetch, sanitizeExternalUrl } from '../utils/api';
import { CollaborativeWhiteboard } from './CollaborativeWhiteboard';
import type {
  ArenaRoomMode,
  ArenaRoomState,
  DuelLeaderboardEntry,
  DuelRecord,
  PublicArenaRoomSummary,
  QuizRecord,
  TournamentParticipant,
  TournamentRecord,
  User,
  WhiteboardPoint,
  WhiteboardStroke,
} from '../types/quiz';

interface LiveArenaProps {
  user: User | null;
  quizzes: QuizRecord[];
  initialRoomCode?: string;
  onRequireAuth: () => void;
}

interface PeerAccount {
  id: string;
  name: string;
  role: string;
  xp: number;
}

export function LiveArena({ user, quizzes, initialRoomCode = '', onRequireAuth }: LiveArenaProps) {
  const [lobbyMode, setLobbyMode] = useState<ArenaRoomMode>('arena');
  const [lobbySection, setLobbySection] = useState<'rooms' | 'tournaments'>('rooms');
  const [selectedQuizId, setSelectedQuizId] = useState(quizzes[0]?.id || '');
  const [isPublicRoom, setIsPublicRoom] = useState(true);
  const [publicRooms, setPublicRooms] = useState<PublicArenaRoomSummary[]>([]);
  const [peers, setPeers] = useState<PeerAccount[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState('');
  const [duels, setDuels] = useState<DuelRecord[]>([]);
  const [duelLeaderboard, setDuelLeaderboard] = useState<DuelLeaderboardEntry[]>([]);
  const [tournaments, setTournaments] = useState<TournamentRecord[]>([]);
  const [activeTournamentDetail, setActiveTournamentDetail] = useState<{
    tournament: TournamentRecord;
    participants: TournamentParticipant[];
  } | null>(null);
  const [newTournamentTitle, setNewTournamentTitle] = useState('');
  const [newTournamentDesc, setNewTournamentDesc] = useState('');

  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [guestName, setGuestName] = useState('');
  const [roomState, setRoomState] = useState<ArenaRoomState | null>(null);
  const [whiteboardStrokes, setWhiteboardStrokes] = useState<WhiteboardStroke[]>([]);
  const [showWhiteboard, setShowWhiteboard] = useState(false);

  const [myUserId, setMyUserId] = useState<string>('');
  const [wsConnected, setWsConnected] = useState(false);
  const [submittedAnswer, setSubmittedAnswer] = useState<string>('');
  const [selectedMulti, setSelectedMulti] = useState<string[]>([]);
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // WebRTC Voice Chat state for Study Rooms
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voicePeers, setVoicePeers] = useState<string[]>([]);
  const [voiceNotice, setVoiceNotice] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const rtcPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  useEffect(() => {
    if (!selectedQuizId && quizzes.length > 0) {
      setSelectedQuizId(quizzes[0].id);
    }
  }, [quizzes, selectedQuizId]);

  const stopVoiceChat = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'rtc:leave' }));
    }
    rtcPeersRef.current.forEach((pc) => pc.close());
    rtcPeersRef.current.clear();
    remoteAudiosRef.current.forEach((audioEl) => {
      audioEl.srcObject = null;
      audioEl.remove();
    });
    remoteAudiosRef.current.clear();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setVoiceActive(false);
    setVoiceMuted(false);
    setVoicePeers([]);
  }, []);

  const createPeerConnection = useCallback(
    (remoteUserId: string, remoteName: string) => {
      const existing = rtcPeersRef.current.get(remoteUserId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      rtcPeersRef.current.set(remoteUserId, pc);

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'rtc:ice',
              targetUserId: remoteUserId,
              candidate: event.candidate,
            }),
          );
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (!stream) return;
        let audio = remoteAudiosRef.current.get(remoteUserId);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          remoteAudiosRef.current.set(remoteUserId, audio);
        }
        audio.srcObject = stream;
        setVoicePeers((prev) => (prev.includes(remoteName) ? prev : [...prev, remoteName]));
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          rtcPeersRef.current.delete(remoteUserId);
          setVoicePeers((prev) => prev.filter((n) => n !== remoteName));
        }
      };

      return pc;
    },
    [],
  );

  const connectAndJoin = useCallback(
    (code: string) => {
      stopVoiceChat();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setErrorMsg('');
      setStatusMsg('');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/arena`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            code: code.trim().toUpperCase(),
            guestName: guestName.trim() || undefined,
          }),
        );
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'room:identity') {
            setMyUserId(msg.userId);
          } else if (msg.type === 'room:state') {
            setRoomState((prev) => {
              if (prev?.currentQuestionIndex !== msg.state.currentQuestionIndex) {
                setSubmittedAnswer('');
                setSelectedMulti([]);
              }
              return msg.state;
            });
            if (Array.isArray(msg.state.whiteboardStrokes)) {
              setWhiteboardStrokes(msg.state.whiteboardStrokes);
            }
            if (msg.state.mode === 'study_room') {
              setShowWhiteboard(true);
            }
          } else if (msg.type === 'wb:stroke' && msg.stroke) {
            setWhiteboardStrokes((prev) => [...prev.slice(-399), msg.stroke as WhiteboardStroke]);
          } else if (msg.type === 'wb:clear') {
            setWhiteboardStrokes([]);
          } else if (msg.type === 'rtc:join' && msg.fromUserId && localStreamRef.current) {
            const pc = createPeerConnection(String(msg.fromUserId), String(msg.fromName || 'Peer'));
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            ws.send(
              JSON.stringify({
                type: 'rtc:offer',
                targetUserId: msg.fromUserId,
                sdp: offer,
              }),
            );
          } else if (msg.type === 'rtc:offer' && msg.fromUserId && msg.sdp) {
            const pc = createPeerConnection(String(msg.fromUserId), String(msg.fromName || 'Peer'));
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            ws.send(
              JSON.stringify({
                type: 'rtc:answer',
                targetUserId: msg.fromUserId,
                sdp: answer,
              }),
            );
          } else if (msg.type === 'rtc:answer' && msg.fromUserId && msg.sdp) {
            const pc = rtcPeersRef.current.get(String(msg.fromUserId));
            if (pc) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            }
          } else if (msg.type === 'rtc:ice' && msg.fromUserId && msg.candidate) {
            const pc = rtcPeersRef.current.get(String(msg.fromUserId));
            if (pc) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            }
          } else if (msg.type === 'rtc:leave' && msg.fromUserId) {
            const pc = rtcPeersRef.current.get(String(msg.fromUserId));
            if (pc) {
              pc.close();
              rtcPeersRef.current.delete(String(msg.fromUserId));
            }
            setVoicePeers((prev) => prev.filter((n) => n !== String(msg.fromName || '')));
          } else if (msg.type === 'error') {
            setErrorMsg(msg.message || 'Arena error.');
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
      };

      ws.onerror = () => {
        setErrorMsg('WebSocket connection interrupted.');
      };
    },
    [guestName, createPeerConnection, stopVoiceChat],
  );

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCode(initialRoomCode);
      connectAndJoin(initialRoomCode);
    }
    return () => {
      stopVoiceChat();
      wsRef.current?.close();
    };
  }, [initialRoomCode, connectAndJoin, stopVoiceChat]);

  const fetchLobbyData = useCallback(async () => {
    try {
      const [roomsRes, lbRes, tourneyRes] = await Promise.all([
        apiFetch<{ rooms: PublicArenaRoomSummary[] }>('/api/arena/rooms'),
        apiFetch<{ leaderboard: DuelLeaderboardEntry[] }>('/api/duels/leaderboard'),
        apiFetch<{ tournaments: TournamentRecord[] }>('/api/tournaments'),
      ]);
      setPublicRooms(roomsRes.rooms);
      setDuelLeaderboard(lbRes.leaderboard);
      setTournaments(tourneyRes.tournaments || []);

      if (user) {
        const [peersRes, duelsRes] = await Promise.all([
          apiFetch<{ peers: PeerAccount[] }>('/api/users/peers'),
          apiFetch<{ duels: DuelRecord[] }>('/api/duels/me'),
        ]);
        setPeers(peersRes.peers);
        if (peersRes.peers.length > 0 && !selectedPeerId) {
          setSelectedPeerId(peersRes.peers[0].id);
        }
        setDuels(duelsRes.duels);

        const mine = lbRes.leaderboard.find((e) => e.userId === user.id);
        if (mine) {
          void syncDuelLeaderboardToFirestore({
            displayName: mine.displayName,
            wins: mine.wins,
            losses: mine.losses,
            draws: mine.draws,
            duelPoints: mine.duelPoints,
          });
        }
      }
    } catch {
      // ignore transient errors
    }
  }, [user, selectedPeerId]);

  useEffect(() => {
    if (!roomState) {
      void fetchLobbyData();
    }
  }, [roomState, fetchLobbyData]);

  useEffect(() => {
    if (!roomState?.questionEndsAt) {
      setCountdownSec(0);
      return;
    }
    const id = window.setInterval(() => {
      setCountdownSec(Math.max(0, Math.ceil((roomState.questionEndsAt! - Date.now()) / 1000)));
    }, 250);
    return () => clearInterval(id);
  }, [roomState?.questionEndsAt]);

  const handleCreateRoom = async (mode: ArenaRoomMode) => {
    if (!user) return onRequireAuth();
    setErrorMsg('');
    setStatusMsg('');
    try {
      if (mode === 'duel') {
        if (!selectedPeerId) {
          setErrorMsg('Select a peer opponent to challenge in a Quiz Duel.');
          return;
        }
        const res = await apiFetch<{ duel: DuelRecord; room: ArenaRoomState }>('/api/duels/invite', {
          method: 'POST',
          body: JSON.stringify({ quizId: selectedQuizId, opponentId: selectedPeerId }),
        });
        setStatusMsg(`Duel invite dispatched to ${res.duel.opponentName}! Entering room ${res.room.code}.`);
        setJoinCode(res.room.code);
        connectAndJoin(res.room.code);
        return;
      }

      const res = await apiFetch<{ room: ArenaRoomState }>('/api/arena/rooms', {
        method: 'POST',
        body: JSON.stringify({
          quizId: selectedQuizId,
          isPublic: isPublicRoom,
          mode,
          invitedUserId: mode === 'study_room' && selectedPeerId ? selectedPeerId : undefined,
        }),
      });
      setJoinCode(res.room.code);
      if (mode === 'study_room') setShowWhiteboard(true);
      connectAndJoin(res.room.code);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create room.');
    }
  };

  const handleAcceptDuel = async (duel: DuelRecord) => {
    setErrorMsg('');
    try {
      await apiFetch(`/api/duels/${duel.id}/accept`, { method: 'POST' });
      setJoinCode(duel.roomCode);
      connectAndJoin(duel.roomCode);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to accept duel.');
    }
  };

  const handleDeclineDuel = async (duelId: string) => {
    try {
      await apiFetch(`/api/duels/${duelId}/decline`, { method: 'POST' });
      setDuels((prev) => prev.map((d) => (d.id === duelId ? { ...d, status: 'declined' } : d)));
    } catch {
      // ignore
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    connectAndJoin(joinCode.trim());
  };

  const sendWs = (payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  const handleToggleVoice = async () => {
    if (voiceActive) {
      stopVoiceChat();
      setVoiceNotice('Voice channel disconnected.');
      return;
    }
    setVoiceNotice('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setVoiceNotice('Microphone audio API is not available in this browser context.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      setVoiceActive(true);
      setVoiceMuted(false);
      setVoiceNotice('WebRTC voice channel active. Share this room code with study peers.');
      sendWs({ type: 'rtc:join' });
    } catch {
      setVoiceNotice('Microphone permission unavailable — whiteboard & quiz collaboration remain active.');
    }
  };

  const handleToggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !voiceMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setVoiceMuted(nextMuted);
  };

  const handleWhiteboardStroke = (points: WhiteboardPoint[], color: string, width: number) => {
    const localStroke: WhiteboardStroke = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      authorId: myUserId || user?.id || 'me',
      authorName: user?.name || guestName || 'You',
      color,
      width,
      points,
    };
    setWhiteboardStrokes((prev) => [...prev.slice(-399), localStroke]);
    sendWs({ type: 'wb:stroke', points, color, width });
  };

  const handleWhiteboardClear = () => {
    setWhiteboardStrokes([]);
    sendWs({ type: 'wb:clear' });
  };

  const handleInspectTournament = async (id: string) => {
    setErrorMsg('');
    try {
      const res = await apiFetch<{ tournament: TournamentRecord; participants: TournamentParticipant[] }>(
        `/api/tournaments/${id}`,
      );
      setActiveTournamentDetail(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load tournament bracket.');
    }
  };

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth();
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{ tournament: TournamentRecord }>('/api/tournaments', {
        method: 'POST',
        body: JSON.stringify({
          title: newTournamentTitle.trim(),
          description: newTournamentDesc.trim(),
          quizId: selectedQuizId,
        }),
      });
      setNewTournamentTitle('');
      setNewTournamentDesc('');
      setStatusMsg(`Tournament "${res.tournament.title}" scheduled.`);
      await fetchLobbyData();
      await handleInspectTournament(res.tournament.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create tournament.');
    }
  };

  const handleJoinTournament = async (id: string) => {
    if (!user) return onRequireAuth();
    setErrorMsg('');
    try {
      await apiFetch(`/api/tournaments/${id}/join`, { method: 'POST' });
      setStatusMsg('Joined tournament bracket.');
      await fetchLobbyData();
      await handleInspectTournament(id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to join tournament.');
    }
  };

  const handleLaunchTournament = async (id: string) => {
    if (!user) return onRequireAuth();
    setErrorMsg('');
    try {
      const res = await apiFetch<{ roomCode: string }>(`/api/tournaments/${id}/launch`, {
        method: 'POST',
      });
      setJoinCode(res.roomCode);
      connectAndJoin(res.roomCode);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to launch tournament room.');
    }
  };

  const handleFinishTournament = async (id: string) => {
    if (!user) return onRequireAuth();
    setErrorMsg('');
    try {
      await apiFetch(`/api/tournaments/${id}/finish`, { method: 'POST' });
      setStatusMsg('Tournament finalized and podium XP awarded.');
      await fetchLobbyData();
      await handleInspectTournament(id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to finalize tournament.');
    }
  };

  const isHost = Boolean(roomState && myUserId && roomState.hostUserId === myUserId);
  const pendingInvites = duels.filter((d) => d.status === 'pending' && d.opponentId === user?.id);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100">
            Live Arena, Study Rooms & Quiz Duels
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Real-time multiplayer matches, collaborative Study Rooms with WebRTC voice + shared whiteboard, and 1v1 Quiz Duels.
          </p>
        </div>

        {roomState && (
          <div className="flex items-center gap-2 text-xs font-mono-tabular">
            <span
              className={`h-2 w-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
              aria-hidden="true"
            />
            <span>{wsConnected ? 'WebSocket Live' : 'Reconnecting'}</span>
            <span>·</span>
            <span className="uppercase">{roomState.mode?.replace('_', ' ') || 'arena'}</span>
            <span>·</span>
            <span>Room {roomState.code}</span>
          </div>
        )}
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {!roomState ? (
        <>
          {/* Mode Tabs */}
          <div className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
            {[
              { id: 'arena', label: 'Multiplayer Arena', icon: Users },
              { id: 'study_room', label: 'Study Room (Voice & Whiteboard)', icon: PenTool },
              { id: 'duel', label: '1v1 Quiz Duel', icon: Swords },
              { id: 'tournament', label: `Tournaments (${tournaments.length})`, icon: Trophy },
            ].map((item) => {
              const Icon = item.icon;
              const isSelected =
                item.id === 'tournament'
                  ? lobbySection === 'tournaments'
                  : lobbySection === 'rooms' && lobbyMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'tournament') {
                      setLobbySection('tournaments');
                    } else {
                      setLobbySection('rooms');
                      setLobbyMode(item.id as ArenaRoomMode);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                    isSelected
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {pendingInvites.length > 0 && (
            <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <h2 className="font-display text-sm font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <Swords className="w-4 h-4" />
                Incoming Quiz Duel Challenges ({pendingInvites.length})
              </h2>
              <div className="space-y-2">
                {pendingInvites.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white dark:bg-[#0B1120] border border-amber-500/30 p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {d.challengerName} challenged you to "{d.quizTitle}"
                      </p>
                      <p className="text-[11px] font-mono-tabular text-slate-500">Room {d.roomCode}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleAcceptDuel(d)}
                        className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Accept Duel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeclineDuel(d.id)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {lobbySection === 'tournaments' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-500" />
                  Host Scheduled Tournament
                </h2>
                <form onSubmit={handleCreateTournament} className="space-y-3">
                  <div>
                    <label htmlFor="tourney-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Tournament Title
                    </label>
                    <input
                      id="tourney-title"
                      type="text"
                      required
                      value={newTournamentTitle}
                      onChange={(e) => setNewTournamentTitle(e.target.value)}
                      placeholder="e.g. Global Systems Architecture Cup"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="tourney-quiz" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Competition Assessment
                    </label>
                    <select
                      id="tourney-quiz"
                      value={selectedQuizId}
                      onChange={(e) => setSelectedQuizId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    >
                      {quizzes.map((qz) => (
                        <option key={qz.id} value={qz.id}>
                          {qz.title} ({qz.questionCount ?? 0} questions)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="tourney-desc" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Tournament Format &amp; Notes
                    </label>
                    <input
                      id="tourney-desc"
                      type="text"
                      value={newTournamentDesc}
                      onChange={(e) => setNewTournamentDesc(e.target.value)}
                      placeholder="Timed live bracket · Bonus XP for podium finish"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!selectedQuizId}
                    className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Create Tournament
                  </button>
                </form>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Active &amp; Upcoming Brackets ({tournaments.length})
                  </h3>
                  {tournaments.length === 0 ? (
                    <p className="text-xs text-slate-500">No tournaments scheduled yet.</p>
                  ) : (
                    tournaments.map((t) => (
                      <div
                        key={t.id}
                        className={`rounded-lg border p-3.5 space-y-2 ${
                          activeTournamentDetail?.tournament.id === t.id
                            ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 text-xs">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{t.title}</p>
                            <p className="text-[11px] text-slate-500">{t.quizTitle} · {t.participantCount} joined</p>
                          </div>
                          <span className="font-mono-tabular uppercase text-[10px] font-semibold text-blue-600 dark:text-sky-400">
                            {t.status}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleInspectTournament(t.id)}
                            className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold"
                          >
                            View Bracket
                          </button>
                          {t.status !== 'completed' && (
                            <button
                              type="button"
                              onClick={() => void handleJoinTournament(t.id)}
                              className="rounded bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Join
                            </button>
                          )}
                          {t.roomCode && t.status === 'live' && (
                            <button
                              type="button"
                              onClick={() => {
                                setJoinCode(t.roomCode!);
                                connectAndJoin(t.roomCode!);
                              }}
                              className="rounded bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Enter Room {t.roomCode}
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
                {!activeTournamentDetail ? (
                  <p className="text-xs text-slate-500">
                    Select any tournament on the left to inspect participant standings, launch the live competition room, or finalize podium XP rewards.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                      <div>
                        <p className="text-[11px] font-mono-tabular uppercase text-blue-600 dark:text-sky-400">
                          Status: {activeTournamentDetail.tournament.status} {activeTournamentDetail.tournament.roomCode ? `· Room ${activeTournamentDetail.tournament.roomCode}` : ''}
                        </p>
                        <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                          {activeTournamentDetail.tournament.title}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Assessment: {activeTournamentDetail.tournament.quizTitle} · Organizer: {activeTournamentDetail.tournament.creatorName}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {user && (activeTournamentDetail.tournament.creatorId === user.id || user.role === 'admin') && activeTournamentDetail.tournament.status === 'upcoming' && (
                          <button
                            type="button"
                            onClick={() => void handleLaunchTournament(activeTournamentDetail.tournament.id)}
                            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white"
                          >
                            Launch Live Room
                          </button>
                        )}
                        {user && (activeTournamentDetail.tournament.creatorId === user.id || user.role === 'admin') && activeTournamentDetail.tournament.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => void handleFinishTournament(activeTournamentDetail.tournament.id)}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white"
                          >
                            Complete &amp; Award XP
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Tournament Standings ({activeTournamentDetail.participants.length})
                      </h4>
                      {activeTournamentDetail.participants.length === 0 ? (
                        <p className="text-xs text-slate-500">No participants have joined yet.</p>
                      ) : (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                          {activeTournamentDetail.participants.map((p, idx) => (
                            <div key={p.userId} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                              <div>
                                <span className="font-mono-tabular text-slate-400 mr-2">#{p.rank || idx + 1}</span>
                                <strong className="text-slate-900 dark:text-slate-100">{p.displayName}</strong>
                              </div>
                              <span className="font-mono-tabular font-semibold text-blue-600 dark:text-sky-400">
                                {p.score} pts ({p.bestPercentage}%)
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </section>
            </div>
          ) : (
          <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Host / Challenge Card */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
              <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                {lobbyMode === 'duel'
                  ? 'Challenge a Peer to a Quiz Duel'
                  : lobbyMode === 'study_room'
                    ? 'Launch Collaborative Study Room'
                    : 'Host a Live Match'}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {lobbyMode === 'duel'
                  ? 'Pick a peer challenger and assessment for a timed head-to-head duel.'
                  : lobbyMode === 'study_room'
                    ? 'Collaborate using the shared real-time whiteboard, voice channel, and synchronized quiz walkthroughs.'
                    : 'Select any published assessment to generate a live room code and invite participants.'}
              </p>

              <div>
                <label htmlFor="arena-quiz-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Select Assessment
                </label>
                <select
                  id="arena-quiz-select"
                  value={selectedQuizId}
                  onChange={(e) => setSelectedQuizId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm"
                >
                  {quizzes.map((qz) => (
                    <option key={qz.id} value={qz.id}>
                      {qz.title} ({qz.questionCount ?? 0} questions)
                    </option>
                  ))}
                </select>
              </div>

              {(lobbyMode === 'duel' || lobbyMode === 'study_room') && (
                <div>
                  <label htmlFor="arena-peer-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    {lobbyMode === 'duel' ? 'Select Opponent' : 'Invite Study Peer (optional)'}
                  </label>
                  <select
                    id="arena-peer-select"
                    value={selectedPeerId}
                    onChange={(e) => setSelectedPeerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm"
                  >
                    {peers.length === 0 ? (
                      <option value="">No registered peers available yet</option>
                    ) : (
                      peers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.role} · {p.xp} XP)
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {lobbyMode !== 'duel' && (
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={isPublicRoom}
                    onChange={(e) => setIsPublicRoom(e.target.checked)}
                  />
                  List room in public Arena lobby
                </label>
              )}

              <button
                type="button"
                disabled={!selectedQuizId || (lobbyMode === 'duel' && !selectedPeerId)}
                onClick={() => void handleCreateRoom(lobbyMode)}
                className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white"
              >
                {lobbyMode === 'duel'
                  ? 'Send Quiz Duel Challenge'
                  : lobbyMode === 'study_room'
                    ? 'Open Study Room'
                    : 'Create Live Room'}
              </button>
            </section>

            {/* Join Existing Room */}
            <form
              onSubmit={handleJoinSubmit}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4"
            >
              <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                Join by Room Code
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Enter the 6-character code shared by your host, study group, or duel challenger.
              </p>
              {!user && (
                <div>
                  <label htmlFor="arena-guest-name" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Display Name
                  </label>
                  <input
                    id="arena-guest-name"
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Challenger Name"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm"
                  />
                </div>
              )}
              <div>
                <label htmlFor="arena-room-code" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Room Code
                </label>
                <input
                  id="arena-room-code"
                  type="text"
                  required
                  maxLength={8}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="e.g. X9K4M2"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-mono-tabular uppercase"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-semibold"
              >
                Join Match / Study Room
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Active Public Rooms */}
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Active Public Rooms
                  </h2>
                  <p className="text-xs text-slate-500">
                    Live Arena and Study Rooms open for immediate participation.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchLobbyData()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </button>
              </div>

              {publicRooms.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No active public rooms right now. Host a room above to start a live session.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {publicRooms.map((r) => (
                    <div
                      key={r.code}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <p className="text-xs font-mono-tabular font-semibold text-blue-600 dark:text-sky-400">
                          {r.code} · {r.mode === 'study_room' ? 'Study Room' : 'Arena'} · {r.status === 'lobby' ? 'Lobby Open' : 'Live'}
                        </p>
                        <h3 className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                          {r.quizTitle}
                        </h3>
                        <p className="mt-1 text-[11px] font-mono-tabular text-slate-500">
                          {r.participantCount} joined · {r.totalQuestions} questions
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setJoinCode(r.code);
                          connectAndJoin(r.code);
                        }}
                        className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Join Room
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Duel Leaderboard */}
            <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Duel Leaderboard
                  </h2>
                  <p className="text-xs text-slate-500">
                    Head-to-head 1v1 win/loss records and duel points.
                  </p>
                </div>
                <Swords className="w-4 h-4 text-blue-500" />
              </div>

              {duelLeaderboard.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No completed Quiz Duels recorded yet. Challenge a peer to claim top rank.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {duelLeaderboard.slice(0, 10).map((entry, idx) => (
                    <div key={entry.userId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          <span className="font-mono-tabular text-slate-400 mr-2">#{idx + 1}</span>
                          {entry.displayName}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-slate-500">
                          {entry.wins}W · {entry.losses}L · {entry.draws}D
                        </p>
                      </div>
                      <span className="font-mono-tabular font-bold text-blue-600 dark:text-sky-400">
                        {entry.duelPoints} pts
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
          </>
          )}
        </>
      ) : (
        <div className="space-y-6">
          {/* Room Collaboration Bar (Voice + Whiteboard Toggle) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowWhiteboard((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold ${
                  showWhiteboard
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-sky-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                {showWhiteboard ? 'Hide Whiteboard' : 'Open Collaborative Whiteboard'}
              </button>

              <button
                type="button"
                onClick={() => void handleToggleVoice()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${
                  voiceActive
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                {voiceActive ? 'Leave Voice Chat' : 'Join Voice Chat (WebRTC)'}
              </button>

              {voiceActive && (
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold"
                >
                  {voiceMuted ? <MicOff className="w-3.5 h-3.5 text-red-500" /> : <Mic className="w-3.5 h-3.5 text-emerald-500" />}
                  {voiceMuted ? 'Unmute Mic' : 'Mute Mic'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {voicePeers.length > 0 && (
                <span className="text-[11px] font-mono-tabular text-emerald-600 dark:text-emerald-400">
                  Voice peers: {voicePeers.join(', ')}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  stopVoiceChat();
                  wsRef.current?.close();
                  setRoomState(null);
                  setShowWhiteboard(false);
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Leave Room
              </button>
            </div>
          </div>

          {voiceNotice && (
            <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-2 text-xs text-blue-700 dark:text-sky-300">
              {voiceNotice}
            </div>
          )}

          {showWhiteboard && (
            <CollaborativeWhiteboard
              strokes={whiteboardStrokes}
              onStrokeComplete={handleWhiteboardStroke}
              onClear={handleWhiteboardClear}
            />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Active Room Stage */}
            <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <p className="text-xs font-mono-tabular text-slate-500">
                    Room Code: <strong className="text-blue-600 dark:text-sky-400">{roomState.code}</strong> ·{' '}
                    {roomState.status === 'lobby'
                      ? 'Waiting in Lobby'
                      : roomState.status === 'finished'
                        ? 'Match Complete'
                        : `Question ${roomState.currentQuestionIndex + 1} of ${roomState.totalQuestions}`}
                  </p>
                  <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                    {roomState.quizTitle}
                  </h2>
                </div>

                {roomState.status === 'question' && (
                  <div className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-3.5 py-1.5 font-mono-tabular text-sm font-bold text-blue-600 dark:text-sky-400">
                    {countdownSec}s
                  </div>
                )}
              </div>

              {roomState.status === 'lobby' && (
                <div className="py-8 text-center space-y-4">
                  <Users className="w-10 h-10 mx-auto text-blue-500" />
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Share room code <strong className="font-mono-tabular">{roomState.code}</strong> with participants.{' '}
                    {roomState.participants.length} participant{roomState.participants.length === 1 ? '' : 's'} connected.
                  </p>
                  {isHost ? (
                    <button
                      type="button"
                      onClick={() => sendWs({ type: 'room:start' })}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
                    >
                      <Play className="w-4 h-4" />
                      {roomState.mode === 'duel' ? 'Start Quiz Duel' : 'Start Session'}
                    </button>
                  ) : (
                    <p className="text-xs text-slate-500">Waiting for host to launch the first question...</p>
                  )}
                </div>
              )}

              {(roomState.status === 'question' || roomState.status === 'reveal') && roomState.currentQuestion && (
                <div className="space-y-4">
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {roomState.currentQuestion.title}
                  </h3>

                  {(() => {
                    const rawMedia = roomState.currentQuestion?.mediaUrl || '';
                    const safeMedia = rawMedia ? sanitizeExternalUrl(rawMedia) : null;
                    if (!safeMedia) return null;
                    if (roomState.currentQuestion?.type === 'audio_based') {
                      return <audio controls src={safeMedia} className="w-full" />;
                    }
                    if (roomState.currentQuestion?.type === 'video_based') {
                      return <video controls src={safeMedia} className="w-full max-h-64 rounded-lg bg-black" />;
                    }
                    return (
                      <img
                        src={safeMedia}
                        alt={roomState.currentQuestion.title}
                        referrerPolicy="no-referrer"
                        className="max-h-64 rounded-lg border border-slate-200 dark:border-slate-800 object-contain"
                      />
                    );
                  })()}

                  {roomState.currentQuestion.options.length > 0 && roomState.currentQuestion.type === 'multiple_select' ? (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-500">Select all matching options, then lock your selection.</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {roomState.currentQuestion.options.map((opt) => {
                          const checked = selectedMulti.includes(opt.id);
                          const correctArr = Array.isArray(roomState.lastReveal?.correctAnswer)
                            ? (roomState.lastReveal?.correctAnswer as string[])
                            : [];
                          const isCorrectReveal = roomState.status === 'reveal' && correctArr.includes(opt.id);
                          return (
                            <label
                              key={opt.id}
                              className={`flex items-center gap-2.5 rounded-lg border p-3.5 text-sm cursor-pointer transition-colors ${
                                isCorrectReveal
                                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                                  : checked
                                    ? 'border-blue-600 bg-blue-600/15 text-blue-700 dark:text-sky-300 font-semibold'
                                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={roomState.status !== 'question' || submittedAnswer === '__multi__'}
                                checked={checked}
                                onChange={() =>
                                  setSelectedMulti((prev) =>
                                    prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id],
                                  )
                                }
                                className="accent-blue-600"
                              />
                              <span>{opt.text}</span>
                            </label>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        disabled={roomState.status !== 'question' || selectedMulti.length === 0 || submittedAnswer === '__multi__'}
                        onClick={() => {
                          setSubmittedAnswer('__multi__');
                          sendWs({ type: 'room:answer', answer: selectedMulti });
                        }}
                        className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                      >
                        {submittedAnswer === '__multi__' ? 'Selection Locked' : 'Lock Selected Answers'}
                      </button>
                    </div>
                  ) : roomState.currentQuestion.options.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {roomState.currentQuestion.options.map((opt) => {
                        const picked = submittedAnswer === opt.id;
                        const isCorrectReveal =
                          roomState.status === 'reveal' &&
                          String(roomState.lastReveal?.correctAnswer) === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={roomState.status !== 'question' || Boolean(submittedAnswer)}
                            onClick={() => {
                              setSubmittedAnswer(opt.id);
                              sendWs({ type: 'room:answer', answer: opt.id });
                            }}
                            className={`rounded-lg border p-4 text-left text-sm transition-colors ${
                              isCorrectReveal
                                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                                : picked
                                  ? 'border-blue-600 bg-blue-600/15 text-blue-700 dark:text-sky-300 font-semibold'
                                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                            }`}
                          >
                            {opt.text}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (submittedAnswer.trim()) {
                          sendWs({ type: 'room:answer', answer: submittedAnswer.trim() });
                        }
                      }}
                      className="flex gap-2"
                    >
                      <input
                        type="text"
                        disabled={roomState.status !== 'question'}
                        value={submittedAnswer}
                        onChange={(e) => setSubmittedAnswer(e.target.value)}
                        placeholder="Type your response..."
                        className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={roomState.status !== 'question'}
                        className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
                      >
                        Lock Answer
                      </button>
                    </form>
                  )}

                  {roomState.status === 'reveal' && roomState.lastReveal && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 space-y-2">
                      <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        Official Answer: {JSON.stringify(roomState.lastReveal.correctAnswer)}
                      </p>
                      {roomState.lastReveal.explanation && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">{roomState.lastReveal.explanation}</p>
                      )}
                    </div>
                  )}

                  {isHost && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => sendWs({ type: 'room:next' })}
                        className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
                      >
                        <SkipForward className="w-4 h-4" />
                        {roomState.status === 'question' ? 'Reveal Answer Now' : 'Next Question'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {roomState.status === 'finished' && (
                <div className="py-6 text-center space-y-3">
                  <Trophy className="w-10 h-10 mx-auto text-amber-500" />
                  <h3 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                    Final Standings
                  </h3>
                  <p className="text-xs text-slate-500">
                    Winner: {roomState.participants[0]?.name || '—'} ({roomState.participants[0]?.score ?? 0} pts)
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      stopVoiceChat();
                      wsRef.current?.close();
                      setRoomState(null);
                      setShowWhiteboard(false);
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold"
                  >
                    Return to Lobby
                  </button>
                </div>
              )}
            </div>

            {/* Live Leaderboard */}
            <aside className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Live Leaderboard
              </h3>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {roomState.participants.map((p, idx) => (
                  <div key={p.userId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono-tabular text-slate-400 mr-2">#{idx + 1}</span>
                        {p.name}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono-tabular">
                        {p.correctCount} correct · streak {p.streak}
                      </p>
                    </div>
                    <span className="font-mono-tabular font-bold text-blue-600 dark:text-sky-400">
                      {p.score} pts
                    </span>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
