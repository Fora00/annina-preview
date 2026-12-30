/**
 * The only reader of environment variables in the app. All `PUBLIC_`, so visible to anyone: only the
 * project URL and the anon key belong here (@factory/common/env-guard refuses a secret one at build time).
 * Supabase is used for ONE thing: who may open the app on a new device (lib/access.ts). No record ever goes there.
 */
/** Local demo and browser tests: no accounts. Any other build must have the two values below (astro.config.mjs). */
export const mode: "mock" | "supabase" = import.meta.env.PUBLIC_DATA_MODE === "mock" ? "mock" : "supabase";
export const supabaseUrl: string = String(import.meta.env.PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
export const supabaseAnonKey: string = String(import.meta.env.PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
export const problem: string | null = mode === "mock" || (supabaseUrl && supabaseAnonKey) ? null : "Accesso non configurato in questa versione dell'app.";
