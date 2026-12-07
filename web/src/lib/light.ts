// How LEDs look to the eye: brightness follows the average current with a short
// persistence, and the eye compresses it (25 % duty already looks about half as bright).

const PERSISTENCE_MS = 32;
const PERCEPTION_GAMMA = 0.45;

/** Exponential smoothing of a set of channels towards their latest targets. */
export class Glow {
  private readonly values: Float32Array;
  private readonly targets: Float32Array;

  constructor(channels: number) {
    this.values = new Float32Array(channels);
    this.targets = new Float32Array(channels);
  }

  setTarget(channel: number, value: number): void {
    this.targets[channel] = Math.min(1, Math.max(0, value));
  }

  /** Advances by `elapsedMs` of real time and returns the smoothed value of each channel. */
  step(elapsedMs: number): Float32Array {
    const blend = 1 - Math.exp(-elapsedMs / PERSISTENCE_MS);
    for (let i = 0; i < this.values.length; i++) {
      const current = this.values[i] ?? 0;
      this.values[i] = current + ((this.targets[i] ?? 0) - current) * blend;
    }
    return this.values;
  }

  reset(): void {
    this.values.fill(0);
    this.targets.fill(0);
  }
}

/** Physical duty cycle (0..1) to perceived brightness (0..1). */
export function perceived(duty: number): number {
  if (duty <= 0.004) return 0;
  return Math.min(1, Math.pow(duty, PERCEPTION_GAMMA));
}

/** Opacity as an attribute value with limited precision (avoids pointless DOM writes). */
export function opacity(value: number): string {
  return (Math.round(value * 50) / 50).toFixed(2);
}
