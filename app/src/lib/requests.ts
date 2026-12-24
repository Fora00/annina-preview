/**
 * The clients' requests, with everything she needs to answer them. One module, two pages:
 * Richieste shows them all, Oggi only the ones still waiting ("Da rispondere").
 */
import { setAppBadge } from "@factory/common/pwa-client";
import { contactsOf, correctedContacts } from "../../../backend/supabase/functions/_shared/client-contacts.ts";
import { findConflicts } from "@factory/common/app";
import { durationFor } from "./availability";
import { data } from "./data";
import { emailActive } from "./env";
import { mailMessage, setFlash } from "./mail";
import type { AvailabilitySettings, DogRow, EmailRow, InboxRow } from "./types";
import { button, confirmDialog, el, fmtDuration, fmtFull, fmtLongDay, fmtTime, friendlyError, href, render, say, telUrl, toLocalInput } from "./ui";
import { attempt, conflictText, dogHref, redraw, sameDay, saved, whatsappUrl } from "./views";

// Payload keys → what Annina reads. Anything not listed is shown as is, so a
// new form field is visible immediately even before it gets a label.
const LABELS: Record<string, string> = {
  nome: "Nome", telefono: "Telefono", email: "Email", cane: "Cane", razza: "Razza",
  servizio: "Servizio", giorni: "Giorni preferiti", slot: "Orario scelto sul calendario", messaggio: "Messaggio",
  owner_name: "Proprietario", owner_phone: "Telefono", owner_email: "Email", dog_name: "Cane",
  breed: "Razza", birth_year: "Anno di nascita", weight_kg: "Peso (kg)", coat: "Pelo",
  health_notes: "Salute", allergies: "Allergie", behaviour: "Carattere",
  contatto_originale_telefono: "Telefono scritto dal cliente", contatto_originale_email: "Email scritta dal cliente",
  signed_name: "Firmato da", consent_version: "Testo del consenso",
};
// `consent` is shown as who signed; `razza_id` is a code, the breed's name is already shown under "Razza".
const HIDDEN = new Set(["consent", "razza_id"]);

/** The slot the client picked, for a datetime-local input; empty when there is none or it is not a date. */
const slotInput = (slot: string | undefined) => (slot && !Number.isNaN(new Date(slot).getTime()) ? toLocalInput(slot) : "");

/** A folded part: a target big enough for a thumb. */
const SUMMARY = "cursor:pointer;min-height:2.75rem;display:flex;align-items:center";

function details(payload: Record<string, string>) {
  const dl = el("dl", { style: "display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem;margin:.75rem 0" });
  for (const [key, value] of Object.entries(payload)) {
    if (!value || HIDDEN.has(key)) continue;
    // textContent via el(): a stranger typed this, it is never parsed as HTML.
    // The chosen slot is an ISO instant; show it as a date she can read.
    const shown = key === "slot" && !Number.isNaN(new Date(value).getTime()) ? fmtFull(value) : value;
    dl.append(el("dt", { class: "muted" }, LABELS[key] ?? key), el("dd", { style: "margin:0;white-space:pre-wrap" }, shown));
  }
  return dl;
}

/** Call and WhatsApp. `prefill` is a message already written (used to tell a client their request was declined). */
function contact(row: InboxRow, prefill?: string) {
  const { phone } = contactsOf(row.kind, row.payload);
  if (!phone) return null;
  return el(
    "span",
    { class: "row", style: "justify-content:flex-start" },
    el("a", { href: telUrl(phone), class: "btn secondary" }, "Chiama"),
    el("a", { href: whatsappUrl(phone, prefill), class: "btn secondary", target: "_blank", rel: "noopener noreferrer" }, prefill ? "Avvisa su WhatsApp" : "WhatsApp"),
  );
}

/**
 * "Correggi telefono o email": the client typed it wrong. Offered while the request still leads somewhere;
 * once accepted and left behind, the contacts that count are the ones in the dog's record.
 */
