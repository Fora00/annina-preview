// The confirmation email, as a PURE function: facts in, subject/text/HTML/calendar file out.
// No network, no Deno, no Node — the `send-confirmation` edge function and the local mock call
// the same code, and test/email.test.mjs checks what a person would actually read.
//
// Everything the visitor typed is untrusted: it is escaped in the HTML, stripped of line breaks in
// the subject (header injection), and only ever placed in text positions.
import { buildInvite } from "./ics-feed.ts";
import { CONSENT_TEXTS } from "./consent.ts";

export type EmailKind = "accepted" | "declined";

export interface EmailContext {
  kind: EmailKind;
  /** What the client sent: the inbox row's `kind` and `payload`. */
  inboxId: string;
  inboxKind: "booking" | "intake";
  payload: Record<string, string>;
  /** When the form was sent (the consent's signing time). */
  createdAt: string;
  /** The appointment she fixed when accepting, if any. */
  appointment?: { startsAt: string; durationMin: number } | null;
  /** Her words for a declined client. */
  note?: string | null;
  studio: { name: string; timezone: string; phone?: string; address?: string };
}

export interface ComposedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  ics: { filename: string; content: string } | null;
}

const looksLikeEmail = (s: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** One line, no control characters: safe in an email header. */
export const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();

/** Same words the app shows. Unknown keys are left out of the email on purpose (an email is not a debug dump). */
const BOOKING_LABELS: Record<string, string> = {
  nome: "Nome", telefono: "Telefono", email: "Email", cane: "Cane", razza: "Razza", servizio: "Servizio",
  giorni: "Giorni preferiti", messaggio: "Messaggio",
};
const INTAKE_LABELS: Record<string, string> = {
  owner_name: "Proprietario", owner_phone: "Telefono", owner_email: "Email", dog_name: "Cane", breed: "Razza",
  birth_year: "Anno di nascita", weight_kg: "Peso (kg)", coat: "Pelo", health_notes: "Salute", allergies: "Allergie", behaviour: "Carattere",
};

export function summaryOf(inboxKind: "booking" | "intake", payload: Record<string, string>): [string, string][] {
  const labels = inboxKind === "booking" ? BOOKING_LABELS : INTAKE_LABELS;
  return Object.entries(labels).flatMap(([key, label]) => (payload[key]?.trim() ? [[label, payload[key]!.trim()] as [string, string]] : []));
}

export function recipientOf(payload: Record<string, string>): string | null {
  const email = (payload.email ?? payload.owner_email ?? "").trim();
  return looksLikeEmail(email) ? email : null;
}

const firstNameOf = (payload: Record<string, string>) => oneLine(payload.nome ?? payload.owner_name ?? "").split(" ")[0] ?? "";
const dogOf = (payload: Record<string, string>) => oneLine(payload.cane ?? payload.dog_name ?? "") || "il tuo cane";

export function formatWhen(startsAt: string, timezone: string): { date: string; time: string; short: string } {
  const d = new Date(startsAt);
  const date = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: timezone }).format(d);
  const time = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(d);
  const short = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: timezone }).format(d);
  return { date, time, short };
}

