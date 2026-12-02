import { Modality, type LiveServerMessage } from '@google/genai';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { getGeminiClient } from './aiService';
import { resolveSessionUser } from './auth';

let activeLiveSessions = 0;

export function getLiveTutorActiveCount(): number {
  return activeLiveSessions;
}

export function attachLiveTutorWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws/live-tutor') {
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (clientWs, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const token = url.searchParams.get('token') || '';
    const cookieHeader = req.headers.cookie || '';
    let cookieToken = '';
    for (const pair of cookieHeader.split(';')) {
      const idx = pair.indexOf('=');
      if (idx !== -1 && pair.slice(0, idx).trim() === 'qvn_session') {
        cookieToken = decodeURIComponent(pair.slice(idx + 1).trim());
      }
    }

    const authUser = resolveSessionUser(token || cookieToken);
    if (!authUser) {
      clientWs.send(JSON.stringify({ type: 'error', message: 'Sign in required to launch the Live Voice Tutor.' }));
      clientWs.close(4001, 'Authentication required');
      return;
    }

    const topicHint = (url.searchParams.get('topic') || 'General Studies').slice(0, 120);

    let ai;
    try {
      ai = getGeminiClient();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini unavailable';
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message:
            msg === 'GEMINI_API_KEY_NOT_CONFIGURED'
              ? 'GEMINI_API_KEY is not configured in Settings -> Secrets.'
              : msg,
        }),
      );
      clientWs.close(4002, 'Gemini unavailable');
      return;
    }

    activeLiveSessions += 1;
    let closed = false;
    let liveSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;

    const sessionPromise = ai.live.connect({
      model: 'gemini-3.8-live',
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        systemInstruction: `You are Nexus Live Voice Tutor inside QuizVerse Nexus, speaking with ${authUser.name} about "${topicHint}". Keep spoken answers crisp, encouraging, Socratic, and accurate.`,
      },
      callbacks: {
        onmessage: (message: LiveServerMessage) => {
          if (closed || clientWs.readyState !== WebSocket.OPEN) return;

          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
          }
          if (content?.outputTranscription?.text) {
            clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
            }
          }
          if (content?.interrupted) {
            clientWs.send(JSON.stringify({ interrupted: true }));
          }
        },
        onerror: (err) => {
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(
              JSON.stringify({
                type: 'error',
                message: err instanceof Error ? err.message : 'Live Tutor stream error.',
              }),
            );
          }
        },
        onclose: () => {
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'status', state: 'closed' }));
          }
        },
      },
    });

    sessionPromise
      .then((session) => {
        if (closed) {
          session.close();
          return;
        }
        liveSession = session;
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'status', state: 'ready', model: 'gemini-3.8-live' }));
        }
      })
      .catch((err) => {
        if (!closed && clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(
            JSON.stringify({
              type: 'error',
              message: err instanceof Error ? err.message : 'Unable to connect to Gemini Live Tutor.',
            }),
          );
          clientWs.close();
        }
      });

    let msgWindowStart = Date.now();
    let msgWindowCount = 0;

    clientWs.on('message', (raw) => {
      if (closed) return;
      const nowMs = Date.now();
      if (nowMs - msgWindowStart > 5000) {
        msgWindowStart = nowMs;
        msgWindowCount = 0;
      }
      msgWindowCount += 1;
      if (msgWindowCount > 120) {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'error', message: 'Live Tutor rate limit exceeded.' }));
        }
        return;
      }

      const rawText = raw.toString();
      if (rawText.length > 200_000) {
        return;
      }

      let msg: { audio?: string; text?: string };
      try {
        const parsed = JSON.parse(rawText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return;
        }
        msg = parsed as { audio?: string; text?: string };
      } catch {
        return;
      }

      if (typeof msg.audio === 'string' && msg.audio.length > 131_072) {
        return;
      }

      sessionPromise
        .then((session) => {
          if (closed) return;
          if (typeof msg.audio === 'string' && msg.audio.length > 0 && msg.audio.length <= 131_072) {
            session.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (typeof msg.text === 'string' && msg.text.trim().length > 0) {
            session.sendRealtimeInput({
              text: msg.text.trim().slice(0, 2000),
            });
          }
        })
        .catch(() => {});
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      activeLiveSessions = Math.max(0, activeLiveSessions - 1);
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close race
        }
      } else {
        sessionPromise
          .then((s) => {
            try {
              s.close();
            } catch {
              // ignore
            }
          })
          .catch(() => {});
      }
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });
}