function contactFix(row: InboxRow, reload: () => Promise<void>) {
  const accepted = justAccepted.get(row.id);
  if (row.outcome === "accepted" && !accepted) return null;
  const now = contactsOf(row.kind, row.payload);
  const phone = el("input", { id: `fix-phone-${row.id}`, type: "tel", class: "input", value: now.phone, autocomplete: "off" });
  const email = el("input", { id: `fix-email-${row.id}`, type: "email", class: "input", value: now.email, autocomplete: "off" });
  return el("details", { "data-contact-fix": "", style: "margin-top:.5rem" },
    el("summary", { class: "muted", style: SUMMARY }, "Correggi telefono o email"),
    el("div", { class: "grid-form", style: "margin-top:.5rem" },
      el("div", { class: "field" }, el("label", { for: phone.id }, "Telefono"), phone),
      el("div", { class: "field" }, el("label", { for: email.id }, "Email"), email),
      el("div", { class: "span-all" }, button("Salva contatti", () => attempt(async () => {
        const contacts = { phone: phone.value.trim(), email: email.value.trim() };
        await data.correctInboxContacts(row, contacts);
        // Already accepted: the record was made with the wrong contacts, so correct it there too.
        if (accepted) {
          const patch = {
            ...(contacts.phone !== now.phone ? { phone: contacts.phone || null } : {}),
            ...(contacts.email !== now.email ? { email: contacts.email || null } : {}),
          };
          await data.saveDog(accepted.dogId, {}, patch);
        }
        saved(phone.closest("details")!);
        await reload(); // reloading clears the status line, so say it AFTER
        say(accepted ? "Contatti corretti, anche nella scheda del cane." : "Contatti corretti.");
      }), "secondary"))));
}

/** The message to send a client whose request was declined; her note, if any, goes in as written. */
function declineText(row: InboxRow) {
  const p = row.payload;
  const first = (p.nome ?? p.owner_name ?? "").trim().split(/\s+/)[0] || "";
  const dog = p.cane ?? p.dog_name ?? "il tuo cane";
  const note = (row.outcome_note ?? "").trim();
  return `Ciao${first ? ` ${first}` : ""}, purtroppo non riesco a confermare la richiesta per ${dog}.${note ? ` ${note}` : ""} Grazie per aver pensato a BauBau Barber!`;
}

/** In the place of the email while it is off: visible, not usable. EmailOff.astro says why at the top of the page. */
const emailOffButton = () => el("button", { type: "button", class: "btn secondary", disabled: true }, "Email al cliente (non ancora attiva)");

/** "Manda un'email al cliente": ticked by default when there is an address; otherwise it says what to do instead. */
function emailOption(row: InboxRow, what: string, role: "accept" | "decline") {
  if (!emailActive) {
    return { node: emailOffButton(), wanted: () => false };
  }
  const address = contactsOf(row.kind, row.payload).email.trim();
  const box = el("input", { type: "checkbox", id: `mail-${role}-${row.id}`, checked: address !== "" });
  const node = address
    ? el("label", { for: box.id, style: "display:flex;align-items:center;gap:.6rem;min-height:2.75rem;cursor:pointer" }, box, el("span", {}, `${what} a ${address}`))
    : el("p", { class: "muted", style: "margin:0" }, "Il cliente non ha lasciato un'email: avvisalo su WhatsApp.");
  return { node, wanted: () => address !== "" && box.checked };
}

