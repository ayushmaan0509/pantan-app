/**
 * Simulated network (build spec §11.3, §12). Every mock call waits 300–800 ms, or 1.5–3 s with
 * the Demo Panel's "Slow network" on. "Fail next request" makes exactly one call throw
 * NETWORK so screens show their retry UI. Under Jest the delay is always 0.
 */
import { ApiError } from '../types';

const isJest = () =>
  typeof process !== 'undefined' && !!process.env && !!process.env.JEST_WORKER_ID;

export class Latency {
  slow = false;
  private failNext = false;

  constructor(
    private readonly random: () => number = Math.random,
    private readonly disabled: boolean = isJest(),
  ) {}

  /** The delay the next call will use, in ms. */
  delayMs(): number {
    if (this.disabled) return 0;
    const [min, max] = this.slow ? [1500, 3000] : [300, 800];
    return min + Math.floor(this.random() * (max - min + 1));
  }

  failNextRequest(): void {
    this.failNext = true;
  }

  /** Awaited at the start of every API call. Throws NETWORK once after failNextRequest(). */
  async before(): Promise<void> {
    const ms = this.delayMs();
    if (ms > 0) await new Promise<void>((resolve) => setTimeout(resolve, ms));
    if (this.failNext) {
      this.failNext = false;
      throw new ApiError('NETWORK', 'No connection. Check your internet and try again.');
    }
  }
}
