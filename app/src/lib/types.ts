export type Species = "cane" | "gatto";
export interface Owner { id: string; name: string; phone: string | null; email: string | null }
export interface Dog {
  id: string; owner_id: string | null; species: Species; name: string; breed: string | null;
  birth_year: number | null; weight_kg: number | null; coat: string | null;
  health_notes: string | null; allergies: string | null; behaviour: string | null;
  products: string | null; notes: string | null; frequency: string | null;
}
export interface Consent { id: string; dog_id: string; signed_name: string; text_version: string; source: "paper" | "form"; signed_at: string;
  /** Drawn with a finger (lib/signature.ts). Absent on paper consents. */
  signature?: string | null }
export interface Visit {
  id: string; visited_on: string; service: string | null; products_used: string | null;
  notes: string | null; price_eur: number | null;
}
export interface Appointment {
  id: string; dog_id: string | null; title: string; starts_at: string;
  duration_min: number; status: "confirmed" | "done" | "cancelled"; notes: string | null;
}
export interface Settings {
  /** Her time for each breed; any other takes `defaultDurationMin`. */
  breeds: { name: string; minutes: number }[];
  defaultDurationMin: number;
  /** Minutes of pause between two animals, for the overlap warning. */
  bufferMin: number;
  /** Four digits that take the iPad back from a client. */
  pin: string | null;
}

/** Everything the app stores, and exactly what a backup file contains. */
export interface State {
  format: string; version: number;
  owners: Owner[]; dogs: Dog[]; consents: Consent[]; visits: (Visit & { dog_id: string })[]; appointments: Appointment[];
  settings: Settings;
  /** Counts every change, to know whether the last backup is behind. */
  changes: number;
  backup: { at: string; changes: number } | null;
}

/** An appointment with the names a list needs, so pages do no joins. */
export interface AppointmentRow extends Appointment { dog_name: string | null; owner_name: string | null; owner_phone: string | null }
/** One line of the list of animals. */
export interface DogRow {
  id: string; name: string; species: Species; breed: string | null; owner_name: string | null;
  has_consent: boolean; last_visit: string | null;
}
/** Everything on one animal's page. */
export interface DogDetail { dog: Dog; owner: Owner | null; consents: Consent[]; visits: Visit[]; appointments: Appointment[] }

export type DogPatch = Partial<Omit<Dog, "id" | "owner_id">>;
export type OwnerPatch = Partial<Omit<Owner, "id">>;
export type VisitInput = Omit<Visit, "id">;
/** What a client writes on the iPad. */
export interface ClientForm {
  owner_name: string; owner_phone: string; owner_email: string | null;
  dog: DogPatch; consent: boolean; signed_name: string; signature: string | null; consent_version: string;
}
