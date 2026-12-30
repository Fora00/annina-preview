import type { LocalBusinessInput } from "@factory/common";
import type { SiteContacts } from "../contact.ts";

/**
 * What JSON-LD may say about the place: only what contact.ts holds, and only
 * with an address (without one the page stays a plain Organization). No opening hours and no price
 * range: a guessed one is worse than none.
 */
export function businessInput(c: SiteContacts): LocalBusinessInput | null {
  if (!c.address) return null;
  const line = c.address.replace(/\s*\n\s*/g, ", ");
  // "Via Roma 1, 38100 Trento (TN)"; anything else goes in whole as the street.
  const [, street, postalCode, town, region] = /^(.+),\s*(?:(\d{5})\s+)?([^,\d()]+?)(?:\s+\(?([A-Z]{2})\)?)?$/.exec(line) ?? [];
  return {
    address: { streetAddress: street ?? line, postalCode, addressLocality: town as string, addressRegion: region, addressCountry: "IT" },
    telephone: c.phone?.text,
    hasMap: c.maps ?? undefined,
  };
}
