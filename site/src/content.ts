/**
 * PLACEHOLDER lists, all invented (2026-11-04) — see `_note` in i18n/it.json.
 * They live here, not in the dictionary, because dictionaries hold strings only
 * (`astro check` rejects arrays). Italian-only until an English build exists.
 */
export const services = [
  {
    "title": "Bagno e asciugatura",
    "text": "Shampoo adatto al tipo di pelo, risciacquo accurato e asciugatura delicata."
  },
  {
    "title": "Taglio e rifinitura",
    "text": "Tolettatura su misura per razza e stagione, dal taglio igienico alla rifinitura completa."
  },
  {
    "title": "Trattamenti per la pelle",
    "text": "Shampoo dermatologici e trattamenti per cani con pelle delicata o problemi cutanei."
  },
  {
    "title": "Unghie, orecchie, igiene",
    "text": "Taglio unghie, pulizia delle orecchie e cura dei piccoli dettagli che fanno stare bene."
  }
] as const;

export const priceRows = [
  {
    "size": "Taglia piccola",
    "example": "fino a 10 kg",
    "price": "da 30 €"
  },
  {
    "size": "Taglia media",
    "example": "10–25 kg",
    "price": "da 40 €"
  },
  {
    "size": "Taglia grande",
    "example": "oltre 25 kg",
    "price": "da 50 €"
  }
] as const;

export const steps = [
  {
    "title": "Scrivici",
    "text": "Prenota con qualche settimana di anticipo, o scegli un appuntamento ricorrente."
  },
  {
    "title": "Compila la scheda",
    "href": "/scheda/",
    "text": "La prima volta raccogliamo le esigenze del tuo cane: pelle, salute, carattere."
  },
  {
    "title": "Porta il tuo cane",
    "text": "Sappiamo già come trattarlo. Ti aspettiamo e, a fine seduta, lo ritrovi pulito e felice."
  }
] as const;

/**
 * Frequently asked questions — PLACEHOLDER (2026-11-05), written only from what the
 * site and the booking flow actually do. Deliberately absent until Annina supplies
 * them: price, how long a visit takes, the cancellation rule. One source: the page
 * renders it and llms.txt lists it. No FAQPage JSON-LD on purpose: Google no longer
 * shows FAQ rich results, so the markup would earn nothing (plan/SEO-GEO.md).
 */
export const faq = [
  {
    question: "Come prenoto un appuntamento?",
    answer:
      "Dalla pagina Prenota scegli un giorno e un orario liberi e compili il modulo. Annina conferma la richiesta: l'appuntamento è fissato solo dopo la sua conferma.",
  },
  {
    question: "Perché devo compilare la scheda del mio cane?",
    answer:
      "La scheda serve ad Annina per conoscere il tuo cane prima della prima visita: salute, pelle, carattere e allergie. Così può trattarlo come merita, tenendo conto di quello che serve a lui.",
  },
  {
    question: "Devo compilare la scheda a ogni visita?",
    answer:
      "No, la scheda si compila una sola volta. Alle visite successive Annina ritrova le informazioni sul tuo cane, per esempio quale shampoo gli faceva bene.",
  },
  {
    question: "Quali informazioni servono per prenotare?",
    answer:
      "Nome, telefono ed email, il nome del cane e, se vuoi, razza e tipo di servizio. L'email serve per confermare l'appuntamento.",
  },
] as const;
