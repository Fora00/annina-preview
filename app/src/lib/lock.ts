/**
 * The iPad in a client's hands: while the lock is on, every page but the client's sends back to it
 * (inline script in AppLayout). Her code takes it off. It is a curtain between two people at the same
 * desk, not security: it lives in sessionStorage, so closing the app also takes it off. That is on
 * purpose, or a forgotten code would lock her out. Against that, iPadOS has "Accesso guidato".
 */
const KEY = "baubau-lock", DRAFT = "baubau-draft";
export const locked = () => sessionStorage.getItem(KEY) !== null;
export const lock = () => sessionStorage.setItem(KEY, "1");
export function unlock() { sessionStorage.removeItem(KEY); sessionStorage.removeItem(DRAFT); }
export const draft = {
  get: (): Record<string, string> => { try { return JSON.parse(sessionStorage.getItem(DRAFT) ?? "{}"); } catch { return {}; } },
  set: (v: Record<string, string>) => sessionStorage.setItem(DRAFT, JSON.stringify(v)),
  clear: () => sessionStorage.removeItem(DRAFT),
};
