import { AppError } from "../core/errors.js";

/**
 * Caps how many calls to iTop are in flight at once (ITOP_MAX_CONCURRENCY).
 *
 * iTop serves each REST call in its own Apache worker and boots for every one
 * of them (docs/performance.md, section 6). Without a cap, a burst of screens
 * from many agents opens as many connections as it likes: past the number of
 * workers Apache queues them anyway, and past the CPU cores every call gets
 * slower together. A cap a little above the engine's cores keeps calls
 * finishing at full speed and queues the rest here, where a cancelled browser
 * request leaves the queue instead of costing a worker.
 *
 * Off (no cap) by default: the right number depends on the engine's server.
 */
export class CallGate {
  private inFlight = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly max: number) {}

  get active(): number {
    return this.inFlight;
  }

  get queued(): number {
    return this.waiting.length;
  }

  /** Runs `work` once a slot is free. A caller abort while queued gives up the place. */
  async run<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (this.max <= 0) return work();
    await this.acquire(signal);
    try {
      return await work();
    } finally {
      this.release();
    }
  }

  private acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(new AppError("upstream_timeout", "Request aborted."));
    if (this.inFlight < this.max) {
      this.inFlight += 1;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const grant = () => {
        signal?.removeEventListener("abort", onAbort);
        // The slot is handed over by release(): inFlight stays the same.
        resolve();
      };
      const onAbort = () => {
        const i = this.waiting.indexOf(grant);
        if (i >= 0) this.waiting.splice(i, 1);
        reject(new AppError("upstream_timeout", "Request aborted."));
      };
      this.waiting.push(grant);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.inFlight -= 1;
  }
}
