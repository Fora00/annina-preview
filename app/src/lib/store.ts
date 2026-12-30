/**
 * Where the data lives: this iPad, in IndexedDB. One record holds everything, so each operation is a
 * single transaction (read, change, write): all or nothing, even with two windows open or the app
 * killed half way. The first change of each day also keeps yesterday's state (KEEP copies), against
 * mistakes. A lost iPad is what the backup file is for.
 */
import { emptyState } from "./core.ts";
import type { State } from "./types.ts";

// The name is specific on purpose: on github.io every project shares one origin.
const DB = "baubau-barber", TABLE = "kv", KEEP = 14;
let opening: Promise<IDBDatabase> | null = null;

const STUCK = "L'archivio non risponde. Chiudi del tutto l'app e riaprila: le schede ci sono ancora.";

/**
 * Browsers keep the page just left frozen, for the Back button. Frozen while still CREATING the archive, it made
 * every later page wait for ever (seen in Chrome, about 1 first start in 20 under load). Holding a lock meanwhile makes the
 * browser drop that page instead. If the lock itself does not come in 2 seconds, go on without it.
 */
async function alone<T>(work: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return work();
  let started = false;
  try { return await navigator.locks.request("baubau-open", { signal: AbortSignal.timeout(2000) }, () => { started = true; return work(); }); }
  catch (e) { if (started) throw e; return work(); }
}

function open(): Promise<IDBDatabase> {
  // AppLayout hides a page it is sending elsewhere (not signed in, or a client has the iPad): it has no business here.
  if (document.documentElement.style.visibility === "hidden") return new Promise(() => {});
  return (opening ??= alone(() => new Promise<IDBDatabase>((resolve, reject) => {
    setTimeout(() => reject(new Error(STUCK)), 6000); // no effect once it has opened; never a silent empty page
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(TABLE);
    req.onsuccess = () => {
      // iPadOS can close the connection while the app sleeps: open it again next time.
      req.result.onclose = () => { opening = null; };
      req.result.onversionchange = () => { req.result.close(); opening = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(new Error("Non riesco ad aprire l'archivio su questo iPad. Chiudi l'app e riaprila."));
  })).catch((e) => { opening = null; throw e; }));
}

async function transaction(mode: IDBTransactionMode): Promise<IDBTransaction> {
  const start = (db: IDBDatabase) => db.transaction(TABLE, mode, { durability: "strict" });
  const db = await open();
  try { return start(db); }
  catch { opening = null; return start(await open()); } // the connection had been closed under us
}

const day = () => new Date().toLocaleDateString("sv-SE");

function run<T>(tx: IDBTransaction, work: (state: State, table: IDBObjectStore) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    let result: T, failure: unknown;
    const table = tx.objectStore(TABLE);
    const get = table.get("state");
    get.onsuccess = () => {
      try { result = work((get.result as State | undefined) ?? emptyState(), table); }
      catch (e) { failure = e; tx.abort(); }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure ?? new Error(tx.error?.name === "QuotaExceededError"
      ? "Lo spazio sull'iPad è finito: libera spazio e riprova. Non ho salvato." : "Non sono riuscita a salvare. Riprova."));
  });
}

export const read = async <T>(fn: (s: State) => T): Promise<T> => run(await transaction("readonly"), fn);

/** `fn` changes the state it is given. If it throws, nothing is written. */
export async function write<T>(fn: (s: State) => T): Promise<T> {
  return run(await transaction("readwrite"), (state, table) => {
    const before = structuredClone(state);
    const result = fn(state);
    state.changes += 1;
    keep(table, before);
    table.put(state, "state");
    return result;
  });
}

function keep(table: IDBObjectStore, before: State, key = `day-${day()}`) {
  const keys = table.getAllKeys();
  keys.onsuccess = () => {
    const days = (keys.result as string[]).filter((k) => k.startsWith("day-")).sort();
    if (days.includes(key)) return;
    table.put(before, key);
    for (const old of [...days, key].sort().slice(0, -KEEP)) table.delete(old);
  };
}

/** Restore: what was here is kept first, so a wrong file can be undone. */
export async function replace(next: State): Promise<void> {
  await run(await transaction("readwrite"), (state, table) => {
    table.put(state, "before-restore");
    // The file it came from is, by definition, an up-to-date copy.
    table.put({ ...next, changes: 0, backup: { at: new Date().toISOString(), changes: 0 } }, "state");
  });
}

export async function undoRestore(): Promise<boolean> {
  const tx = await transaction("readwrite");
  return new Promise((resolve, reject) => {
    let found = false;
    const get = tx.objectStore(TABLE).get("before-restore");
    get.onsuccess = () => { if (get.result) { found = true; tx.objectStore(TABLE).put(get.result, "state"); tx.objectStore(TABLE).delete("before-restore"); } };
    tx.oncomplete = () => resolve(found);
    tx.onabort = () => reject(new Error("Non sono riuscita a tornare indietro."));
  });
}
