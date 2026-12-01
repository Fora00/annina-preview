// What each public form may contain. Shared by the edge functions and the local
// mock server (see validate.ts). A field not listed here is dropped.
import type { FieldSpec } from "./validate.ts";

export const requestFields: FieldSpec = {
  nome: { required: true, max: 120 },
  telefono: { required: true, max: 40 },
  email: { required: true, max: 160 },
  cane: { required: true, max: 120 },
  razza: { max: 120 },
  servizio: { max: 120 },
  giorni: { max: 600 },
  messaggio: { max: 1500 },
  /** The start time picked on the calendar, as a UTC instant. Empty when the visitor used the text box. */
  slot: { max: 40 },
  /** Which of her breeds the visitor picked (an id from the settings). Empty for "other breed" or when typed. */
  razza_id: { max: 40 },
};

/**
 * The confirmation goes to this address, so it must at least look like one. (Not a
 * deliverability check: a typo that still looks valid cannot be caught here.)
 */
export const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

/**
 * A slot, when present, must look like an ISO instant — it is shown to her and
 * prefilled into the agenda — and the email must look like one.
 */
export const requestCheck = (v: Record<string, string>) =>
  looksLikeEmail(v.email ?? "") &&
  /^[a-z0-9-]{0,40}$/.test(v.razza_id ?? "") &&
  (v.slot === "" || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(v.slot));

export const intakeFields: FieldSpec = {
  owner_name: { required: true, max: 120 },
  owner_phone: { required: true, max: 40 },
  owner_email: { required: true, max: 160 },
  dog_name: { required: true, max: 120 },
  breed: { max: 120 },
  birth_year: { max: 4 },
  weight_kg: { max: 6 },
  coat: { max: 300 },
  health_notes: { max: 1500 },
  allergies: { max: 600 },
  behaviour: { max: 600 },
  signed_name: { required: true, max: 120 },
  consent: { required: true, max: 5 },
  consent_version: { required: true, max: 40 },
};

/** The consent box must be ticked (a form without it is not a consent) and the email must look like one. */
export const intakeCheck = (v: Record<string, string>) => v.consent === "on" && looksLikeEmail(v.owner_email ?? "");
