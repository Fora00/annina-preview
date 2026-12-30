/** What the pages show; `null` renders nothing, so no dead link can ship. */
export interface SiteContacts {
  /** Full links. */
  whatsapp: string;
  maps: string | null;
  instagram: string | null;
  phone: { text: string; href: string } | null;
  address: string | null;
  hours: string | null;
}

/**
 * REAL, from Annina (WhatsApp, 2026-12-30) and her flyer (2026-12-24). The number is her WhatsApp
 * Business one and it is live: a message sent from here reaches her.
 */
export const contact: SiteContacts = {
  whatsapp: `https://wa.me/393780023969?text=${encodeURIComponent("Ciao Annina, vorrei prenotare un appuntamento.")}`,
  phone: { text: "+39 378 002 3969", href: "tel:+393780023969" },
  address: "Via Piomarta 16, 38068 Rovereto (TN)",
  maps: "https://maps.app.goo.gl/sEvR3H3iB4JH2yuG6",
  instagram: "https://www.instagram.com/baubaubarber_/",
  hours: null, // not given yet
};
