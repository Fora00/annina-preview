/**
 * Prices and contacts as the pages show them: what Annina saved in the app (Altro → Prezzi,
 * Contatti), read at build time. With nothing saved (or nothing readable), a preview shows the
 * invented placeholders with `example: true`, so every page marks them; a production build shows
 * nothing. Invented data never passes for real.
 */
import type { LocalBusinessInput } from "@factory/common";
import { examplePrices, type PriceRow } from "../content.ts";
import { exampleContacts, type SiteContacts } from "../contact.ts";
import { publicRows } from "./public-data.ts";
import { CONTACT_FIELDS, checkContact, showPrice, type Contatti } from "../../../backend/supabase/functions/_shared/studio-info.ts";

const preview = import.meta.env.DEV || import.meta.env.PUBLIC_DEMO === "1";

export async function loadPrices(): Promise<{ rows: readonly PriceRow[]; example: boolean }> {
  const rows = (await publicRows("listino", "select=taglia,esempio,prezzo_cents&visibile=eq.true&order=ordine.asc,taglia.asc")).flatMap((row) => {
    const r = row as { taglia?: unknown; esempio?: unknown; prezzo_cents?: unknown } | null;
    if (typeof r?.taglia !== "string" || !(r.prezzo_cents === null || Number.isInteger(r.prezzo_cents))) return [];
    return [{ size: r.taglia, example: typeof r.esempio === "string" ? r.esempio : null, price: showPrice(r.prezzo_cents as number | null) }];
  });
  if (rows.length > 0) return { rows, example: false };
  return preview ? { rows: examplePrices, example: true } : { rows: [], example: false };
}

/**
 * What JSON-LD may say about the place: only what Annina saved, and only once there is an address
 * (without one the page stays a plain Organization). Never for the example contacts. No opening
 * hours and no price range: they are free text, and a guessed one is worse than none.
 */
export function businessInput(c: SiteContacts): LocalBusinessInput | null {
  if (c.example || !c.address) return null;
  const line = c.address.replace(/\s*\n\s*/g, ", ");
  // "Via Roma 1, 38100 Trento (TN)"; anything else goes in whole as the street.
  const [, street, postalCode, town, region] = /^(.+),\s*(?:(\d{5})\s+)?([^,\d()]+?)(?:\s+\(?([A-Z]{2})\)?)?$/.exec(line) ?? [];
  return {
    address: { streetAddress: street ?? line, postalCode, addressLocality: town as string, addressRegion: region, addressCountry: "IT" },
    telephone: c.phone?.text,
    email: c.email?.text,
    hasMap: c.maps ?? undefined,
  };
}

export async function loadContacts(): Promise<SiteContacts> {
  const row = ((await publicRows("contatti", `select=${CONTACT_FIELDS.join(",")}`))[0] ?? {}) as Partial<Record<keyof Contatti, unknown>>;
  // The database checks these too; a link goes into the page only if it passes here as well.
  const get = (name: keyof Contatti) => {
    const checked = checkContact(name, row[name]);
    if (!checked.ok) console.warn(`[contatti] ${name} is not valid, left out of this build.`);
    return checked.ok ? checked.value : null;
  };
  const [whatsapp, phone, email] = [get("whatsapp"), get("telefono"), get("email")];
  const contacts: SiteContacts = {
    example: false,
    whatsapp: whatsapp ? `https://wa.me/${whatsapp}` : null,
    phone: phone ? { text: phone, href: `tel:${phone.replace(/ /g, "")}` } : null,
    email: email ? { text: email, href: `mailto:${email}` } : null,
    address: get("indirizzo"), hours: get("orari"), maps: get("maps"), instagram: get("instagram"),
  };
  const empty = Object.values(contacts).every((v) => !v);
  return empty && preview ? exampleContacts : contacts;
}
