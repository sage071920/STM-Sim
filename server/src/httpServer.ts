// HTTP server for the built UI and the WebSocket to the browser. Local use only: bound to
// 127.0.0.1, and both Host and Origin are checked so that no other website can reach it.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { parseClientMessage } from './clientMessages.ts';
import { errorMessage, log } from './logger.ts';
import { WEB_DIST_DIR } from './paths.ts';
import type { Session } from './session.ts';

export const HOST = '127.0.0.1';
const WS_PATH = '/ws';
const MAX_WS_PAYLOAD = 16 * 1024;
const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;
const FRAME_PREFIX = '{"t":"f"';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function allowedHosts(port: number): string[] {
  return [`localhost:${port}`, `${HOST}:${port}`];
}

/** Origin of the Vite dev server during UI development; only loopback addresses are accepted. */
export function devOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const loopback = url.hostname === 'localhost' || url.hostname === HOST;
    return url.protocol === 'http:' && loopback ? url.origin : null;
  } catch {
    return null;
  }
}

function allowedOrigins(port: number): string[] {
  const origins = allowedHosts(port).map((host) => `http://${host}`);
  const dev = devOrigin(process.env.STM_SIM_DEV_ORIGIN);
  return dev ? [...origins, dev] : origins;
}

/** Both checks must pass: Host stops DNS rebinding, Origin stops other websites. */
export function isUpgradeAllowed(request: Pick<IncomingMessage, 'url' | 'headers'>, port: number): boolean {
  const hostOk = allowedHosts(port).includes(request.headers.host ?? '');
  const originOk = allowedOrigins(port).includes(request.headers.origin ?? '');
  return request.url === WS_PATH && hostOk && originOk;
}

function securityHeaders(port: number): Record<string, string> {
  const sockets = allowedHosts(port).map((host) => `ws://${host}`).join(' ');
  return {
    'Content-Security-Policy':
      `default-src 'self'; connect-src 'self' ${sockets}; img-src 'self' data:; ` +
      `style-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; ` +
      // No other website may embed the page (clickjacking); VS Code's built-in browser may.
      `frame-ancestors 'self' vscode-webview:`,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-cache',
  };
}

function send(response: ServerResponse, status: number, text: string, headers: Record<string, string>): void {
  response.writeHead(status, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(text);
}

/** Maps a request path to a file inside web/dist; null when it would leave that folder. */
export function resolveStaticPath(urlPath: string, root: string = WEB_DIST_DIR): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0] ?? '/');
  } catch {
    return null;
  }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const file = path.resolve(root, relative);
  return file === root || file.startsWith(root + path.sep) ? file : null;
}

async function serveStatic(request: IncomingMessage, response: ServerResponse, headers: Record<string, string>): Promise<void> {
  const file = resolveStaticPath(request.url ?? '/');
  if (!file) {
    send(response, 400, 'Ungültiger Pfad', headers);
    return;
  }
  try {
    const info = await stat(file);
    if (!info.isFile()) {
      send(response, 404, 'Nicht gefunden', headers);
      return;
    }
    const type = CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream';
    response.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': String(info.size) });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    // pipeline() closes the file when the browser aborts and reports read errors here.
    await pipeline(createReadStream(file), response);
  } catch {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    const hint = request.url === '/' ? 'Die Oberfläche ist noch nicht gebaut. Starte mit "npm start".' : 'Nicht gefunden';
    send(response, 404, hint, headers);
  }
}

function attachSocket(socket: WebSocket, session: Session): void {
  const unsubscribe = session.subscribe((payload) => {
    if (socket.readyState !== socket.OPEN) return;
    // A tab in the background must not make the server queue frames without limit. Only
    // frames are dropped (the next one replaces them); status and serial text always go out.
    const lagging = socket.bufferedAmount > MAX_BUFFERED_BYTES;
    if (lagging && payload.startsWith(FRAME_PREFIX)) return;
    socket.send(payload);
  });
  socket.on('message', (data, isBinary) => {
    if (isBinary) return;
    const message = parseClientMessage(data.toString());
    if (!message) return;
    session.handle(message).catch((error: unknown) => log.error(`[ws] ${errorMessage(error)}`));
  });
  socket.on('close', unsubscribe);
  socket.on('error', unsubscribe);
}

export interface RunningServer {
  readonly port: number;
  close(): Promise<void>;
}

export function startHttpServer(session: Session, port: number): Promise<RunningServer> {
  const headers = securityHeaders(port);
  const hosts = allowedHosts(port);

  const server = http.createServer((request, response) => {
    if (!hosts.includes(request.headers.host ?? '')) {
      send(response, 403, 'Nur lokaler Zugriff', headers);
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      send(response, 405, 'Methode nicht erlaubt', headers);
      return;
    }
    serveStatic(request, response, headers).catch((error: unknown) => {
      log.error(`[http] ${errorMessage(error)}`);
      if (!response.headersSent) send(response, 500, 'Interner Fehler', headers);
    });
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD });
  server.on('upgrade', (request, socket, head) => {
    if (!isUpgradeAllowed(request, port)) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => attachSocket(ws, session));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      resolve({
        port,
        close: () =>
          new Promise<void>((done) => {
            for (const client of sockets.clients) client.terminate();
            sockets.close();
            server.close(() => done());
          }),
      });
    });
  });
}
