/**
 * The database refuses a few values she can actually type, in English. These are her words for
 * them; the mock refuses the same ones with the same sentences. Everything else passes through.
 */
export const REFUSED = {
  year: "L'anno di nascita non sembra giusto.",
  weight: "Il peso non sembra giusto.",
  price: "Il prezzo non sembra giusto.",
  duration: "La durata deve essere tra 15 minuti e 10 ore.",
  number: "Un numero è troppo grande: controlla peso e prezzo.",
  ownerName: "Scrivi anche il nome del proprietario.",
} as const;

const BY_DATABASE_MESSAGE: [string, string][] = [
  ["dogs_birth_year_check", REFUSED.year],
  ["dogs_weight_kg_check", REFUSED.weight],
  ["visits_price_eur_check", REFUSED.price],
  ["appointments_duration_min_check", REFUSED.duration],
  ["numeric field overflow", REFUSED.number],
];

export const dbMessage = (raw: string): string => BY_DATABASE_MESSAGE.find(([part]) => raw.includes(part))?.[1] ?? raw;

/** `%`, `_` and `\` are wildcards in ILIKE, and PostgREST reads `*` as `%`: search for them literally. */
export const likeTerm = (term: string): string => `%${term.replace(/\*/g, "").replace(/[\\%_]/g, "\\$&")}%`;
