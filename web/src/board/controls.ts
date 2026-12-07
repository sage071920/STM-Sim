// Interaction behaviour for the operable parts of the board: momentary buttons, rotary
// knobs and toggles. Works with mouse, touch and keyboard.

const KNOB_SWEEP_DEGREES = 270;
const KNOB_STEP = 0.02;
const KNOB_BIG_STEP = 0.1;

export interface Momentary {
  /** Reflects a pressed state that came from the server (e.g. another browser tab). */
  setPressed(pressed: boolean): void;
}

/**
 * Makes an element behave like a push button that is held down: pressed while the pointer
 * or the Space/Enter key is down. Shift+click latches it until the next click.
 */
export function bindMomentary(target: SVGElement, onChange: (pressed: boolean) => void): Momentary {
  let pointerHeld = false;
  let keyHeld = false;
  let latched = false;
  let reported = false;

  const render = (pressed: boolean): void => {
    target.classList.toggle('is-pressed', pressed);
    target.classList.toggle('is-latched', latched);
    target.setAttribute('aria-pressed', String(pressed));
  };
  const emit = (): void => {
    const pressed = pointerHeld || keyHeld || latched;
    render(pressed);
    if (pressed !== reported) {
      reported = pressed;
      onChange(pressed);
    }
  };
  const releasePointer = (): void => {
    if (pointerHeld) {
      pointerHeld = false;
      emit();
    }
  };

  target.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    target.focus();
    if (event.shiftKey || latched) {
      latched = !latched;
    } else {
      pointerHeld = true;
      target.setPointerCapture(event.pointerId);
    }
    emit();
  });
  target.addEventListener('pointerup', releasePointer);
  target.addEventListener('pointercancel', releasePointer);
  target.addEventListener('lostpointercapture', releasePointer);
  target.addEventListener('keydown', (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      event.preventDefault();
      keyHeld = true;
      emit();
    }
  });
  target.addEventListener('keyup', (event) => {
    if (event.key === ' ' || event.key === 'Enter') {
      keyHeld = false;
      emit();
    }
  });
  target.addEventListener('blur', () => {
    keyHeld = false;
    emit();
  });

  return {
    setPressed(pressed: boolean): void {
      if (!pressed) latched = false;
      if (!pointerHeld && !keyHeld) {
        reported = pressed;
        render(pressed);
      }
    },
  };
}

/** Click or Space/Enter. A held key activates once, not on every key repeat. */
export function bindActivate(target: SVGElement, onActivate: () => void): void {
  target.addEventListener('click', onActivate);
  target.addEventListener('keydown', (event) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) onActivate();
    }
  });
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Position of a pointer event in the coordinate system of an SVG element. */
function localPoint(element: SVGGraphicsElement, event: PointerEvent): DOMPoint | null {
  const matrix = element.getScreenCTM();
  if (!matrix) return null;
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
}

/** Knob angle in degrees (0 = straight up, clockwise positive) for a value 0..1. */
export function knobAngle(value: number): number {
  return (clamp01(value) - 0.5) * KNOB_SWEEP_DEGREES;
}

/** Value 0..1 for a pointer position relative to the knob centre; the gap at the bottom clamps. */
export function knobValueAt(dx: number, dy: number): number {
  const degrees = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return clamp01(degrees / KNOB_SWEEP_DEGREES + 0.5);
}

export interface KnobOptions {
  readonly centerX: number;
  readonly centerY: number;
  /** Called while the user turns the knob. */
  onInput(value: number): void;
}

/** Makes an element a rotary control (role="slider" must be set by the caller). */
export function bindKnob(target: SVGGraphicsElement, options: KnobOptions, getValue: () => number): void {
  let dragging = false;

  const fromPointer = (event: PointerEvent): void => {
    const point = localPoint(target, event);
    if (!point) return;
    options.onInput(knobValueAt(point.x - options.centerX, point.y - options.centerY));
  };

  target.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    target.focus();
    dragging = true;
    target.classList.add('is-dragging');
    target.setPointerCapture(event.pointerId);
    fromPointer(event);
  });
  target.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    if (event.buttons === 0) {
      stop(); // the button was released outside the page
      return;
    }
    fromPointer(event);
  });
  const stop = (): void => {
    dragging = false;
    target.classList.remove('is-dragging');
  };
  target.addEventListener('pointerup', stop);
  target.addEventListener('pointercancel', stop);
  target.addEventListener('lostpointercapture', stop);

  target.addEventListener('keydown', (event) => {
    const steps: Readonly<Record<string, number>> = {
      ArrowRight: KNOB_STEP,
      ArrowUp: KNOB_STEP,
      ArrowLeft: -KNOB_STEP,
      ArrowDown: -KNOB_STEP,
      PageUp: KNOB_BIG_STEP,
      PageDown: -KNOB_BIG_STEP,
    };
    let next: number | null = null;
    if (event.key in steps) next = clamp01(getValue() + (steps[event.key] ?? 0));
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = 1;
    if (next !== null) {
      event.preventDefault();
      options.onInput(next);
    }
  });
  target.addEventListener(
    'wheel',
    (event) => {
      // Only a focused knob takes the wheel; otherwise the page keeps scrolling.
      if (document.activeElement !== target) return;
      event.preventDefault();
      options.onInput(clamp01(getValue() + (event.deltaY < 0 ? KNOB_STEP : -KNOB_STEP)));
    },
    { passive: false },
  );
}
