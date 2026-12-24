/**
 * A second tap while the first is still travelling (weak signal) must not write twice. Identical
 * writes in flight share one request; once it has answered or failed, the next tap is a new one.
 * Reads are left alone: a reload after a save must never get an answer asked for before it.
 */
const WRITES = /^(create|add|save|update|delete|import|decline|set|reschedule|mark|correct|send|rotate)/;

export function onceInFlight<T extends object>(api: T): T {
  const pending = new Map<string, Promise<unknown>>();
  return Object.fromEntries(Object.entries(api).map(([name, fn]) => {
    if (!WRITES.test(name)) return [name, fn];
    return [name, (...args: unknown[]) => {
      const key = JSON.stringify([name, args]);
      let running = pending.get(key);
      if (!running) {
        running = (fn as (...a: unknown[]) => Promise<unknown>)(...args).finally(() => pending.delete(key));
        pending.set(key, running);
      }
      return running;
    }];
  })) as T;
}
