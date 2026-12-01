/**
 * DRAFT consent wording (2026-11-05) — INVENTED, not reviewed by Annina or by
 * anyone qualified. It must be replaced before the site goes live, and the form
 * page says so on screen so it cannot slip out unnoticed (plan/BRIEF.md).
 *
 * Lives here, not in the site, because TWO places need the exact words: the
 * public form shows them, and the confirmation email repeats them to the person
 * who signed. `CONSENT_VERSION` is stored with every signed form
 * (`consents.text_version`); change it whenever the wording changes and KEEP the
 * old entry in `CONSENT_TEXTS`, so an email about an old signature quotes what
 * that person actually read. "bozza-…" marks consents given under a draft.
 */
export const CONSENT_VERSION = "bozza-2026-11-05";

export const CONSENT_TEXTS: Readonly<Record<string, readonly string[]>> = {
  "bozza-2026-11-05": [
    "Affido il mio cane a BauBau Barber per i servizi di toelettatura che ho richiesto, e confermo che le informazioni scritte in questa scheda sono corrette per quanto ne so.",
    "Ho indicato eventuali problemi di salute, di pelle o di cuore, le allergie e le altre condizioni del mio cane. So che un cane anziano o con patologie può richiedere cautele particolari, e che durante il servizio se ne terrà conto per quanto possibile.",
    "Autorizzo BauBau Barber a conservare i miei dati di contatto e le informazioni sul mio cane per gestire gli appuntamenti e ricordare, a ogni visita, come trattarlo.",
  ],
};