/** "Rifiuta…": a button that opens a small box with an optional note for the client. */
function declineControl(row: InboxRow, reload: () => Promise<void>) {
  const note = el("textarea", {
    id: `no-${row.id}`, class: "input", rows: 3, maxlength: 500,
    placeholder: "Es. In quei giorni siamo chiusi: scrivimi per scegliere un'altra data.",
  });
  const mail = emailOption(row, "Avvisa il cliente con un'email", "decline");
  const box = el("div", { class: "card", hidden: true, style: "margin-top:1rem" },
    el("div", { class: "field" }, el("label", { for: note.id }, "Messaggio per il cliente (facoltativo)"), note),
    el("div", { style: "margin-top:.5rem" }, mail.node),
    el("p", { class: "muted", style: "margin:.5rem 0" }, "L'orario richiesto torna subito libero. Il messaggio resta nella richiesta e potrai mandarlo su WhatsApp."),
    el("div", { class: "row", style: "justify-content:flex-start" },
      button("Rifiuta la richiesta", () => attempt(async () => {
        await data.declineRequest(row.id, note.value.trim() || null);
        justAnswered.add(row.id);
        // The decision is made and stays made whatever happens to the email.
        const sent = mail.wanted() ? mailMessage(await data.sendConfirmation(row.id, "declined", null, note.value.trim() || null)) : null;
        await reload(); // reloading clears the status line, so say it AFTER
        say(["Richiesta rifiutata: l'orario è di nuovo libero.", sent?.text].filter(Boolean).join(" "), sent?.error ?? false);
      })),
      button("Annulla", () => { box.hidden = true; }, "secondary")));
  const toggle = button("Rifiuta…", () => { box.hidden = !box.hidden; if (!box.hidden) note.focus(); }, "secondary");
  return { toggle, box };
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * The dog this request is probably about: same dog name and same owner name, and only one such dog.
 * A guess she can see and change ("Cambia"); when unsure, a new record, which is the safe mistake.
 */
function guessDog(p: Record<string, string>, dogs: DogRow[]): DogRow | null {
  const dog = norm(p.cane), owner = norm(p.nome);
  if (!dog || !owner) return null;
  const hits = dogs.filter((d) => norm(d.name) === dog && norm(d.owner_name) === owner);
  return hits.length === 1 ? hits[0]! : null;
}

/** Where the public first-visit form lives: the site is one level above the app (/ and /app/, DECISIONS 2026-11-04). */
const intakeUrl = () => new URL("../scheda/", `${location.origin}${import.meta.env.BASE_URL.replace(/\/?$/, "/")}`).href;

/** The WhatsApp message that confirms a booking; asks for the dog's form when there is no signed consent yet. */
function acceptText(p: Record<string, string>, startsAt: string | null, needsForm: boolean) {
  const first = (p.nome ?? "").trim().split(/\s+/)[0] || "";
  const dog = (p.cane ?? "").trim() || "il tuo cane";
  const when = startsAt ? ` ${fmtLongDay(startsAt)} alle ${fmtTime(startsAt)}` : "";
  const form = needsForm ? ` Se è la prima volta, prima di venire compila la scheda di ${dog} qui: ${intakeUrl()}` : "";
  return `Ciao${first ? ` ${first}` : ""}, confermato! Ti aspetto con ${dog}${when}.${form} A presto, BauBau Barber`;
}

/** Filled by "Accetta", so the reloaded list can offer the message for exactly what she confirmed. By request id. */
const justAccepted = new Map<string, { text: string; dogId: string }>();
/** Answered since this page was opened: on Oggi they stay in view, because the client still has to be told. */
const justAnswered = new Set<string>();

/**
 * An open booking: what the client asked for, in one sentence, and two big buttons.
 * Dog, day and length are already chosen (from the calendar pick and the breed); "Cambia" opens them.
 */
function bookingActions(row: InboxRow, dogs: DogRow[], settings: AvailabilitySettings, reload: () => Promise<void>, folded: boolean) {
  const guess = guessDog(row.payload, dogs);
  const dogSel = el("select", { id: `dog-${row.id}`, class: "input" },
    el("option", { value: "" }, "Nuovo cane (crea la scheda)"),
    ...dogs.map((d) => el("option", { value: d.id, selected: d.id === guess?.id }, d.owner_name ? `${d.name} (${d.owner_name})` : d.name)));
  // If the client picked a slot on the calendar, it is already filled in: one tap to confirm.
  const when = el("input", { id: `when-${row.id}`, type: "datetime-local", class: "input", value: slotInput(row.payload.slot) });
  // The time Annina set for the breed the client picked from her list; the base time otherwise.
  const planned = durationFor(settings, row.payload.razza_id);
  const lengths = [...new Set([15, 20, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, planned])].sort((a, b) => a - b);
  const dur = el("select", { id: `dur-${row.id}`, class: "input" },
    ...lengths.map((m) => el("option", { value: String(m), selected: m === planned }, m === planned && row.payload.razza_id ? `${fmtDuration(m)} (il tempo per questa razza)` : fmtDuration(m))));
  const decline = declineControl(row, reload);
  const mail = emailOption(row, "Manda anche un'email di conferma", "accept");

  // The sentence she reads instead of a form; it follows the fields if she changes them.
  const summary = el("p", { class: "font-semibold", style: "margin:.75rem 0 0" });
  const describe = () => {
    const chosen = dogs.find((d) => d.id === dogSel.value);
    const dayTime = when.value ? `${fmtLongDay(new Date(when.value).toISOString())} alle ${fmtTime(new Date(when.value).toISOString())}` : "giorno da decidere";
    summary.textContent = `${dayTime} · ${fmtDuration(Number(dur.value))} · ${chosen ? `scheda di ${chosen.name}` : "nuova scheda"}`;
  };
  describe();
  for (const input of [dogSel, when, dur]) input.addEventListener("change", describe);

  // No time picked by the client: the details start open, because there is something to fill in.
  // Not on Oggi, where they would push today's appointments down: there "Accetta" opens them first.
  const more = el("details", { "data-fold": `more-${row.id}`, open: !when.value && !folded, style: "margin-top:.5rem" },
    el("summary", { class: "muted", style: SUMMARY }, "Cambia cane, giorno o durata"),
    el("div", { class: "grid-form", style: "margin-top:.5rem" },
      el("div", { class: "field" }, el("label", { for: dogSel.id }, "Cane"), dogSel),
      el("div", { class: "field" }, el("label", { for: when.id }, "Giorno e ora (facoltativo)"), when),
      el("div", { class: "field" }, el("label", { for: dur.id }, "Durata"), dur),
      el("div", { class: "span-all" }, mail.node),
      el("div", { class: "span-all" },
        button("Ho già risposto in un altro modo", () => attempt(async () => { await data.markInboxHandled(row.id); await reload(); }), "secondary small"))));

  return el("div", {},
    summary,
    el("div", { class: "row", style: "justify-content:flex-start;margin-top:.75rem" },
      button("Accetta", () => attempt(async () => {
        if (!when.value && !more.open) {
          more.open = true;
          when.focus();
          return; // a second tap accepts without a day, as on Richieste
        }
        const startsAt = when.value ? new Date(when.value).toISOString() : null;
        const chosen = dogs.find((d) => d.id === dogSel.value);
        if (startsAt) {
          const clashes = findConflicts(await sameDay(startsAt), startsAt, Number(dur.value), { bufferMin: settings.bufferMin });
          if (clashes.length && !(await confirmDialog(`Questo orario si sovrappone a ${conflictText(clashes)}.`, { confirmLabel: "Accetta comunque", cancelLabel: "Torna indietro" }))) return;
        }
        let dogId: string;
        try {
          dogId = await data.importBooking(row.id, dogSel.value || null, startsAt, Number(dur.value));
        } catch (e) {
          // Refused (answered from another phone?) or the answer got lost: show how things really stand.
          await reload().catch(() => {});
          say(friendlyError(e), true);
          return;
        }
        // From here it IS accepted: whatever fails below is only reported.
        justAccepted.set(row.id, { dogId, text: acceptText(row.payload, startsAt, !chosen?.has_consent) });
        justAnswered.add(row.id);
        // A returning dog keeps its record: only what she corrected on this request goes into it.
        const corrected = correctedContacts(row.kind, row.payload);
        let lost = "";
        if (dogSel.value && Object.keys(corrected).length > 0) {
          await data.saveDog(dogId, {}, corrected).catch((e) => { lost = `I contatti corretti non sono arrivati nella scheda del cane: ${friendlyError(e)}`; });
        }
        const sent = mail.wanted()
          ? mailMessage(await data.sendConfirmation(row.id, "accepted", startsAt ? { startsAt, durationMin: Number(dur.value) } : null, null))
          : null;
        await reload(); // reloading clears the status line, so say it AFTER
        say(["Accettata. Ora avvisa il cliente su WhatsApp: il messaggio è già scritto.", sent?.text, lost].filter(Boolean).join(" "), lost !== "" || (sent?.error ?? false));
        document.getElementById(`req-${row.id}`)?.scrollIntoView({ block: "center" });
      }), "big"),
      decline.toggle),
    decline.box,
    more);
}

/** Right after "Accetta": the message ready to send and the way to the dog's record. */
function acceptedNext(row: InboxRow) {
  const accepted = justAccepted.get(row.id);
  if (!accepted) return null;
  const { phone } = contactsOf(row.kind, row.payload);
  return el("div", { class: "card", style: "margin-top:.75rem" },
    el("p", { style: "margin:0 0 .5rem" }, el("strong", {}, "Accettata. "), phone ? "Manca solo l'avviso al cliente:" : "Il cliente non ha lasciato un telefono."),
    el("p", { class: "muted", style: "margin:0 0 .75rem;white-space:pre-wrap" }, accepted.text),
    el("div", { class: "row", style: "justify-content:flex-start" },
      phone ? el("a", { href: whatsappUrl(phone, accepted.text), class: "btn", target: "_blank", rel: "noopener noreferrer" }, "Avvisa su WhatsApp") : null,
      emailActive ? null : emailOffButton(),
      el("a", { href: dogHref(accepted.dogId), class: "btn secondary" }, "Apri la scheda")));
}

/** The outbox, loaded with the list, so each answered request can say what happened to its email. */
let outbox: EmailRow[] = [];
function mailLine(row: InboxRow) {
  if (!row.handled) return null;
  const mine = outbox.filter((e) => e.inbox_id === row.id);
  if (mine.length === 0) return null;
  const last = mine[0]!; // newest first
  const text = last.status === "sent" ? `Email inviata a ${last.to_email}.`
    : last.status === "preview" ? `Email preparata per ${last.to_email} (demo: non è partita davvero).`
    : `Email NON inviata a ${last.to_email}: ${last.error ?? "errore"}. Puoi riprovare da Impostazioni → Email ai clienti.`;
  return el("p", { class: last.status === "failed" ? "font-semibold" : "muted", style: "margin:.5rem 0" }, text);
}

function card(row: InboxRow, dogs: DogRow[], settings: AvailabilitySettings, reload: () => Promise<void>, folded: boolean) {
  const title = row.kind === "booking" ? `Prenotazione · ${row.payload.cane}` : `Scheda cane · ${row.payload.dog_name}`;
  const intakeDecline = row.kind === "intake" && !row.handled ? declineControl(row, reload) : null;
  const intakeMail = row.kind === "intake" && !row.handled ? emailOption(row, "Manda la conferma, con la copia del consenso, a", "accept") : null;
  const actions =
    row.handled
      ? null
      : row.kind === "booking"
        ? bookingActions(row, dogs, settings, reload, folded)
        : el("div", {},
            el("div", { style: "margin-top:1rem" }, intakeMail!.node),
            el("div", { class: "row", style: "justify-content:flex-start;margin-top:.5rem" },
              button("Crea scheda con consenso", () => attempt(async () => {
                const dogId = await data.importIntake(row.id);
                if (intakeMail!.wanted()) {
                  const sent = mailMessage(await data.sendConfirmation(row.id, "accepted", null, null));
                  setFlash(sent.text, sent.error);
                }
                location.assign(dogHref(dogId));
              })),
              intakeDecline!.toggle,
              button("Ho già risposto in un altro modo", () => attempt(async () => { await data.markInboxHandled(row.id); await reload(); }), "secondary small")),
            intakeDecline!.box);
  const declined = row.outcome === "declined";
  const state = !row.handled ? "" : declined ? " · rifiutata" : row.outcome === "accepted" ? " · accettata" : " · gestita";
  return el("li", { id: `req-${row.id}`, class: row.handled ? "card" : "card warn" },
    el("div", { class: "row" },
      el("strong", {}, title),
      el("span", { class: "muted" }, fmtFull(row.created_at), state)),
    // On Oggi a booking is its one-sentence summary; the message is the only thing she must not miss.
    folded && row.kind === "booking"
      ? el("div", {},
          row.payload.messaggio ? el("p", { style: "margin:.75rem 0 0;white-space:pre-wrap" }, el("span", { class: "muted" }, "Messaggio: "), row.payload.messaggio) : null,
          !row.payload.slot && row.payload.giorni ? el("p", { style: "margin:.75rem 0 0" }, el("span", { class: "muted" }, "Giorni preferiti: "), row.payload.giorni) : null,
          el("details", {},
            el("summary", { class: "muted", style: SUMMARY }, "Tutto quello che ha scritto"),
            details(row.payload)))
      : details(row.payload),
    mailLine(row),
    declined ? el("p", { style: "margin:.5rem 0" }, el("strong", {}, "Rifiutata"), row.outcome_note ? el("span", {}, ` — ${row.outcome_note}`) : null) : null,
    // A declined client is told on WhatsApp with the message already written (email comes later).
    contact(row, declined ? declineText(row) : undefined), contactFix(row, reload), acceptedNext(row), actions);
}

async function fetchAll() {
  const [rows, dogs, settings, emails] = await Promise.all([data.listInbox(), data.listDogs(""), data.getAvailabilitySettings(),
    // An older database without the `emails` table must not break the page.
    data.listEmails().catch(() => [] as EmailRow[])]);
  outbox = emails;
  return { rows, dogs, settings };
}

/** The number on the "Richieste" link and on the home-screen icon, kept right after she answers. */
function showCount(open: number) {
  const badge = document.querySelector<HTMLElement>('[data-badge-for="richieste"]');
  if (badge) { badge.textContent = open > 99 ? "99+" : String(open); badge.hidden = open === 0; }
  void setAppBadge(open);
}

/** Richieste: every request, answered ones included. */
export async function showInbox(box: HTMLElement): Promise<void> {
  const reload = () => showInbox(box);
  const { rows, dogs, settings } = await fetchAll();
  showCount(rows.filter((r) => !r.handled).length);
  if (rows.length === 0) {
    render(box, el("p", { class: "muted" }, "Nessuna richiesta, per ora."));
    return;
  }
  say("");
  redraw(box, el("ul", { class: "list" }, ...rows.map((r) => card(r, dogs, settings, reload, false))));
}

/** More than this on Oggi would push today's appointments off the screen; the rest is one tap away. */
const MAX_WAITING = 3;

/** Oggi: the requests waiting for an answer, oldest first. `onAnswer` redraws the agenda below. */
export async function showWaiting(box: HTMLElement, onAnswer: () => Promise<void>): Promise<void> {
  // The status line is cleared only here: on first load it may hold the agenda's own error.
  const reload = async () => { say(""); await Promise.all([showWaiting(box, onAnswer), onAnswer()]); };
  const { rows, dogs, settings } = await fetchAll();
  const open = rows.filter((r) => !r.handled).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const answered = rows.filter((r) => r.handled && justAnswered.has(r.id));
  showCount(open.length);
  if (open.length + answered.length === 0) {
    render(box, el("p", { class: "muted" }, "Nessuna richiesta in attesa."));
    return;
  }
  const shown = [...answered, ...open.slice(0, MAX_WAITING)];
  redraw(box, el("section", { "aria-labelledby": "waiting-title" },
    el("h2", { id: "waiting-title", style: "margin-bottom:.75rem" }, open.length > 0 ? `Da rispondere (${open.length})` : "Appena risposte"),
    el("ul", { class: "list" }, ...shown.map((r) => card(r, dogs, settings, reload, true))),
    open.length > MAX_WAITING
      ? el("p", { style: "margin-top:.75rem" }, el("a", { href: href("/richieste/"), class: "btn secondary" }, `Vedi tutte le ${open.length} richieste`))
      : null));
}
