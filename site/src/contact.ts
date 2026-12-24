/** What the pages show; `null` renders nothing, so no dead link can ship. Filled by src/lib/studio.ts. */
export interface SiteContacts {
  /** True only in a preview with nothing saved in the app: every page marks these as invented. */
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
 * PLACEHOLDERS for a preview, chosen so a tour of the site has no dead end and nobody real is
 * reached: WhatsApp opens with a message and NO recipient, Maps shows the town, the email is a
 * disabled button (EmailButton.astro). The real ones are saved in the app (Altro → Contatti).
 */
export const exampleContacts: SiteContacts = {
  example: true,
  whatsapp: `https://wa.me/?text=${encodeURIComponent("Ciao Annina, vorrei un appuntamento per il mio cane. (messaggio di prova dal sito)")}`,
  email: { text: "ciao@baubaubarber.example", href: "mailto:ciao@baubaubarber.example" },
  address: "Via dell'Esempio 1, Trento",
  // Invented, but the same hours the booking calendar starts with (DEFAULT_SETTINGS), so a tour is coherent.
  hours: "Martedì–venerdì 9:00–12:30 e 14:30–18:00\nSabato 9:00–13:00",
  phone: null,
  maps: "https://www.google.com/maps/search/?api=1&query=Trento",
  instagram: null,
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
