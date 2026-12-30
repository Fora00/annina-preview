import type { ImageMetadata } from "astro";

/**
 * Lists the pages and llms.txt share. They live here, not in the dictionary, because dictionaries
 * hold strings only (`astro check` rejects arrays). Services and prices are REAL: Annina's own price
 * list (PDF, 2026-12-30). The descriptions are ours, and say nothing the list does not.
 */
export const services = [
  { icon: "bath", title: "Bagno", text: "Per ogni taglia, a pelo raso, medio o lungo." },
  { icon: "scissors", title: "Bagno e taglio", text: "Interamente a forbice, oppure con macchinetta e rifinitura a forbice." },
  { icon: "paw", title: "Ritocchi", text: "Unghie, orecchie, zampe e testa, shampoo, antiparassitario." },
  { icon: "cat", title: "Anche i gatti", text: "Bagno, tosatura e spazzolatura." },
  { icon: "ball", title: "Asilo cani", text: "Porta il tuo cane a fare nuove amicizie senza sensi di colpa. Niente più divani distrutti, ciabatte scomparse o occhioni tristi sulla porta." },
  { icon: "camera", title: "Shooting fotografico", text: "Per il tuo migliore amico, per te insieme a lui o per tutta la famiglia. Anche per chi lascia i peli sul divano." },
] as const;

/** Real: from the studio's own flyer (2026-12-24). The home shows it up to and including `day`. */
export const opening = {
  day: "2027-01-09",
  title: "Nuova sede a Rovereto, in via Piomarta 16",
  text: "Inaugurazione sabato 9 gennaio 2027, dalle 16 in poi.",
} as const;

/**
 * Annina's price list, whole euros. Every price is "a partire da", except the daycare ones.
 * To change one: edit it here and push. Home and llms.txt both read this.
 */
export const prices = {
  hourly: 55,
  coats: ["Pelo raso", "Pelo medio", "Pelo lungo"],
  bath: [
    { size: "Taglia piccola", from: [25, 30, 35] },
    { size: "Taglia media", from: [35, 45, 55] },
    { size: "Taglia grande", from: [45, 55, 65] },
    { size: "Taglia gigante", from: [60, 70, 80] },
  ],
  cuts: ["Interamente a forbice", "Macchinetta e rifinitura a forbice"],
  cut: [
    { size: "Taglia piccola", from: [60, 50] },
    { size: "Taglia media", from: [75, 60] },
    { size: "Taglia grande", from: [90, 70] },
    { size: "Taglia gigante", from: [100, 85] },
  ],
  touchUps: { from: 5, items: ["Taglio unghie", "Pulizia orecchie", "Sistemazione zampe e testa", "Shampoo", "Antiparassitario"] },
  cats: [
    { name: "Bagno", from: 40 },
    { name: "Tosatura", from: 30 },
    { name: "Bagno e tosatura", from: 50 },
    { name: "Spazzolatura", from: 35 },
  ],
  daycare: [
    { name: "Prima ora", price: "15 €" },
    { name: "Ore successive", price: "10 € l'ora" },
    { name: "Giornata", price: "50 €" },
  ],
} as const;

export const steps = [
  { title: "Scrivi su WhatsApp", text: "Basta un messaggio: Annina ti risponde e fissate insieme giorno e ora." },
  { title: "Compila la scheda in studio", text: "Solo la prima volta, sul tablet di Annina: pelle, salute, carattere." },
  { title: "Al resto pensa Annina", text: "Sa già come trattarlo. A fine seduta lo ritrovi pulito e felice." },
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
 * Frequently asked questions, written from Annina's price list and from how booking works (WhatsApp,
 * record filled in at the studio). Absent until she supplies them: how long a visit takes, the
 * cancellation rule. One source: the page renders it and llms.txt lists it. No FAQPage JSON-LD on
 * purpose: Google no longer shows FAQ rich results (plan/SEO-GEO.md).
 */
export const faq = [
  { question: "Come prenoto un appuntamento?", answer: "Scrivi ad Annina su WhatsApp: vi mettete d'accordo lì su giorno e ora." },
  { question: "Perché i prezzi sono «a partire da»?", answer: "Perché dipendono dall'animale: nodi, parassiti, cani mordaci o molto agitati e cani fuori taglia possono richiedere più lavoro. La tariffa di riferimento è di 55 € l'ora." },
  { question: "Perché serve la scheda del mio cane?", answer: "Perché Annina lo conosca prima di iniziare: salute, pelle, carattere e allergie. La compili una volta sola, in studio; alle visite successive ritrova le sue informazioni, per esempio quale shampoo gli faceva bene." },
  { question: "Il mio cane è agitato o ha paura: posso portarlo?", answer: "Dillo ad Annina quando le scrivi: cosa lo spaventa e cosa lo calma. Così potete capire insieme come organizzarvi." },
  { question: "Il mio cane è anziano o ha problemi di salute: cosa devo dire?", answer: "Tutto quello che pensi sia utile: cuore, articolazioni, interventi, farmaci. Nella scheda c'è uno spazio apposta. Se hai un dubbio sulla sua salute, chiedi prima al veterinario." },
  { question: "Fate anche i gatti?", answer: "Sì: bagno, tosatura e spazzolatura." },
  { question: "Non riesco a portarlo in studio: c'è un pet taxi?", answer: "Si valuta in caso di necessità: chiedilo ad Annina su WhatsApp." },
] as const;
