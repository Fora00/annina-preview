import type { MailResult } from "./types";
import { say } from "./ui";

/** What to tell her after asking for an email: one sentence, with what to do when it did not go. */
export function mailMessage(r: MailResult, who = "il cliente"): { text: string; error: boolean } {
  switch (r.status) {
    case "sent": return { text: `Email inviata a ${r.to ?? who}.`, error: false };
    case "preview": return { text: `Email pronta per ${r.to ?? who} — in demo non parte davvero: la leggi in Impostazioni → Email ai clienti.`, error: false };
    case "already_sent": return { text: "L'email era già stata inviata: non la mando due volte.", error: false };
    default: return { text: r.error ?? `Email non inviata a ${who}. Scrivigli su WhatsApp.`, error: true };
  }
}

/* A message that must survive a page change (accept → the dog's page). sessionStorage can be
 * unavailable (private windows): then the message is simply not shown, the action still happened. */
const KEY = "bbb:flash";
export function setFlash(text: string, error = false) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ text, error })); } catch { /* not available */ }
}
export function showFlash() {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return;
    sessionStorage.removeItem(KEY);
    const { text, error } = JSON.parse(raw) as { text: string; error: boolean };
    say(text, error);
  } catch { /* nothing to show */ }
}
