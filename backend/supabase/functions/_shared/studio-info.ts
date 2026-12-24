/**
 * Prices and contacts Annina edits in the app and the public site shows. One set of rules for
 * the app, the local mock and the site build; the database repeats the same formats as CHECKs
 * (migration 20261224120000). Pure: no imports, no Deno, no DOM.
 */

export interface ListinoInput {
  taglia: string;
  esempio: string | null;
  /** "da …" in euro cents; null = "su richiesta". */
  prezzo_cents: number | null;
  ordine: number;
  visibile: boolean;
}

/** null = not shown on the site. */
export interface Contatti {
  /** Digits with country code, as wa.me wants: 393331234567. */
  whatsapp: string | null;
  telefono: string | null;
  email: string | null;
  indirizzo: string | null;
  orari: string | null;
  maps: string | null;
  instagram: string | null;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

export const CONTACT_FIELDS = ["whatsapp", "telefono", "email", "indirizzo", "orari", "maps", "instagram"] as const;
export const NO_CONTACTS: Contatti = { whatsapp: null, telefono: null, email: null, indirizzo: null, orari: null, maps: null, instagram: null };

const good = <T>(value: T): Checked<T> => ({ ok: true, value });
const bad = (error: string): Checked<never> => ({ ok: false, error });

const MAPS = /^https:\/\/((www\.)?google\.(com|it)\/maps|maps\.google\.(com|it)\/|maps\.app\.goo\.gl\/|goo\.gl\/maps\/|share\.google\/)[^\s<>"]*$/;
const INSTAGRAM = /^(?:(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/|@)?([A-Za-z0-9._]{1,30})\/?(?:\?.*)?$/i;

/** What she types → what is stored. Each gets a trimmed, non-empty string. */
const rules: Record<keyof Contatti, (v: string) => Checked<string>> = {
  whatsapp(v) {
    const error = "Il numero WhatsApp non sembra giusto: scrivilo ad esempio 333 123 4567.";
    if (!/^[+\d\s().\/-]+$/.test(v)) return bad(error);
    let digits = v.replace(/\D/g, "");
    const international = v.startsWith("+") || digits.startsWith("00");
    digits = digits.replace(/^00/, "");
    if (!international && /^3\d{8,9}$/.test(digits)) digits = `39${digits}`;
    else if (!international && !/^393\d{8,9}$/.test(digits)) return bad(error);
    return /^[1-9]\d{7,14}$/.test(digits) ? good(digits) : bad(error);
  },
  telefono(v) {
    const value = v.replace(/[().\/-]/g, " ").replace(/\s+/g, " ").trim();
    return /^\+?\d[\d ]{4,19}$/.test(value) ? good(value) : bad("Il numero di telefono non sembra giusto: usa solo cifre e spazi.");
  },
  email: (v) => (v.length <= 160 && /^[^\s@<>"?&]+@[^\s@<>"?&]+\.[^\s@<>"?&]+$/.test(v) ? good(v) : bad("L'email non sembra giusta: controlla che ci siano la @ e il punto.")),
  indirizzo: (v) => (v.length <= 200 ? good(v) : bad("L'indirizzo è troppo lungo (massimo 200 caratteri).")),
  orari: (v) => (v.length <= 300 ? good(v) : bad("Gli orari sono troppo lunghi (massimo 300 caratteri).")),
  maps: (v) => (v.length <= 500 && MAPS.test(v) ? good(v) : bad("Il link di Google Maps non sembra giusto: in Maps tocca «Condividi» e poi «Copia link».")),
  instagram(v) {
    const name = INSTAGRAM.exec(v)?.[1];
    return name ? good(`https://www.instagram.com/${name}/`) : bad("Il profilo Instagram non sembra giusto: scrivi ad esempio @nomeprofilo.");
  },
};

/** One field: empty → null, otherwise normalised or refused with an Italian message. */
export function checkContact(name: keyof Contatti, raw: unknown): Checked<string | null> {
  const v = typeof raw === "string" ? raw.trim() : "";
  return v === "" ? good(null) : rules[name](v);
}

export function checkContacts(input: Partial<Record<keyof Contatti, unknown>>): Checked<Contatti> {
  const value: Contatti = { ...NO_CONTACTS };
  for (const name of CONTACT_FIELDS) {
    const field = checkContact(name, input[name]);
    if (!field.ok) return field;
    value[name] = field.value;
  }
  return good(value);
}

/** "30", "12,50", "€ 30" → cents; "" → null ("su richiesta"); anything else is refused. */
export function parsePrice(raw: string): Checked<number | null> {
  const s = raw.replace(/€/g, "").replace(/\s/g, "");
  if (s === "") return good(null);
  if (!/^\d{1,4}([.,]\d{1,2})?$/.test(s)) return bad("Il prezzo non sembra giusto: scrivi ad esempio 30 oppure 32,50.");
  return good(Math.round(Number(s.replace(",", ".")) * 100));
}

/** 3000 → "30", 3250 → "32,50". */
export const priceDigits = (cents: number): string => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ","));
/** What the site and the app show. */
export const showPrice = (cents: number | null): string => (cents === null ? "su richiesta" : `da ${priceDigits(cents)} €`);

export function checkListino(input: ListinoInput): Checked<ListinoInput> {
  const taglia = String(input?.taglia ?? "").trim();
  const esempio = String(input?.esempio ?? "").trim() || null;
  const cents = input?.prezzo_cents ?? null;
  if (!taglia) return bad("Scrivi un nome, per esempio «Taglia piccola».");
  if (taglia.length > 80) return bad("Il nome è troppo lungo (massimo 80 caratteri).");
  if (esempio && esempio.length > 120) return bad("La spiegazione è troppo lunga (massimo 120 caratteri).");
  if (cents !== null && !(Number.isInteger(cents) && cents >= 0 && cents <= 1_000_000)) return bad("Il prezzo non sembra giusto.");
  return good({ taglia, esempio, prezzo_cents: cents, ordine: Number.isInteger(input.ordine) ? input.ordine : 0, visibile: input.visibile !== false });
}
