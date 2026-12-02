import { Modality, type LiveServerMessage } from '@google/genai';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { getGeminiClient } from '../aiRouter';
import { resolveSessionUser } from '../auth';
import { NEXUS_MODE_PROFILES, type NexusModeId } from '../../src/lib/nexusPrimeCore';
import { getPersonalizationProfile, getUserGrantedScopes } from './permissions';

let activeNexusVoiceSessions = 0;

export function getNexusVoiceActiveCount(): number {
  return activeNexusVoiceSessions;
}

export function attachNexusVoiceWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws/nexus-voice') {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs, req) => {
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
      clientWs.send(JSON.stringify({ type: 'error', code: 'AUTH_REQUIRED', message: 'Sign in required for NEXUS PRIME voice.' }));
      clientWs.close(4001, 'Authentication required');
      return;
    }

    const grantedScopes = getUserGrantedScopes(authUser.id);
    if (!grantedScopes.has('voice_live')) {
      clientWs.send(JSON.stringify({ type: 'error', code: 'PERMISSION_REVOKED', message: 'Permission scope "voice_live" is revoked in Governance settings.' }));
      clientWs.close(4003, 'Voice permission revoked');
      return;
    }

    const profile = getPersonalizationProfile(authUser.id);
    const requestedVoice = url.searchParams.get('voice');
    const voiceName = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'].includes(String(requestedVoice))
      ? String(requestedVoice)
      : profile.voiceName;
    const modeId = (url.searchParams.get('mode') || profile.mode) as NexusModeId;
    const modeSpec = NEXUS_MODE_PROFILES.find((m) => m.id === modeId) || NEXUS_MODE_PROFILES[0];

    let ai;
    try {
      ai = getGeminiClient();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini unavailable';
      clientWs.send(
        JSON.stringify({
          type: 'error',
          code: msg === 'GEMINI_API_KEY_NOT_CONFIGURED' ? 'KEY_NOT_CONFIGURED' : 'GEMINI_UNAVAILABLE',
          fallback: 'browser_speech',
          message:
            msg === 'GEMINI_API_KEY_NOT_CONFIGURED'
              ? 'GEMINI_API_KEY is not configured in Settings -> Secrets. Use text mode or browser speech fallback.'
              : msg,
        }),
      );
      clientWs.close(4002, 'Gemini unavailable');
      return;
    }

    activeNexusVoiceSessions += 1;
    let closed = false;
    let liveSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;

    const sessionPromise = ai.live.connect({
      model: 'gemini-3.8-live',
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        systemInstruction: `You are NEXUS PRIME ∞ operating in ${modeSpec.label} voice mode for ${authUser.name}. ${modeSpec.systemPromptDirective} Keep spoken answers crisp, clear, and accurate.`,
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
                code: 'STREAM_ERROR',
                message: err instanceof Error ? err.message : 'NEXUS Voice stream error.',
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
          clientWs.send(
            JSON.stringify({
              type: 'status',
              state: 'ready',
              model: 'gemini-3.8-live',
              voiceName,
              mode: modeId,
            }),
          );
        }
      })
      .catch((err) => {
        if (!closed && clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(
            JSON.stringify({
              type: 'error',
              code: 'CONNECT_FAILED',
              message: err instanceof Error ? err.message : 'Unable to connect to Gemini Live.',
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
          clientWs.send(JSON.stringify({ type: 'error', code: 'RATE_LIMITED', message: 'Voice stream rate limit exceeded.' }));
        }
        return;
      }

      const rawText = raw.toString();
      if (rawText.length > 200_000) {
        return;
      }

      let msg: { audio?: string; text?: string; type?: string };
      try {
        const parsed = JSON.parse(rawText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return;
        }
        msg = parsed as { audio?: string; text?: string; type?: string };
      } catch {
        return;
      }

      if (msg.type === 'interrupt') {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ interrupted: true, state: 'LISTENING' }));
        }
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
      activeNexusVoiceSessions = Math.max(0, activeNexusVoiceSessions - 1);
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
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
