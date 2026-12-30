/**
 * DRAFT consent wording (2026-11-05) — INVENTED, not reviewed by Annina or by
 * anyone qualified. It must be replaced before the site goes live, and the form
 * page says so on screen so it cannot slip out unnoticed (plan/BRIEF.md).
 *
 * The client reads it on the iPad (pages/cliente).
 * `CONSENT_VERSION` is stored with every signed form
 * (`consents.text_version`); change it whenever the wording changes and KEEP the
 * old entry in `CONSENT_TEXTS`, so an old signature can still be matched to what
 * that person actually read. "bozza-…" marks consents given under a draft.
 */
export const CONSENT_VERSION = "bozza-2026-11-05";

export const CONSENT_TEXTS: Readonly<Record<string, readonly string[]>> = {
  "bozza-2026-11-05": [
    "Affido il mio cane a BauBau Barber per i servizi di toelettatura che ho richiesto, e confermo che le informazioni scritte in questa scheda sono corrette per quanto ne so.",
    "Ho indicato eventuali problemi di salute, di pelle o di cuore, le allergie e le altre condizioni del mio cane. So che un cane anziano o con patologie può richiedere cautele particolari, e che durante il servizio se ne terrà conto per quanto possibile.",
    "Autorizzo BauBau Barber a conservare i miei dati di contatto e le informazioni sul mio cane per gestire gli appuntamenti e ricordare, a ogni visita, come trattarlo.",
  ],
  // Annina, 30/12/2026: "informativa da firmare se cane troppo vecchio". Her own paper is still to come: these words are INVENTED too.
  "anziano-bozza-2026-12-30": [
    "Il mio animale è anziano. So che bagno, asciugatura e taglio possono affaticarlo o far emergere problemi di salute che non si vedono prima.",
    "Se durante il servizio l'animale mostra segni di stress o di malessere, BauBau Barber può interromperlo e contattarmi subito.",
  ],
};

/** From this age (in years) the client also signs the notice below. A guess: ask Annina. */
export const OLD_AGE = 10;
export const OLD_VERSION = "anziano-bozza-2026-12-30";
export const isOld = (birthYear: number | null | undefined) => birthYear != null && new Date().getFullYear() - birthYear >= OLD_AGE;
/** Old, and no signature covers it. One on paper counts: only she knows what that sheet says. */
export const needsOldNotice = (birthYear: number | null, consents: { source: string; text_version: string }[]) =>
  isOld(birthYear) && !consents.some((c) => c.source === "paper" || c.text_version.includes("anziano"));
