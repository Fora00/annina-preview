import type { Data } from "./data";
import type { AvailabilitySettings } from "./types";
import { friendlyError } from "@factory/common/app";

/**
 * Talks to the mock backend (backend/mock/backend.mjs, started by
 * `pnpm demo annina`), which keeps the state in a JSON file and runs on the same
 * origin as the page, so there is no CORS and no login. The path is
 * origin-relative on purpose: the demo server owns it, whatever `base` is.
 */
async function rpc<T>(method: string, ...args: unknown[]): Promise<T> {
  const res = await fetch(`/__mock/rpc/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ args }),
  });
  const body = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!res.ok) throw new Error(body.error ?? `server di prova: errore ${res.status}`);
  return body.result as T;
}

/**
 * The demo server loads its code once, when it starts; the app is rebuilt on its own. After
 * the backend changes, a server that was already running answers in the OLD shape. Say so,
 * with what to do, instead of letting a page fail on a missing field.
 */
async function currentSettings(): Promise<AvailabilitySettings> {
  const settings = await rpc<Record<string, unknown>>("getAvailabilitySettings");
  if (!Array.isArray(settings?.breeds)) {
    throw new Error("Il server di prova è più vecchio dell'app (non conosce l'elenco delle razze). Fermalo con Ctrl+C e rilancia: pnpm demo --annina");
  }
  return settings as unknown as AvailabilitySettings;
}

export const mockData: Data = {
  listAppointments: (from, to) => rpc("listAppointments", from, to),
  createAppointment: (dogId, startsAt, duration, notes) => rpc("createAppointment", dogId, startsAt, duration, notes),
  setAppointmentStatus: (id, status) => rpc("setAppointmentStatus", id, status),
  rescheduleAppointment: (id, startsAt, duration, notes) => rpc("rescheduleAppointment", id, startsAt, duration, notes),
  listInbox: () => rpc("listInbox"),
  countOpenInbox: () => rpc("countOpenInbox"),
  markInboxHandled: (id) => rpc("markInboxHandled", id),
  correctInboxContacts: (row, contacts) => rpc("correctInboxContacts", row.id, contacts),
  declineRequest: (id, note) => rpc("declineRequest", id, note),
  async sendConfirmation(inboxId, kind, appointment, note) {
    try { return await rpc("sendConfirmation", inboxId, kind, appointment, note); }
    catch (e) { return { status: "failed", error: friendlyError(e) }; }
  },
  listEmails: () => rpc("listEmails"),
  importBooking: (id, dogId, startsAt, duration) => rpc("importBooking", id, dogId, startsAt, duration),
  importIntake: (id) => rpc("importIntake", id),
  listDogs: (query) => rpc("listDogs", query),
  getDog: (id) => rpc("getDog", id),
  saveDog: (id, dog, owner) => rpc("saveDog", id, dog, owner),
  createDog: (dog, owner, paper) => rpc("createDog", dog, owner, paper),
  addVisit: (dogId, visit) => rpc("addVisit", dogId, visit),
  getIcsToken: () => rpc("getIcsToken"),
  rotateIcsToken: () => rpc("rotateIcsToken"),
  exportAll: () => rpc("exportAll"),
  addPaperConsent: (dogId, name) => rpc("addPaperConsent", dogId, name),
  getAvailabilitySettings: currentSettings,
  saveAvailabilitySettings: (settings) => rpc("saveAvailabilitySettings", settings),
  listClosures: () => rpc("listClosures"),
  addClosure: (startsOn, endsOn, note) => rpc("addClosure", startsOn, endsOn, note),
  deleteClosure: (id) => rpc("deleteClosure", id),
  listListino: () => rpc("listListino"),
  addListino: (item) => rpc("addListino", item),
  updateListino: (id, item) => rpc("updateListino", id, item),
  deleteListino: (id) => rpc("deleteListino", id),
  getContatti: () => rpc("getContatti"),
  saveContatti: (contacts) => rpc("saveContatti", contacts),
};
