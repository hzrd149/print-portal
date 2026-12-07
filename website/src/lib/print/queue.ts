// A first-in, first-out task queue with a concurrency cap per key. The tray
// keys tasks by print server, whose cap is its `max_pending_uploads`: an
// upload counts against it from `uploads_begin` until `jobs_submit`.

export interface QueueTask {
  id: string;
  /** Tasks with the same key share one concurrency cap. */
  key: string;
}

export class TaskQueue<T extends QueueTask> {
  private waiting: T[] = [];
  private running = new Map<string, T>();
  private idleWaiters: (() => void)[] = [];

  constructor(
    /** Runs one task; it handles its own errors (a rejection is ignored). */
    private readonly run: (task: T) => Promise<void>,
    /** How many tasks with `key` may run at once (at least 1). */
    private readonly limit: (key: string) => number,
    private readonly onChange: () => void = () => {},
  ) {}

  /** Queue a task; false when one with the same id is already queued or running. */
  push(task: T) {
    if (this.has(task.id)) return false;
    this.waiting.push(task);
    this.pump();
    this.onChange();
    return true;
  }

  /** Take a waiting task out of the queue; running tasks cannot be cancelled. */
  cancel(id: string) {
    const i = this.waiting.findIndex((t) => t.id === id);
    if (i < 0) return false;
    this.waiting.splice(i, 1);
    this.onChange();
    this.settleIdle();
    return true;
  }

  has(id: string) {
    return this.running.has(id) || this.waiting.some((t) => t.id === id);
  }

  isRunning(id: string) {
    return this.running.has(id);
  }

  /** Running tasks with `key`. */
  active(key: string) {
    let n = 0;
    for (const t of this.running.values()) if (t.key === key) n++;
    return n;
  }

  get size() {
    return this.waiting.length + this.running.size;
  }

  /** Resolves once nothing is queued or running. */
  idle(): Promise<void> {
    if (!this.size) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private pump() {
    for (const task of [...this.waiting]) {
      if (this.active(task.key) >= Math.max(1, this.limit(task.key))) continue;
      this.waiting.splice(this.waiting.indexOf(task), 1);
      this.running.set(task.id, task);
      void this.start(task);
    }
  }

  private async start(task: T) {
    try {
      await this.run(task);
    } catch {
      // The runner reports its own failures.
    } finally {
      this.running.delete(task.id);
      this.pump();
      this.onChange();
      this.settleIdle();
    }
  }

  private settleIdle() {
    if (this.size) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const w of waiters) w();
  }
}
