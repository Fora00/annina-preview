/**
 * Internal links must respect Astro's `base`: on a GitHub project page the site
 * lives at `/<repo>/`, and a hard-coded `/privacy/` would 404. Use this for
 * every root-relative href. Never for absolute URLs or `#fragment`-only links.
 */
const base = import.meta.env.BASE_URL.replace(/\/$/, "");
export const url = (path: string) => `${base}${path}`;

/**
 * True for the GitHub preview. Such a build must not be indexed: `siteUrl` is
 * still a placeholder.
 */
export const isDemo = import.meta.env.PUBLIC_DEMO === "1";
