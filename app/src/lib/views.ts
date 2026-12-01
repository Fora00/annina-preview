import { attempt, button, confirmDialog, el, field, fmtDuration, fmtFull, fmtTime, num, say, telUrl, text, toLocalInput, whatsappUrl } from "./ui";
import { findConflicts } from "@factory/common/app";
import { data } from "./data";
import { href } from "./ui";
import type { AppointmentRow } from "./types";

export { attempt, field, whatsappUrl };

export const dogHref = (id: string) => href(`/cani/scheda/?id=${encodeURIComponent(id)}`);

const labels = { confirmed: "Confermato", done: "Fatto", cancelled: "Annullato" } as const;

/** 15-minute choices from 15 min to 4 h, plus whatever the appointment has now. */
function durationSelect(current: number) {
  const values = new Set<number>(Array.from({ length: 16 }, (_, i) => (i + 1) * 15));
  values.add(current);
  const select = el("select", { id: "r-dur", name: "dur", class: "input" });
  for (const v of [...values].sort((a, b) => a - b)) {
    const o = el("option", { value: String(v) }, fmtDuration(v));
    if (v === current) o.selected = true;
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
  const info = el("div", {}, el("div", {}, title), a.owner_name ? el("div", { class: "muted" }, a.owner_name) : null, a.notes ? el("p", { class: "muted", style: "margin-top:.25rem" }, a.notes) : null);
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
      button("Fatto", () => void attempt(async () => { await data.setAppointmentStatus(a.id, "done"); await opts.reload(); }), "small"),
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
        await opts.reload();
        say(`Appuntamento di ${who} spostato a ${fmtFull(startsAt)}. Ricordati di avvisare il cliente.`);
      });
    });
    card.append(editor);
  }
  return card;
}
