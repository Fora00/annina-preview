import { defineSiteConfig } from "@factory/common";

/**
 * PLACEHOLDER DOMAIN — must be replaced before launch.
 *
 * `siteUrl` is the root of every canonical, hreflang, OG `url` and JSON-LD
 * `@id` this site emits. `.example` can never resolve, so a value that
 * survives to production fails loudly instead of quietly doing the wrong thing.
 * See plan/BRIEF.md.
 */
export const site = defineSiteConfig({
  name: "BauBau Barber",
  siteUrl: "https://baubaubarber.example",
  // PLACEHOLDER (2026-11-05), 110–160 characters on purpose: it is the meta description of
  // every page without its own, and the summary line of llms.txt. "Cani" is an assumption
  // until Annina says whether she takes cats too (plan/SEO-GEO.md). Rovereto: her flyer, 2026-12-24. Home meta, llms.txt and JSON-LD all use it.
  description:
    "BauBau Barber è uno studio di toelettatura per cani a Rovereto (Trento), su appuntamento: bagno, taglio e trattamenti per la pelle, con attenzione a ogni cane.",

  locales: {
    default: "it",
    supported: ["it"],
  },

  organization: {
    name: "BauBau Barber",
  },

  // Composed at build time by src/pages/og/default.jpeg.ts. Any page that does
  // not set its own image falls back to this, so nothing ships without a link
  // preview. (A share only shows it once `siteUrl` is a real, reachable origin.)
  defaultImage: {
    src: "/og/default.jpeg",
    alt: "BauBau Barber, toelettatura e cura per animali: il logo con un cane che si rilassa in una bolla di sapone",
    width: 1200,
    height: 630,
  },

  // Off-site presences (Instagram, a Vinted profile…). Each becomes schema.org
  // `sameAs` on the Organization when `sameAs: true`.
  links: [],
});

/**
 * Locales this site has actually published pages for. Italian only until
 * English copy exists — add "en" the day it lands, not before. Feeds
 * `getAlternates()`, `sitemapI18nConfig()` and `sitemapFilter()`.
 */
export const builtLocales = ["it"] as const;
