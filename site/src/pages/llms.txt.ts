import type { APIRoute } from "astro";
import { llmsTxt } from "@factory/common";
import { site } from "../site.config.ts";
import { services, priceRows, faq } from "../content.ts";

/**
 * Built from the same content the page renders, so it can never say something the
 * page does not. Evidence that AI providers read llms.txt is weak (plan/
 * SEO-GEO.md): it is free to generate, so it is kept, and kept true.
 *
 * Lists only indexable pages: /scheda/ and /grazie/ are noindex and stay out.
 * The prices are PLACEHOLDERS and the file says so, so an unreplaced one cannot
 * be mistaken for a real price list.
 */
export const GET: APIRoute = async () =>
  new Response(
    llmsTxt({
      config: site,
      notes:
        "Studio di toelettatura per cani, su appuntamento. Si prenota dal sito scegliendo un giorno e un orario liberi; la richiesta è confermata da chi gestisce lo studio.",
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
          title: "Prezzi (esempio, da confermare)",
          links: priceRows.map((r) => ({ title: r.size, path: "/#prezzi", summary: `${r.example}, ${r.price}` })),
        },
        {
          title: "Domande frequenti",
          links: faq.map((f) => ({ title: f.question, path: "/#faq", summary: f.answer })),
        },
      ],
    }),
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
