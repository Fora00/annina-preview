/**
 * The only reader of environment variables in the app.
 *
 * Everything here is `PUBLIC_`, so it is visible to anyone who opens the site:
 * only the project URL and the anon key belong in it. Each variable is read by
 * name (never `const env = import.meta.env`), because referencing the whole
 * object makes Vite bundle every PUBLIC_ variable, used or not. The service-role key is
 * refused at build time by env-guard.mjs and is never read by app code.
 */
export type DataMode = "mock" | "supabase";

/** `mock` (default) = in-browser sample data, no backend. `supabase` = real. */
export const mode: DataMode = import.meta.env.PUBLIC_DATA_MODE === "supabase" ? "supabase" : "mock";
export const supabaseUrl: string = String(import.meta.env.PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
export const supabaseAnonKey: string = String(import.meta.env.PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

/**
 * Do emails to clients really leave? Off until the mail provider is set up (RESEND_API_KEY and
 * MAIL_FROM on Supabase): then set the repository variable PUBLIC_EMAIL_ACTIVE=1, which the site
 * reads too. The demo composes them locally, so it counts as on; "0" shows the off state there.
 */
const emailFlag = String(import.meta.env.PUBLIC_EMAIL_ACTIVE ?? "").trim();
export const emailActive: boolean = emailFlag === "1" || (mode === "mock" && emailFlag !== "0");

/**
 * Base URL of the public edge functions (the same ones the website calls). In
 * demo mode the mock backend answers on this origin; the app uses it to preview
 * what a client sees on the booking calendar.
 */
export const functionsBase: string = mode === "supabase" ? `${supabaseUrl}/functions/v1` : "/functions/v1";

/** Why real mode cannot start, in Italian for the person looking at the screen; null if fine. */
export const problem: string | null = (() => {
  if (mode === "mock") return null;
  if (!supabaseUrl || !supabaseAnonKey) {
    return "Modalità Supabase attiva ma mancano PUBLIC_SUPABASE_URL o PUBLIC_SUPABASE_ANON_KEY nel file .env.";
  }
  if (!/^https:\/\//.test(supabaseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(supabaseUrl)) {
    return "PUBLIC_SUPABASE_URL deve iniziare con https:// (o essere localhost).";
  }
  return null;
})();
