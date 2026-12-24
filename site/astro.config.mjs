// @ts-check
import { defineConfig, fontProviders } from "astro/config";
import sitemap from "@astrojs/sitemap";
import tailwind from "@tailwindcss/vite";
import { astroI18nConfig, sitemapI18nConfig, sitemapFilter } from "@factory/common";

import { site, builtLocales } from "./src/site.config.ts";

export default defineConfig({
  // Both derived from src/site.config.ts so the locale list exists once.
  site: site.siteUrl,
  // "/" on a custom domain; "/<repo>/" on GitHub Pages. Set by `pnpm build:site`.
  base: process.env.SITE_BASE ?? "/",
  i18n: astroI18nConfig(site),

  // One hand-drawn face, for the big titles only (global.css → --font-hand). The file is in the
  // repo (SIL Open Font License, src/fonts/OFL.txt), so a build never depends on Google.
  fonts: [
    {
      provider: fontProviders.local(),
      name: "BauBau Titoli",
      cssVariable: "--font-titoli",
      fallbacks: ["cursive"],
      options: { variants: [{ src: ["./src/fonts/display.woff2"], weight: 400, style: "normal" }] },
    },
  ],

  integrations:
    // A demo build is noindex everywhere; a sitemap listing its URLs would contradict that.
    process.env.PUBLIC_DEMO === "1"
      ? []
      : [
          sitemap({
            i18n: sitemapI18nConfig(site, { locales: [...builtLocales] }),
            // `sitemapFilter` sees URLs, not frontmatter, so a `noindex` page still
            // slips in (ROADMAP Phase 5). Thank-you and intake pages are excluded by hand.
            filter: (page) =>
              sitemapFilter(site, [...builtLocales])(page) && !page.includes("/grazie/") && !page.includes("/scheda/") && !page.includes("/privacy/"),
          }),
        ],

  vite: {
    plugins: [tailwind()],
    // Mandatory: Vite externalises workspace deps by default, which breaks
    // `.astro` files imported from node_modules. See vendor/plan/CONVENTIONS.md.
    ssr: { noExternal: ["@factory/design-system", "@factory/common"] },
  },
});
