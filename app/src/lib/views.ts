import { attempt, button, confirmDialog, el, field, fmtDuration, fmtFull, fmtTime, friendlyError, localDay, num, render, say, telUrl, text, toLocalInput, whatsappUrl } from "./ui";
import { findConflicts } from "@factory/common/app";
import { needsOldNotice } from "./consent";
import { data } from "./data";
import { href } from "./ui";
import type { AppointmentRow, DogDetail } from "./types";

export { attempt, field, whatsappUrl };

export const dogHref = (id: string) => href(`/cani/scheda/?id=${encodeURIComponent(id)}`);

type Typed = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const isBox = (f: Typed): f is HTMLInputElement => f instanceof HTMLInputElement && f.type === "checkbox";
const changed = (f: Typed) =>
  f instanceof HTMLSelectElement ? f.selectedIndex !== Math.max(0, [...f.options].findIndex((o) => o.defaultSelected))
    : isBox(f) ? f.checked !== f.defaultChecked
    : f.value !== f.defaultValue;

/**
 * `render` for a part of the page that holds forms: what she typed and has not saved yet, and the
 * folds she opened, survive the redraw that follows saving something else. Call `saved()` on what
 * was just saved, so it shows what the database says.
 */
export function redraw(box: HTMLElement, ...children: (Node | string | null)[]) {
  const kept = [...box.querySelectorAll<Typed>("input[id], textarea[id], select[id]")].filter(changed)
    .map((f) => ({ id: f.id, value: f.value, checked: isBox(f) && f.checked }));
  const open = [...box.querySelectorAll<HTMLElement>("details[data-fold][open]")].map((d) => d.dataset.fold);
  render(box, ...children);
  for (const d of box.querySelectorAll<HTMLDetailsElement>("details[data-fold]")) if (open.includes(d.dataset.fold)) d.open = true;
  for (const k of kept) {
    const f = box.querySelector<Typed>(`#${CSS.escape(k.id)}`);
    if (!f || (f instanceof HTMLSelectElement && ![...f.options].some((o) => o.value === k.value))) continue;
    if (isBox(f)) f.checked = k.checked;
    else f.value = k.value;
    // whatever follows the field (summary line, save button) follows it again
    f.dispatchEvent(new Event("input", { bubbles: true }));
    f.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

/** What is in these fields is now what is stored: `redraw` has nothing to keep. */
export function saved(box: Element) {
  for (const f of box.querySelectorAll<Typed>("input, textarea, select")) {
    if (f instanceof HTMLSelectElement) for (const o of f.options) o.defaultSelected = o.selected;
    else if (isBox(f)) f.defaultChecked = f.checked;
    else f.defaultValue = f.value;
  }
}

const labels = { confirmed: "Confermato", done: "Fatto", cancelled: "Annullato" } as const;

/** 15-minute choices from 15 min to 4 h, plus whatever the appointment has now. */
function durationSelect(current: number) {
  const values = new Set<number>(Array.from({ length: 16 }, (_, i) => (i + 1) * 15));
  values.add(current);
  const select = el("select", { id: "r-dur", name: "dur", class: "input" });
  for (const v of [...values].sort((a, b) => a - b)) {
    const o = el("option", { value: String(v) }, fmtDuration(v));
    if (v === current) o.defaultSelected = o.selected = true;
    select.append(o);
  }
  return select;
}

/** What to say before saving a time that runs into another appointment. */
export function conflictText(conflicts: AppointmentRow[]): string {
  return conflicts.map((c) => `${c.dog_name ?? c.title} alle ${fmtTime(c.starts_at)}`).join(", ");
}

/** Appointments around a given time (same local day), for the overlap warning. */
export async function sameDay(startsAtIso: string): Promise<AppointmentRow[]> {
  const d = new Date(startsAtIso);
  d.setHours(0, 0, 0, 0);
  return data.listAppointments(d.toISOString(), new Date(d.getTime() + 86_400_000).toISOString());
}

export interface ItemOptions {
  /** Called after any change so the page redraws. */
  reload: () => Promise<void>;
  /** Minutes of pause she wants between dogs (from her settings). */
  bufferMin: number;
  /** Show the day too ("mar 10 nov, 09:00"), for lists that are not grouped by day. */
  withDay?: boolean;
  /** "Da sapere" for this appointment's dog (today's list only). */
  know?: Node | null;
}

/**
 * "Da sapere": what she needs before the dog is on the table, without opening the record.
 * Allergies, health, character and the note from the last visit; null when there is nothing.
 */
export function knowBox(d: DogDetail, { consent = true } = {}): HTMLElement | null {
  const missing = consent && d.consents.length === 0;
  const old = !missing && d.consents.length > 0 && needsOldNotice(d.dog.birth_year, d.consents);
  const last = [...d.visits].sort((a, b) => b.visited_on.localeCompare(a.visited_on)).find((v) => v.notes || v.products_used);
  const lines: [string, string | null | undefined][] = [
    ["Allergie", d.dog.allergies],
    ["Salute", d.dog.health_notes],
    ["Carattere", d.dog.behaviour],
    [last ? `Ultima volta (${new Date(`${last.visited_on}T12:00:00`).toLocaleDateString("it-IT", { day: "numeric", month: "short" })})` : "", last ? [last.notes, last.products_used].filter(Boolean).join(" · ") : null],
  ];
  const shown = lines.filter(([, v]) => v && v.trim());
  if (shown.length === 0 && !missing && !old) return null;
  return el("div", { class: "know" },
    el("p", { class: "font-semibold" }, "Da sapere"),
    ...shown.map(([k, v]) => el("p", {}, el("span", { class: "muted" }, `${k}: `), v!.trim())),
    missing ? el("p", {}, el("strong", {}, "Manca il consenso firmato.")) : null,
    old ? el("p", {}, el("strong", {}, "È anziano: manca l'informativa firmata.")) : null);
}

/**
 * One appointment. The time is the headline; below it: call, WhatsApp, done,
 * move, cancel. Moving and cancelling never happen silently: moving warns about
 * overlaps (she can still go ahead — she knows her day), cancelling asks first.
 */
export function appointmentItem(a: AppointmentRow, opts: ItemOptions) {
  const who = a.dog_name ?? a.title;
  const title = a.dog_id ? el("a", { href: dogHref(a.dog_id), class: "font-semibold" }, who) : el("strong", {}, who);
  const open = a.status === "confirmed";

  const card = el("li", { class: `card appt${a.status === "done" ? " done" : ""}` });
  const when = el("div", { class: "when" }, opts.withDay ? fmtFull(a.starts_at) : fmtTime(a.starts_at), el("small", {}, fmtDuration(a.duration_min)));
  const info = el("div", {}, el("div", {}, title), a.owner_name ? el("div", { class: "muted" }, a.owner_name) : null, a.notes ? el("p", { class: "muted", style: "margin-top:.25rem" }, a.notes) : null, opts.know ?? null);
  card.append(when, info);

  const controls = el("div", { class: "controls" });
  if (!open) {
    controls.append(el("span", { class: "badge" }, labels[a.status]));
  } else {
    if (a.owner_phone) {
      controls.append(
        el("a", { class: "btn secondary small", href: telUrl(a.owner_phone) }, "Chiama"),
        el("a", { class: "btn secondary small", href: whatsappUrl(a.owner_phone), target: "_blank", rel: "noopener" }, "WhatsApp"),
      );
    }
    controls.append(
      button("Fatto", () => { done.hidden = !done.hidden; if (!done.hidden) done.querySelector<HTMLElement>("textarea")?.focus(); }, "small"),
      button("Sposta", () => { editor.hidden = !editor.hidden; if (!editor.hidden) editor.querySelector<HTMLElement>("input")?.focus(); }, "secondary small"),
      button("Annulla", () => void attempt(async () => {
        const yes = await confirmDialog(`Annullare l'appuntamento di ${who} alle ${fmtTime(a.starts_at)}?`, {
          confirmLabel: "Sì, annulla", cancelLabel: "No, tienilo", detail: "Il cliente non riceve nessun avviso: scrivigli tu.",
        });
        if (!yes) return;
        await data.setAppointmentStatus(a.id, "cancelled");
        await opts.reload();
        say(`Appuntamento di ${who} annullato. Ricordati di avvisare il cliente.`);
      }), "secondary small"),
    );
  }
  card.append(controls);

  /*
   * "Fatto" asks for one line to remember next time ("shampoo dermatologico, agitato col phon").
   * The line becomes a visit in the dog's history, so it shows up as "Ultima volta" on the next appointment.
   * Empty is fine: the appointment is closed and no visit is written.
   */
  const noteId = `done-note-${a.id}`;
  const done = el("form", { class: "span-all", hidden: true, style: "grid-column:1/-1;margin-top:.5rem" });
  if (open) {
    done.append(
      el("div", { class: "field" },
        el("label", { for: noteId }, "Cosa ricordare la prossima volta? (facoltativo)"),
        el("textarea", { id: noteId, name: "note", class: "input", rows: 2, maxlength: 1000, placeholder: "Es. shampoo dermatologico, agitato col phon" })),
      el("div", { class: "row actions", style: "justify-content:flex-start;margin-top:.5rem" },
        el("button", { class: "btn big", type: "submit" }, "Segna come fatto"),
        button("Chiudi", () => { done.hidden = true; }, "secondary")));
    done.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const note = text(new FormData(done), "note");
      void attempt(async () => {
        await data.setAppointmentStatus(a.id, "done");
        if (note && a.dog_id) {
          try {
            await data.addVisit(a.dog_id, { visited_on: localDay(new Date(a.starts_at)), service: null, products_used: null, notes: note, price_eur: null });
          } catch (e) {
            // The appointment IS done; only the note is missing. Say so, and keep what she wrote on screen.
            say(`Segnato come fatto, ma la nota non è stata salvata: ${friendlyError(e)} Aggiungila dalla scheda.`, true);
            return;
          }
        }
        await opts.reload();
        say(note ? `${who}: fatto, nota salvata nella scheda.` : `${who}: fatto.`);
      });
    });
    card.append(done);
  }

  /* the move form, hidden until asked for */
  const editor = el("form", { class: "grid-form span-all", hidden: true, style: "grid-column:1/-1;margin-top:.5rem" });
  if (open) {
    const dur = durationSelect(a.duration_min);
    editor.append(
      field("r-when", "Nuovo giorno e ora", toLocalInput(a.starts_at), { type: "datetime-local", required: true }),
      el("div", { class: "field" }, el("label", { for: "r-dur" }, "Durata"), dur),
      field("r-notes", "Note", a.notes, { span: true }),
      el("div", { class: "row actions span-all" },
        el("button", { class: "btn", type: "submit" }, "Salva"),
        button("Chiudi", () => { editor.hidden = true; }, "secondary")),
    );
    // each form on the page needs its own ids for label/for
    editor.querySelectorAll("[id]").forEach((n) => { const id = `${n.id}-${a.id}`; editor.querySelectorAll(`[for="${n.id}"]`).forEach((l) => l.setAttribute("for", id)); n.id = id; });
    editor.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const fd = new FormData(editor);
      void attempt(async () => {
        const whenRaw = text(fd, "r-when");
        const minutes = num(fd, "dur");
        if (!whenRaw || !minutes) throw new Error("Scegli il giorno e l'ora.");
        const startsAt = new Date(whenRaw).toISOString();
        const clashes = findConflicts(await sameDay(startsAt), startsAt, minutes, { ignoreId: a.id, bufferMin: opts.bufferMin });
        if (clashes.length > 0) {
          const yes = await confirmDialog(`Questo orario si sovrappone a ${conflictText(clashes)}.`, { confirmLabel: "Salva comunque", cancelLabel: "Torna indietro" });
          if (!yes) return;
        }
        await data.rescheduleAppointment(a.id, startsAt, minutes, text(fd, "r-notes"));
        saved(editor);
        await opts.reload();
        say(`Appuntamento di ${who} spostato a ${fmtFull(startsAt)}. Ricordati di avvisare il cliente.`);
      });
    });
    card.append(editor);
  }
  return card;
}
