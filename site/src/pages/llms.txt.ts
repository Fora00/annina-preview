import type { APIRoute } from "astro";
import { llmsTxt } from "@factory/common";
import { site } from "../site.config.ts";
import { contact } from "../contact.ts";
import { services, prices, faq } from "../content.ts";

/**
 * Built from the same content the page renders, so it can never say something the page does not.
 * Evidence that AI providers read llms.txt is weak (plan/SEO-GEO.md): it is free to generate, so it
 * is kept, and kept true. Lists only indexable pages.
 */
export const GET: APIRoute = () => {
  const contacts = [
    ["Indirizzo", contact.address], ["Orari", contact.hours], ["WhatsApp e telefono", contact.phone?.text],
    ["Google Maps", contact.maps], ["Instagram", contact.instagram],
  ].filter(([, v]) => v).map(([k, v]) => `${k}: ${String(v).replace(/\s+/g, " ")}`);
  const table = (name: string, columns: readonly string[], rows: readonly { size: string; from: readonly number[] }[]) =>
    rows.map((r) => ({ title: `${name}, ${r.size.toLowerCase()}`, path: "/#prezzi", summary: columns.map((c, i) => `${c.toLowerCase()} da ${r.from[i]} €`).join(", ") }));

  return new Response(
    llmsTxt({
      config: site,
      notes: ["Si prenota scrivendo su WhatsApp. I prezzi sono «a partire da», tranne quelli dell'asilo.", ...contacts].join("\n\n"),
      sections: [
        { title: "Pagine", links: [{ title: "Home", path: "/", summary: site.description }] },
        { title: "Servizi", links: services.map((s) => ({ title: s.title, path: "/#servizi", summary: s.text })) },
        {
          title: "Prezzi",
          links: [
            ...table("Bagno", prices.coats, prices.bath),
            ...table("Bagno e taglio", prices.cuts, prices.cut),
            { title: "Ritocchi", path: "/#prezzi", summary: `${prices.touchUps.items.join(", ")}: da ${prices.touchUps.from} €` },
            { title: "Gatti", path: "/#prezzi", summary: prices.cats.map((c) => `${c.name.toLowerCase()} da ${c.from} €`).join(", ") },
            { title: "Asilo cani", path: "/#prezzi", summary: prices.daycare.map((d) => `${d.name.toLowerCase()} ${d.price}`).join(", ") },
          ],
        },
        { title: "Domande frequenti", links: faq.map((f) => ({ title: f.question, path: "/#faq", summary: f.answer })) },
      ],
    }),
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
};
