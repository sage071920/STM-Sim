// WebSocket connection to the simulator server with automatic reconnect.
import type { ClientMessage, CoreMessage, ServerMessage } from '../../../shared/protocol.ts';

const RECONNECT_DELAY_MS = 800;

export type IncomingMessage = ServerMessage | CoreMessage;

export interface ConnectionHandlers {
  onMessage(message: IncomingMessage): void;
  onStateChange(connected: boolean): void;
}

export interface Connection {
  send(message: ClientMessage): void;
}

function socketUrl(): string {
  // In UI development the page comes from the Vite dev server, the socket from the simulator.
  const devPort = import.meta.env.VITE_SIM_PORT as string | undefined;
  const host = devPort ? `${location.hostname}:${devPort}` : location.host;
  return `ws://${host}/ws`;
}

function parse(data: unknown): IncomingMessage | null {
  if (typeof data !== 'string') return null;
  try {
    const value: unknown = JSON.parse(data);
    return typeof value === 'object' && value !== null ? (value as IncomingMessage) : null;
  } catch {
    return null;
  }
}

export function connect(handlers: ConnectionHandlers): Connection {
  let socket: WebSocket | null = null;

  const open = (): void => {
    const current = new WebSocket(socketUrl());
    socket = current;
    current.addEventListener('open', () => handlers.onStateChange(true));
    current.addEventListener('message', (event) => {
      const message = parse(event.data);
      if (message) handlers.onMessage(message);
    });
    current.addEventListener('close', () => {
      handlers.onStateChange(false);
      if (socket === current) {
        socket = null;
        window.setTimeout(open, RECONNECT_DELAY_MS);
      }
    });
  };
  open();

  return {
    send(message: ClientMessage): void {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
      }
    },
  };
}
