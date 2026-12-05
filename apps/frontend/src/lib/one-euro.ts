/**
 * Causal 1-Euro Filter (Casiez, Roussel, Vogel, CHI 2012) driven by frame
 * media timestamps rather than callback wall-clock arrival.
 */

export interface OneEuroOptions {
  minCutoffHz: number;
  beta: number;
  dCutoffHz: number;
  resetGapMs: number;
}

function smoothingAlpha(cutoffHz: number, dtS: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtS);
}

export class OneEuroScalar {
  private value: number | null = null;
  private dx = 0;
  private lastStampMs: number | null = null;

  constructor(private readonly options: OneEuroOptions) {}

  reset(): void {
    this.value = null;
    this.dx = 0;
    this.lastStampMs = null;
  }

  filter(sample: number, timestampMs: number): number {
    if (this.value === null || this.lastStampMs === null) {
      this.value = sample;
      this.dx = 0;
      this.lastStampMs = timestampMs;
      return sample;
    }

    const gapMs = timestampMs - this.lastStampMs;
    if (gapMs <= 0) {
      return this.value;
    }
    if (gapMs > this.options.resetGapMs) {
      this.value = sample;
      this.dx = 0;
      this.lastStampMs = timestampMs;
      return sample;
    }

    const dtS = gapMs / 1000;
    const rawDx = (sample - this.value) / dtS;
    const alphaD = smoothingAlpha(this.options.dCutoffHz, dtS);
    this.dx = this.dx + alphaD * (rawDx - this.dx);

    const cutoff = this.options.minCutoffHz + this.options.beta * Math.abs(this.dx);
    const alpha = smoothingAlpha(cutoff, dtS);
    this.value = this.value + alpha * (sample - this.value);
    this.lastStampMs = timestampMs;
    return this.value;
  }
}

export class OneEuroPoint2D {
  private readonly fx: OneEuroScalar;
  private readonly fy: OneEuroScalar;

  constructor(options: OneEuroOptions) {
    this.fx = new OneEuroScalar(options);
    this.fy = new OneEuroScalar(options);
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
  }

  filter(x: number, y: number, timestampMs: number): { x: number; y: number } {
    return {
      x: this.fx.filter(x, timestampMs),
      y: this.fy.filter(y, timestampMs),
    };
  }
}
