/**
 * The two tables the public may read (migration 20261224120000), fetched at BUILD time with the
 * anon key: the pages stay plain HTML, no JavaScript for the visitor. Same idea as amarti.
 *
 * Never fails a normal build: without the env vars, or when Supabase does not answer, it warns
 * and returns []. The NIGHTLY build sets REQUIRE_PUBLIC_DATA=1 (pages.yml), which makes a failed
 * read an error: the run stops before publishing and yesterday's site, with her real prices and
 * contacts, stays online. An empty table is not a failure.
 */
const project = String(import.meta.env.PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
const anonKey = String(import.meta.env.PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
const required = process.env.REQUIRE_PUBLIC_DATA === "1";

const cache = new Map<string, Promise<unknown[]>>();

/** `query` is the PostgREST query string, e.g. `select=a,b&order=a.asc`. Memoised per build. */
export function publicRows(table: string, query: string): Promise<unknown[]> {
  const key = `${table}?${query}`;
  let hit = cache.get(key);
  if (!hit) cache.set(key, (hit = fetchRows(table, query)));
  return hit;
}

async function fetchRows(table: string, query: string): Promise<unknown[]> {
  let reason = "PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_ANON_KEY not set";
  if (project && anonKey) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${project}/rest/v1/${table}?${query}`, {
          headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const rows: unknown = await res.json();
        if (!Array.isArray(rows)) throw new Error("not a list");
        return rows;
      } catch (error) {
        reason = String(error);
      }
    }
  }
  if (required) throw new Error(`[${table}] could not be read, not publishing: ${reason}`);
  console.warn(`[${table}] could not be read, left out of this build: ${reason}`);
  return [];
}
