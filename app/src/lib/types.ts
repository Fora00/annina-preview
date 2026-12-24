export interface Owner { id: string; name: string; phone: string | null; email: string | null }
export interface Dog {
  id: string; owner_id: string | null; name: string; breed: string | null;
  birth_year: number | null; weight_kg: number | null; coat: string | null;
  health_notes: string | null; allergies: string | null; behaviour: string | null;
  products: string | null; notes: string | null; frequency: string | null;
}
export interface Consent { id: string; signed_name: string; text_version: string; source: string; signed_at: string }
export interface Visit {
  id: string; visited_on: string; service: string | null; products_used: string | null;
  notes: string | null; price_eur: number | null;
}
export interface Appointment {
  id: string; dog_id: string | null; title: string; starts_at: string;
  duration_min: number; status: "confirmed" | "done" | "cancelled"; notes: string | null;
}
export interface InboxRow {
  id: string; kind: "booking" | "intake"; payload: Record<string, string>;
  handled: boolean; created_at: string;
  /** How it ended; null while open, or when it was marked handled some other way. */
  outcome?: "accepted" | "declined" | null;
  /** What she wanted the client told when declining. */
  outcome_note?: string | null;
}

/** An appointment with the names a list needs, so pages do no joins. */
export interface AppointmentRow extends Appointment {
  dog_name: string | null;
  owner_name: string | null;
  owner_phone: string | null;
}

/** One line of the dog list. */
export interface DogRow {
  id: string; name: string; breed: string | null; owner_name: string | null;
  has_consent: boolean; last_visit: string | null;
}

/** Everything on one dog's page. */
export interface DogDetail {
  dog: Dog; owner: Owner | null;
  consents: Consent[]; visits: Visit[]; appointments: Appointment[];
}

/**
 * The opening-hours shape is defined once, next to the code that uses it on the
 * server. `import type` is erased, so nothing from the backend folder is bundled.
 */
export type { Settings as AvailabilitySettings, Window as TimeWindow } from "../../../backend/supabase/functions/_shared/availability.ts";

export type { Contatti, ListinoInput } from "../../../backend/supabase/functions/_shared/studio-info.ts";
import type { ListinoInput } from "../../../backend/supabase/functions/_shared/studio-info.ts";
/** One line of the price list on the public site. */
export interface ListinoRow extends ListinoInput { id: string }

export interface ClosureRow { id: string; starts_on: string; ends_on: string; note: string | null }

export type DogPatch = Partial<Omit<Dog, "id" | "owner_id">>;
export type OwnerPatch = Partial<Omit<Owner, "id">>;
export interface VisitInput {
  visited_on: string; service: string | null; products_used: string | null;
  notes: string | null; price_eur: number | null;
}

/** What happened when the app asked for a confirmation email. Expected outcomes are values, not exceptions. */
export type MailStatus = "sent" | "preview" | "already_sent" | "no_email" | "not_configured" | "failed";
export interface MailResult { status: MailStatus; to?: string; error?: string }
export interface MailAppointment { startsAt: string; durationMin: number }

/** One row of the outbox. `preview` exists only in demo mode: composed, never delivered. */
export interface EmailRow {
  id: string; inbox_id: string; kind: "accepted" | "declined"; to_email: string; subject: string; body_text: string;
  has_calendar: boolean; status: "sent" | "failed" | "preview"; error: string | null;
  context: { appointment: MailAppointment | null; note: string | null } | null; created_at: string;
}
