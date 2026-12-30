// @ts-check
import { defineConfig } from "astro/config";
import tailwind from "@tailwindcss/vite";
import { assertNoSecretsInPublicVars, readDotenvFiles } from "@factory/common/env-guard";
import { wholeAppOffline } from "@factory/common/pwa-offline";

/** @type {Record<string, string | undefined>} */
const env = { ...readDotenvFiles(process.cwd()), ...process.env };
assertNoSecretsInPublicVars(env);
// A published app without its entrance must be impossible, not just unlikely.
if (process.argv.includes("build") && env.PUBLIC_DATA_MODE !== "mock" && !(env.PUBLIC_SUPABASE_URL && env.PUBLIC_SUPABASE_ANON_KEY)) {
  throw new Error("annina-app: PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_ANON_KEY are needed for the sign-in (or PUBLIC_DATA_MODE=mock for the local demo).");
}

// Annina's app: no sitemap, no i18n, no SEO. It ships client JS on purpose (plan/DECISIONS.md) and
// talks to Supabase only to sign a device in: the data stays on her iPad.
export default defineConfig({
  // GitHub Pages project path or a custom domain; set via env at build time.
  site: process.env.APP_SITE ?? "https://app.baubaubarber.example",
  base: process.env.APP_BASE ?? "/",
  integrations: [wholeAppOffline({ cachePrefix: "annina-app" })],
  vite: {
    plugins: [tailwind()],
    ssr: { noExternal: ["@factory/design-system", "@factory/common"] },
  },
});
