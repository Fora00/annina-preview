// @ts-check
import { defineConfig } from "astro/config";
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

  // No `fonts` yet: the site renders on the system stack until a display face
  // is chosen. When it is, add one entry here (see angelo/astro.config.mjs),
  // set --font-display in global.css and preload it in BaseLayout.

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
              sitemapFilter(site, [...builtLocales])(page) && !page.includes("/grazie/") && !page.includes("/scheda/"),
          }),
        ],

  vite: {
    plugins: [tailwind()],
    // Mandatory: Vite externalises workspace deps by default, which breaks
    // `.astro` files imported from node_modules. See vendor/plan/CONVENTIONS.md.
    ssr: { noExternal: ["@factory/design-system", "@factory/common"] },
  },
});
