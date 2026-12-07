import http from 'node:http';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import WebSocket from 'ws';
import { devOrigin, isUpgradeAllowed, startHttpServer } from './httpServer.ts';
import type { RunningServer } from './httpServer.ts';
import { Session } from './session.ts';

const PORT = 41987;

function upgradeRequest(headers: Record<string, string>, url = '/ws'): { url: string; headers: Record<string, string> } {
  return { url, headers };
}

describe('who may open the WebSocket', () => {
  test('the page served by the simulator itself', () => {
    expect(isUpgradeAllowed(upgradeRequest({ host: `localhost:${PORT}`, origin: `http://localhost:${PORT}` }), PORT)).toBe(true);
    expect(isUpgradeAllowed(upgradeRequest({ host: `127.0.0.1:${PORT}`, origin: `http://127.0.0.1:${PORT}` }), PORT)).toBe(true);
  });

  test.each([
    ['another website', { host: `localhost:${PORT}`, origin: 'https://evil.example' }],
    ['a page on another local port', { host: `localhost:${PORT}`, origin: 'http://localhost:8080' }],
    ['no origin (non-browser client)', { host: `localhost:${PORT}` }],
    ['an opaque origin', { host: `localhost:${PORT}`, origin: 'null' }],
    ['a rebound host name', { host: `attacker.example:${PORT}`, origin: `http://localhost:${PORT}` }],
  ])('not %s', (_name, headers) => {
    expect(isUpgradeAllowed(upgradeRequest(headers), PORT)).toBe(false);
  });

  test('only on the /ws path', () => {
    const headers = { host: `localhost:${PORT}`, origin: `http://localhost:${PORT}` };

    expect(isUpgradeAllowed(upgradeRequest(headers, '/other'), PORT)).toBe(false);
  });

  test('a development origin must be a loopback address', () => {
    expect(devOrigin('http://localhost:5173')).toBe('http://localhost:5173');
    expect(devOrigin('https://evil.example')).toBeNull();
    expect(devOrigin('not a url')).toBeNull();
    expect(devOrigin(undefined)).toBeNull();
  });
});

describe('running server', () => {
  let server: RunningServer;

  beforeAll(async () => {
    server = await startHttpServer(new Session(), PORT);
  });

  afterAll(async () => {
    await server.close();
  });

  function get(host: string): Promise<{ status: number; csp: string }> {
    return new Promise((resolve, reject) => {
      const request = http.get({ host: '127.0.0.1', port: PORT, path: '/', headers: { Host: host } }, (response) => {
        response.resume();
        resolve({ status: response.statusCode ?? 0, csp: String(response.headers['content-security-policy'] ?? '') });
      });
      request.on('error', reject);
    });
  }

  function connect(origin: string): Promise<'open' | 'refused'> {
    return new Promise((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { origin });
      socket.on('open', () => {
        socket.close();
        resolve('open');
      });
      socket.on('error', () => resolve('refused'));
    });
  }

  test('answers requests for a foreign host name with 403', async () => {
    const response = await get(`attacker.example:${PORT}`);

    expect(response.status).toBe(403);
  });

  test('sends a policy that forbids embedding by other websites', async () => {
    const response = await get(`127.0.0.1:${PORT}`);

    expect(response.status).not.toBe(403);
    expect(response.csp).toContain("frame-ancestors 'self' vscode-webview:");
    expect(response.csp).toContain("default-src 'self'");
  });

  test('accepts a WebSocket from its own page and refuses one from another website', async () => {
    expect(await connect(`http://127.0.0.1:${PORT}`)).toBe('open');
    expect(await connect('https://evil.example')).toBe('refused');
  });
});
