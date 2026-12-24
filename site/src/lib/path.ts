/**
 * Internal links must respect Astro's `base`: on a GitHub project page the site
 * lives at `/<repo>/`, and a hard-coded `/prenota/` would 404. Use this for
 * every root-relative href. Never for absolute URLs or `#fragment`-only links.
 */
const base = import.meta.env.BASE_URL.replace(/\/$/, "");
export const url = (path: string) => `${base}${path}`;

/** Do emails to clients really leave? Same switch as the app (app/src/lib/env.ts). Until then no page promises one. */
export const emailActive = import.meta.env.PUBLIC_EMAIL_ACTIVE === "1";

/**
 * True for the temporary GitHub preview shown to Manuel. Such a build must not
 * be indexed: it has a placeholder `siteUrl` and it is a surprise.
 */
export const isDemo = import.meta.env.PUBLIC_DEMO === "1";
