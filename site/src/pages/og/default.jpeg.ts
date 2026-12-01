import type { APIRoute } from "astro";
import path from "node:path";
import { renderOg, ogResponse } from "@factory/common/og";

/**
 * The link-preview card for every page: the Canva logo on its own white, so the
 * card looks like the logo and nothing is invented. Built once, emitted as a
 * static file at /og/default.jpeg.
 *
 * The path comes from `process.cwd()`, not `import.meta.url`, which at build time
 * points into the bundle (vendor/plan/CONVENTIONS.md → Images).
 */
const LOGO = path.join(process.cwd(), "src/assets/baubau-logo.png");
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

// `bleed`: the logo already carries its own bubble background; a margin would show its edge.
export const GET: APIRoute = async () => ogResponse(await renderOg(LOGO, WHITE, { bleed: true }));
