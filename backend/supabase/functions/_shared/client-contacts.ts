// Correcting the phone or email a client typed wrong on a request. Pure, shared by the app and the mock.
// The first value the client wrote is kept next to the corrected one, so a correction never hides it.
import { looksLikeEmail } from "./specs.ts";

export type RequestKind = "booking" | "intake";
export interface ClientContacts { phone: string; email: string }
type Payload = Record<string, string>;

const KEYS = { booking: { phone: "telefono", email: "email" }, intake: { phone: "owner_phone", email: "owner_email" } } as const;
/** Where the client's own words are kept. */
export const ORIGINAL = { phone: "contatto_originale_telefono", email: "contatto_originale_email" } as const;
const FIELDS = ["phone", "email"] as const;

export const contactsOf = (kind: RequestKind, p: Payload): ClientContacts => ({ phone: p[KEYS[kind].phone] ?? "", email: p[KEYS[kind].email] ?? "" });

/** The payload with the corrected contacts. Throws an Italian message when they cannot be right. */
export function correctContacts(kind: RequestKind, payload: Payload, input: ClientContacts): Payload {
  const next = { phone: input.phone.trim(), email: input.email.trim() };
  const digits = next.phone.replace(/\D/g, "").length;
  if (!next.phone && !next.email) throw new Error("Lascia almeno un telefono o un'email.");
  if (next.phone && (!/^\+?[\d\s().\/-]+$/.test(next.phone) || digits < 6 || digits > 15)) throw new Error("Controlla il telefono: non sembra un numero valido.");
  if (next.email && (next.email.length > 200 || !looksLikeEmail(next.email))) throw new Error("Controlla l'email: non sembra un indirizzo valido.");
  const out = { ...payload };
  for (const f of FIELDS) {
    const key = KEYS[kind][f], before = payload[key] ?? "";
    if (next[f] === before) continue;
    if (!(ORIGINAL[f] in out)) out[ORIGINAL[f]] = before;
    out[key] = next[f];
    if (out[ORIGINAL[f]] === next[f]) delete out[ORIGINAL[f]]; // put back as the client wrote it
  }
  return out;
}

/** Only the fields she corrected, as an owner patch for a dog already on file. Empty when nothing was. */
export function correctedContacts(kind: RequestKind, payload: Payload): { phone?: string | null; email?: string | null } {
  const now = contactsOf(kind, payload);
  return Object.fromEntries(FIELDS.filter((f) => ORIGINAL[f] in payload).map((f) => [f, now[f] || null]));
}
