import type { ImageMetadata } from "astro";

/**
 * PLACEHOLDER lists, all invented (2026-11-04) — see `_note` in i18n/it.json.
 * They live here, not in the dictionary, because dictionaries hold strings only
 * (`astro check` rejects arrays). Italian-only until an English build exists.
 */
export const services = [
  {
    "icon": "bath",
    "title": "Bagno e asciugatura",
    "text": "Shampoo adatto al tipo di pelo, risciacquo accurato e asciugatura delicata."
  },
  {
    "icon": "scissors",
    "title": "Taglio e rifinitura",
    "text": "Toelettatura su misura per razza e stagione, dal taglio igienico alla rifinitura completa."
  },
  {
    "icon": "drop",
    "title": "Trattamenti per la pelle",
    "text": "Shampoo dermatologici e trattamenti per cani con pelle delicata o problemi cutanei."
  },
  {
    "icon": "paw",
    "title": "Unghie, orecchie, igiene",
    "text": "Taglio unghie, pulizia delle orecchie e cura dei piccoli dettagli che fanno stare bene."
  }
] as const;

/** Real: from the studio's own flyer (2026-12-24). The home shows it up to and including `day`. */
export const opening = {
  day: "2027-01-09",
  title: "Nuova sede a Rovereto, in via Piomarta 16",
  text: "Inaugurazione sabato 9 gennaio 2027, dalle 16 in poi.",
} as const;

export interface PriceRow { size: string; example: string | null; price: string }

/** INVENTED. Real prices come from the app (src/lib/studio.ts); these fill a preview until then, marked as examples. */
export const examplePrices: readonly PriceRow[] = [
  { size: "Taglia piccola", example: "fino a 10 kg", price: "da 30 €" },
  { size: "Taglia media", example: "10–25 kg", price: "da 40 €" },
  { size: "Taglia grande", example: "oltre 25 kg", price: "da 50 €" },
];

export const steps = [
  {
    "title": "Scrivici",
    "href": "/prenota/",
    "text": "Scegli un giorno e un orario liberi, meglio con qualche settimana di anticipo."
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

/** Why the dog's record is worth filling in: said as care, not paperwork. PLACEHOLDER (2026-12-22). */
export const recordPoints = [
  { title: "Pelle e allergie", text: "Così si sceglie lo shampoo giusto dal primo bagno." },
  { title: "Salute ed età", text: "Cuore, articolazioni, cure in corso: chi è delicato va trattato con più calma." },
  { title: "Carattere e paure", text: "Se il phon lo spaventa, meglio saperlo prima di accenderlo." },
  { title: "La volta dopo", text: "Annina ritrova i suoi appunti, per esempio quale shampoo gli ha fatto bene." },
] as const;

/** An invented dog, shown as an example of the record (labelled as such on the page). */
export const sampleRecord = [
  { label: "Nome", value: "Birillo" },
  { label: "Pelle", value: "Delicata, si arrossa sulla pancia" },
  { label: "Shampoo", value: "Quello dermatologico" },
  { label: "Carattere", value: "Tranquillo, ma il phon lo tiene d'occhio" },
] as const;

/**
 * Before/after pairs. Empty on purpose: the section appears on the home page with the
 * first entry. Put the photos in src/assets/ and import them here; publish a dog only
 * with its owner's OK.
 */
export const gallery: { dog: string; breed?: string; before: ImageMetadata; after: ImageMetadata }[] = [];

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
      "Il tuo nome e un telefono, il nome del cane e, se vuoi, email, razza e tipo di servizio.",
  },
  {
    question: "Il mio cane è agitato o ha paura: posso portarlo?",
    answer:
      "Scrivilo nella scheda, alla voce Carattere, o nel messaggio quando prenoti: cosa lo spaventa e cosa lo calma. Annina lo legge prima di confermare e, se serve, ti contatta per capire come organizzarsi.",
  },
  {
    question: "Il mio cane è anziano o ha problemi di salute: cosa devo dire?",
    answer:
      "Tutto quello che pensi sia utile: cuore, articolazioni, interventi, farmaci. Nella scheda c'è uno spazio apposta. Se hai un dubbio sulla sua salute, chiedi prima al veterinario.",
  },
  {
    question: "Ha la pelle delicata o usa uno shampoo particolare?",
    answer:
      "Indicalo nella scheda insieme alle allergie. Se il veterinario ha consigliato un prodotto, scrivi il nome: Annina lo tiene annotato anche per le volte successive.",
  },
  {
    question: "È un cucciolo, alla sua prima toelettatura: come funziona?",
    answer:
      "Prenota come per gli altri cani e scrivi nel messaggio che è la prima volta e quanti mesi ha: Annina ti dice se è il momento giusto e come prepararlo.",
  },
] as const;
