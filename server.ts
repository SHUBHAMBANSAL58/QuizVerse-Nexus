import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { initDatabase } from './server/db';
import { recordHttpRequestMetric } from './server/observability';
import { createApiRouter } from './server/routes';
import { attachArenaWebSocket } from './server/arenaWs';
import { attachLiveTutorWebSocket } from './server/liveTutorWs';
import { attachNexusVoiceWebSocket } from './server/nexusPrime/voiceWs';
import { attachPeerStudyWebSocket } from './server/peerStudyWs';

async function startServer() {
  initDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers & structured API request logging
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');

    if (req.path.startsWith('/api')) {
      const start = Date.now();
      const requestId = crypto.randomUUID().slice(0, 8);
      res.setHeader('X-Request-Id', requestId);
      res.on('finish', () => {
        const durationMs = Date.now() - start;
        recordHttpRequestMetric(res.statusCode, durationMs);
        if (process.env.NODE_ENV !== 'test') {
          console.log(
            JSON.stringify({
              level: res.statusCode >= 500 ? 'error' : 'info',
              requestId,
              method: req.method,
              path: req.path,
              status: res.statusCode,
              durationMs,
            }),
          );
        }
      });
    }
    next();
  });

  app.use('/api/ai/transcribe', express.json({ limit: '15mb' }));
  app.use('/api/multimodal/vision-analyze', express.json({ limit: '8mb' }));
  app.use('/api/nexus-prime/transcribe', express.json({ limit: '15mb' }));
  app.use('/api/nexus-prime/vision', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter());

  // Guarantee JSON 404 for unknown /api/* routes instead of falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized error handler (never leaks stack traces or secrets)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    console.error('Unhandled server error:', err instanceof Error ? err.message : 'Unknown error');
    if (!res.headersSent) {
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  });

  const server = http.createServer(app);
  attachArenaWebSocket(server);
  attachLiveTutorWebSocket(server);
  attachNexusVoiceWebSocket(server);
  attachPeerStudyWebSocket(server);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    // Vite 8 injects <script type="module" src="/@vite/client"> even when hmr: false,
    // which attempts to open a WebSocket on port 24678 and fails behind HTTPS proxies.
    // Serve a lightweight no-HMR client module with full CSS updateStyle/removeStyle support
    // and no-op HMR context hooks without opening any WebSocket.
    const noHmrViteClientJs = `import "/@vite/env";
const cspNonce = "document" in globalThis ? document.querySelector("meta[property=csp-nonce]")?.nonce : void 0;
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (cspNonce) style.setAttribute("nonce", cspNonce);
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = void 0; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`).forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
const hotDataMap = new Map();
function createHotContext(moduleUrl) {
  if (!hotDataMap.has(moduleUrl)) hotDataMap.set(moduleUrl, {});
  return {
    get data() { return hotDataMap.get(moduleUrl); },
    accept() {},
    acceptExports() {},
    acceptDeps() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
class ErrorOverlay extends ("HTMLElement" in globalThis ? HTMLElement : Object) {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`;

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(noHmrViteClientJs);
    });

    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`QuizVerse Nexus server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
