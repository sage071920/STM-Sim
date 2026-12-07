// Serial monitor: everything the sketch sends with Serial.print(), plus a line to send
// text back (Serial.read()).
import type { ClientMessage } from '../../../shared/protocol.ts';
import { h, setText } from '../lib/dom.ts';

const MAX_CHARS = 120_000;
const TRIM_TO_CHARS = 80_000;
const STICK_TO_BOTTOM_PX = 24;

const LINE_ENDINGS: readonly { readonly label: string; readonly value: string }[] = [
  { label: 'Neue Zeile (\\n)', value: '\n' },
  { label: 'CR + LF (\\r\\n)', value: '\r\n' },
  { label: 'Kein Zeilenende', value: '' },
];

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export interface SerialMonitor {
  readonly element: HTMLElement;
  /** UART bytes from the core, hex encoded. */
  appendHex(hex: string): void;
  /** Text the sketch wrote with plain printf(). */
  appendText(text: string): void;
  clear(): void;
  setBaud(baud: number | null): void;
  /** Writes collected text to the page; called once per animation frame. */
  flush(): void;
}

export function buildSerialMonitor(send: (message: ClientMessage) => void): SerialMonitor {
  let decoder = new TextDecoder('utf-8');
  let pending = '';
  const text = document.createTextNode('');

  const output = h('pre', { className: 'terminal__output mono', tabindex: 0, 'aria-label': 'Ausgabe der seriellen Schnittstelle' });
  output.append(text);
  const empty = h('p', { className: 'terminal__empty' }, 'Noch keine Ausgabe. Serial.begin(9600) und Serial.println("Hallo") schreiben hierher.');
  const baudTag = h('span', { className: 'mono tag' }, '– Baud');

  const input = h('input', {
    className: 'field terminal__input mono',
    type: 'text',
    name: 'serial-input',
    autocomplete: 'off',
    maxlength: 200,
    placeholder: 'Text an das Programm senden …',
    'aria-label': 'Text an das Programm senden',
  });
  const ending = h('select', { className: 'field', name: 'line-ending', 'aria-label': 'Zeilenende' });
  for (const option of LINE_ENDINGS) {
    ending.append(h('option', { value: option.value }, option.label));
  }
  const form = h('form', { className: 'terminal__send' }, input, ending, h('button', { className: 'btn', type: 'submit' }, 'Senden'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value + ending.value;
    if (text.length > 0) {
      send({ type: 'serial', text });
      input.value = '';
    }
  });

  const clearButton = h('button', { className: 'btn btn--quiet', type: 'button' }, 'Leeren');

  const element = h(
    'section',
    { className: 'panel terminal', 'aria-labelledby': 'serial-heading' },
    h(
      'header',
      { className: 'panel__head' },
      h('h2', { className: 'panel__title', id: 'serial-heading' }, h('span', { className: 'panel__index mono' }, '02'), 'Serieller Monitor'),
      baudTag,
      clearButton,
    ),
    h('div', { className: 'terminal__screen' }, empty, output),
    form,
  );

  const clearOutput = (): void => {
    text.data = '';
    pending = '';
    decoder = new TextDecoder('utf-8');
    empty.hidden = false;
  };
  clearButton.addEventListener('click', clearOutput);

  return {
    element,
    appendHex(hex: string): void {
      pending += decoder.decode(hexToBytes(hex), { stream: true });
    },
    appendText(text: string): void {
      pending += text;
    },
    clear: clearOutput,
    setBaud(baud: number | null): void {
      setText(baudTag, baud ? `${baud} Baud` : '– Baud');
    },
    flush(): void {
      if (pending === '') return;
      const stick = output.scrollHeight - output.scrollTop - output.clientHeight < STICK_TO_BOTTOM_PX;
      text.appendData(pending.replaceAll('\r\n', '\n').replaceAll('\r', '\n'));
      pending = '';
      empty.hidden = true;
      if (text.length > MAX_CHARS) {
        text.deleteData(0, text.length - TRIM_TO_CHARS);
      }
      if (stick) {
        output.scrollTop = output.scrollHeight;
      }
    },
  };
}
