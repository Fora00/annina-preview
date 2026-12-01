// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD[&breed=<id>] → which days and start times a client may ask
// for. This is what the calendar on /prenota/ shows.
//
// PUBLIC by design, so it returns the least it can: free start times and nothing
// else — never who, what, or how many other appointments there are. The service
// role reads the schedule and the appointments; the browser never sees either.
import { createClient } from "npm:@supabase/supabase-js@2";
import { isDate } from "../_shared/availability.ts";
import { loadAvailability } from "../_shared/load-availability.ts";

const MAX_RANGE_DAYS = 92;

/** The site's origin, so only it may read this from a browser. `*` until SITE_URL is set. */
function allowedOrigin(): string {
  const raw = Deno.env.get("SITE_URL");
  if (!raw) return "*";
  try {
    return new URL(raw).origin;
  } catch {
    return "*";
  }
}

const headers = (extra: Record<string, string> = {}) => ({
  "Access-Control-Allow-Origin": allowedOrigin(),
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  Vary: "Origin",
  ...extra,
});

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: headers({ "Content-Type": "application/json", ...extra }) });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers() });
  if (req.method !== "GET") return json(405, { error: "method not allowed" });

  const url = new URL(req.url);
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  if (!isDate(from) || !isDate(to) || to < from) return json(400, { error: "from/to must be YYYY-MM-DD, to >= from" });
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_RANGE_DAYS) return json(400, { error: `at most ${MAX_RANGE_DAYS} days` });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  // Only a breed id comes from the browser; the duration is worked out here from the settings.
  const clean = (v: string | null) => (v ?? "").slice(0, 40);
  let loaded;
  try {
    loaded = await loadAvailability(db, from, to, { breedId: clean(url.searchParams.get("breed")) });
  } catch (error) {
    console.error("availability read failed", (error as Error).message);
    return json(500, { error: "unavailable" });
  }

  // Short cache: a stale answer only means a slot someone else just took, and she confirms every request anyway.
  // The breed list is what the visitor picks from, so it is public: ids and names. Her minutes
  // per breed are not sent; only the duration of the breed asked about is.
  const breeds = loaded.settings.breeds.map(({ id, name }) => ({ id, name }));
  return json(200, { timezone: loaded.settings.timezone, durationMin: loaded.durationMin, breeds, days: loaded.days }, { "Cache-Control": "public, max-age=30" });
});
