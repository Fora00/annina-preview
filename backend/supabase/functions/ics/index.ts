// GET ?token=… → her appointments as an iCalendar feed. She subscribes to the
// URL once in Google/Apple Calendar and it keeps itself up to date.
//
// The feed carries dog and owner names only — never health notes — because
// calendar providers cache feeds on their own servers.
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildFeed } from "../_shared/ics-feed.ts";

/** Length-independent comparison so the token cannot be guessed by timing. */
function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const { data: settings } = await db.from("settings").select("ics_token").single();
  // 404, not 401: do not confirm that a feed exists behind this URL.
  if (!settings || token === "" || !same(token, settings.ics_token)) {
    return new Response("Not found", { status: 404 });
  }

  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const { data: rows, error } = await db
    .from("appointments")
    .select("id, title, starts_at, duration_min, status, dogs(name, owners(name))")
    .neq("status", "cancelled")
    .gte("starts_at", since)
    .order("starts_at");
  if (error) return new Response("Error", { status: 500 });

  const feed = (rows ?? []).map((r) => {
    // deno-lint-ignore no-explicit-any
    const dog = (r as any).dogs;
    const owner = Array.isArray(dog?.owners) ? dog.owners[0] : dog?.owners;
    return { id: r.id, title: r.title, starts_at: r.starts_at, duration_min: r.duration_min, dog_name: dog?.name ?? null, owner_name: owner?.name ?? null };
  });
  const body = buildFeed(feed, {
    calendarName: "BauBau Barber", productName: "BauBau Barber//Area Annina", host: "baubaubarber", timezone: "Europe/Rome",
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "private, max-age=300",
    },
  });
});
