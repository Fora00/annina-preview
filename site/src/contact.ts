/**
 * PLACEHOLDER contact points. `.example` can never resolve, so one that reaches
 * production fails loudly instead of sending a stranger a message
 * (vendor/plan/CONVENTIONS.md → Off-site links). Replace with Annina's real WhatsApp
 * number (https://wa.me/39…) and email once the domain/mailbox exists.
 */
export const contact = {
  whatsapp: "https://wa.me.example/baubau",
  email: "mailto:ciao@baubaubarber.example",
} as const;

/**
 * Where the public forms POST: the Supabase edge functions in
 * backend/supabase/functions. Built from `PUBLIC_SUPABASE_URL`; with no
 * project yet it stays a `.example` placeholder that can never resolve.
 */
const project = String(import.meta.env.PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
// `PUBLIC_FORMS_BASE` wins: the local demo sets it to `/functions/v1`, served by
// backend/mock/backend.mjs on the same origin as the page.
const override = String(import.meta.env.PUBLIC_FORMS_BASE ?? "").trim().replace(/\/$/, "");
const functions =
  override || (project ? `${project}/functions/v1` : "https://forms.baubaubarber.example/functions/v1");

export const forms = {
  request: `${functions}/request`,
  /** Public: which days and start times are free (the booking calendar). */
  availability: `${functions}/availability`,
  /** First-visit dog record with the signed consent. */
  intake: `${functions}/intake`,
} as const;
