import type { APIRoute } from "astro";
import { llmsTxt } from "@factory/common";
import { site } from "../site.config.ts";
import { services, faq } from "../content.ts";
import { loadContacts, loadPrices } from "../lib/studio.ts";

/**
 * Built from the same content the page renders, so it can never say something the
 * page does not. Evidence that AI providers read llms.txt is weak (plan/
 * SEO-GEO.md): it is free to generate, so it is kept, and kept true.
 *
 * Lists only indexable pages: /scheda/ and /grazie/ are noindex and stay out.
 * Example prices are marked as such, and example contacts are left out altogether.
 */
export const GET: APIRoute = async () => {
  const prices = await loadPrices();
  const c = await loadContacts();
  const contacts = c.example ? [] : [
    ["Indirizzo", c.address], ["Orari", c.hours], ["WhatsApp", c.whatsapp], ["Telefono", c.phone?.text],
    ["Email", c.email?.text], ["Google Maps", c.maps], ["Instagram", c.instagram],
  ].filter(([, v]) => v).map(([k, v]) => `${k}: ${String(v).replace(/\s+/g, " ")}`);

  return new Response(
    llmsTxt({
      config: site,
      notes: [
        "Studio di toelettatura per cani, su appuntamento. Si prenota dal sito scegliendo un giorno e un orario liberi; la richiesta è confermata da chi gestisce lo studio.",
        ...contacts,
      ].join("\n\n"),
      sections: [
        {
          title: "Pagine",
          links: [
            { title: "Home", path: "/", summary: site.description },
            { title: "Prenota un appuntamento", path: "/prenota/", summary: "Calendario dei giorni e degli orari liberi e modulo di richiesta" },
          ],
        },
        {
          title: "Servizi",
          links: services.map((s) => ({ title: s.title, path: "/#servizi", summary: s.text })),
        },
        {
          title: prices.example ? "Prezzi (esempio, da confermare)" : "Prezzi",
          links: prices.rows.map((r) => ({ title: r.size, path: "/#prezzi", summary: [r.example, r.price].filter(Boolean).join(", ") })),
        },
        {
          title: "Domande frequenti",
          links: faq.map((f) => ({ title: f.question, path: "/#faq", summary: f.answer })),
        },
      ],
    }),
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
};
