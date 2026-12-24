/** What the pages show; `null` renders nothing, so no dead link can ship. Filled by src/lib/studio.ts. */
export interface SiteContacts {
  /** True only in a preview with nothing saved in the app: hours, WhatsApp and email are then for trying only, and marked. */
  example: boolean;
  /** Full links. */
  whatsapp: string | null;
  maps: string | null;
  instagram: string | null;
  phone: { text: string; href: string } | null;
  email: { text: string; href: string } | null;
  address: string | null;
  hours: string | null;
}

/**
 * For a preview, until the contacts are saved in the app (Altro → Contatti). Address, map and
 * Instagram are REAL: published by the studio on its own flyer (2026-12-24). The rest is chosen so a
 * tour has no dead end and nobody is reached: WhatsApp opens with a message and NO recipient, the
 * email is a disabled button (EmailButton.astro), the hours are invented.
 */
export const exampleContacts: SiteContacts = {
  example: true,
  whatsapp: `https://wa.me/?text=${encodeURIComponent("Ciao Annina, vorrei un appuntamento per il mio cane. (messaggio di prova dal sito)")}`,
  email: { text: "ciao@baubaubarber.example", href: "mailto:ciao@baubaubarber.example" },
  address: "Via Piomarta 16, 38068 Rovereto (TN)",
  // Invented, but the same hours the booking calendar starts with (DEFAULT_SETTINGS), so a tour is coherent.
  hours: "Martedì–venerdì 9:00–12:30 e 14:30–18:00\nSabato 9:00–13:00",
  phone: null,
  maps: "https://www.google.com/maps/search/?api=1&query=Via+Piomarta+16%2C+38068+Rovereto+TN",
  instagram: "https://www.instagram.com/baubaubarber_/",
};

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