const minutesText = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}` : `${m} min`);

/** `null` when the client left no usable email: the caller says so (and offers WhatsApp). */
export function composeEmail(c: EmailContext): ComposedEmail | null {
  const to = recipientOf(c.payload);
  if (!to) return null;
  const first = firstNameOf(c.payload);
  const dog = dogOf(c.payload);
  const hello = first ? `Ciao ${first},` : "Ciao,";
  const when = c.appointment && !Number.isNaN(Date.parse(c.appointment.startsAt)) ? formatWhen(c.appointment.startsAt, c.studio.timezone) : null;

  const paragraphs: string[] = []; // plain paragraphs, in order
  let subject: string;
  if (c.kind === "declined") {
    subject = `Sulla tua richiesta per ${dog}`;
    paragraphs.push(`purtroppo non riusciamo a confermare la richiesta per ${dog}.`);
    if (c.note?.trim()) paragraphs.push(c.note.trim());
    paragraphs.push(`Grazie per aver pensato a ${c.studio.name}: se vuoi, scrivici e troviamo un'altra soluzione.`);
  } else if (when) {
    subject = `Confermato: ${dog} da ${c.studio.name}, ${when.short} alle ${when.time}`;
    paragraphs.push(`la tua richiesta per ${dog} è confermata.`);
    paragraphs.push(`Ti aspettiamo ${when.date} alle ${when.time} (tempo previsto: circa ${minutesText(c.appointment!.durationMin)}).`);
  } else {
    subject = `Richiesta accettata: ${dog} da ${c.studio.name}`;
    paragraphs.push(`abbiamo accettato la richiesta per ${dog}.`);
    paragraphs.push("Ti scriviamo a breve per fissare giorno e ora.");
  }
  subject = oneLine(subject);

  const summary = c.kind === "accepted" ? summaryOf(c.inboxKind, c.payload) : [];

  // The consent: who signed, when, and the exact words of the version they signed.
  let consent: { version: string; signedName: string; signedAt: string; paragraphs: readonly string[] | null } | null = null;
  if (c.kind === "accepted" && c.inboxKind === "intake" && c.payload.signed_name) {
    const version = oneLine(c.payload.consent_version ?? "");
    consent = {
      version, signedName: oneLine(c.payload.signed_name),
      signedAt: new Intl.DateTimeFormat("it-IT", { dateStyle: "long", timeStyle: "short", timeZone: c.studio.timezone }).format(new Date(c.createdAt)),
      paragraphs: CONSENT_TEXTS[version] ?? null,
    };
  }

  const closing = c.kind === "accepted" ? "Per cambiare o annullare rispondi a questa email." : "";
  const contactLines = [c.studio.phone ? `Telefono: ${c.studio.phone}` : "", c.studio.address ? `Dove siamo: ${c.studio.address}` : ""].filter(Boolean);

  /* plain text */
  const text = [
    hello, "",
    ...paragraphs.flatMap((p) => [p, ""]),
    ...(summary.length ? ["Quello che ci hai scritto:", ...summary.map(([k, v]) => `- ${k}: ${v}`), ""] : []),
    ...(consent ? [
      `Consenso firmato da ${consent.signedName} il ${consent.signedAt} (versione ${consent.version}):`,
      ...(consent.paragraphs ? consent.paragraphs.map((p) => `  ${p}`) : ["  (il testo di questa versione non è più disponibile: chiedicene una copia)"]), "",
    ] : []),
    ...(closing ? [closing, ""] : []),
    ...contactLines, ...(contactLines.length ? [""] : []),
    c.studio.name,
  ].join("\n");

  /* HTML: every visitor-supplied string goes through escapeHtml */
  const h = escapeHtml;
  const html = [
    `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:16px;line-height:1.5;color:#1b2b33;max-width:34rem">`,
    `<p>${h(hello)}</p>`,
    ...paragraphs.map((p) => `<p>${h(p)}</p>`),
    ...(summary.length ? [
      `<p style="margin-bottom:.25rem"><strong>Quello che ci hai scritto</strong></p>`,
      `<table style="border-collapse:collapse">${summary.map(([k, v]) => `<tr><td style="padding:.1rem 1rem .1rem 0;color:#5b6b73;vertical-align:top">${h(k)}</td><td style="white-space:pre-wrap">${h(v)}</td></tr>`).join("")}</table>`,
    ] : []),
    ...(consent ? [
      `<p style="margin-bottom:.25rem"><strong>Consenso</strong> firmato da ${h(consent.signedName)} il ${h(consent.signedAt)} (versione ${h(consent.version)})</p>`,
      consent.paragraphs ? consent.paragraphs.map((p) => `<p style="color:#5b6b73;margin:.25rem 0">${h(p)}</p>`).join("") : `<p style="color:#5b6b73">Il testo di questa versione non è più disponibile: chiedicene una copia.</p>`,
    ] : []),
    ...(closing ? [`<p>${h(closing)}</p>`] : []),
    ...(contactLines.length ? [`<p style="color:#5b6b73">${contactLines.map(h).join("<br>")}</p>`] : []),
    `<p>${h(c.studio.name)}</p>`,
    `</div>`,
  ].join("\n");

  const ics = c.kind === "accepted" && when
    ? {
        filename: "appuntamento.ics",
        content: buildInvite({
          uid: c.inboxId, title: `${c.studio.name} · ${dog}`, starts_at: c.appointment!.startsAt, duration_min: c.appointment!.durationMin,
          ...(c.studio.address ? { location: c.studio.address } : {}),
        // The stamp is the request's time, not the clock: the same confirmation is then the same bytes,
        // which is what lets the mail service recognise a second send of it (send-confirmation).
        }, { productName: `${c.studio.name}//Conferma`, host: "baubaubarber", stamp: new Date(c.createdAt) }),
      }
    : null;

  return { to, subject, text, html, ics };
}

/* -- the request body of an HTTP mail API (Resend), as data so it can be tested ---------------- */

const toBase64 = (s: string) => {
  let binary = "";
  for (const b of new TextEncoder().encode(s)) binary += String.fromCharCode(b);
  return btoa(binary);
};

export function resendPayload(email: ComposedEmail, o: { from: string; replyTo?: string }) {
  return {
    from: o.from,
    to: [email.to],
    ...(o.replyTo ? { reply_to: o.replyTo } : {}),
    subject: email.subject,
    text: email.text,
    html: email.html,
    ...(email.ics ? { attachments: [{ filename: email.ics.filename, content: toBase64(email.ics.content) }] } : {}),
  };
}
