// Validation of everything the browser sends over the WebSocket (system boundary).
import { z } from 'zod';
import { BUTTONS, DIP_SWITCHES, MODULES, POTS } from '../../shared/board.ts';
import type { ButtonId, ModuleId, PinToken, PotId } from '../../shared/board.ts';
import type { ClientMessage } from '../../shared/protocol.ts';

const MAX_SERIAL_TEXT = 512;
const MAX_NAME_LENGTH = 64;

function oneOf<T extends string>(values: readonly T[]): z.ZodType<T> {
  return z.custom<T>((value) => typeof value === 'string' && (values as readonly string[]).includes(value));
}

const buttonId = oneOf<ButtonId>(BUTTONS.map((button) => button.id));
const potId = oneOf<PotId>(POTS.map((pot) => pot.id));
const moduleId = oneOf<ModuleId>(MODULES.map((module) => module.id));
const generatorTarget = z.union([z.literal('off'), z.custom<PinToken>((value) => value === 'A1' || value === 'A7')]);

const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('dip'), index: z.number().int().min(0).max(DIP_SWITCHES.length - 1), on: z.boolean() }),
  z.object({ type: z.literal('button'), id: buttonId, pressed: z.boolean() }),
  z.object({ type: z.literal('pot'), id: potId, milliVolt: z.number().finite() }),
  z.object({ type: z.literal('generator'), target: generatorTarget, hz: z.number().finite() }),
  z.object({ type: z.literal('module'), id: moduleId, attached: z.boolean() }),
  z.object({ type: z.literal('serial'), text: z.string().max(MAX_SERIAL_TEXT) }),
  z.object({ type: z.literal('speed'), speed: z.number().finite().positive() }),
  z.object({ type: z.literal('pause'), paused: z.boolean() }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('select'), sketch: z.string().max(MAX_NAME_LENGTH) }),
  z.object({ type: z.literal('create'), name: z.string().max(MAX_NAME_LENGTH) }),
  z.object({ type: z.literal('check') }),
]);

/** Parses a WebSocket text frame; null for anything that is not a valid client message. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = clientMessageSchema.safeParse(json);
  return result.success ? (result.data as ClientMessage) : null;
}
