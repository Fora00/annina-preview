/**
 * Reading a Supabase project's PUBLIC tables at BUILD time with the anon key, so the pages stay
 * plain HTML with no JavaScript for the visitor. Which tables are public is the database's
 * decision (RLS), never this file's.
 *
 * A normal build never fails on it: without a URL or key, or when Supabase does not answer, it
 * warns and returns [] (the section is then hidden). With `required` a failed read throws, so a
 * NIGHTLY rebuild stops before publishing and yesterday's site, with the real data, stays online.
 * An empty table is not a failure.
 *
 * Promoted 2026-12-24 from annina and amarti (`site/src/lib/public-data.ts` in both).
 */
export interface PublicDataOptions {
  /** `PUBLIC_SUPABASE_URL`. */
  url: string | undefined;
  /** `PUBLIC_SUPABASE_ANON_KEY`: the public one. The service-role key must never get here. */
  anonKey: string | undefined;
  /** True in the scheduled rebuild (`REQUIRE_PUBLIC_DATA=1`). */
  required?: boolean;
}

/** Returns `rows(table, query)`; `query` is a PostgREST query string (`select=a,b&order=a.asc`). Memoised per build. */
export function publicDataReader({ url, anonKey, required = false }: PublicDataOptions) {
  const project = (url ?? "").trim().replace(/\/$/, "");
  const key = (anonKey ?? "").trim();
  const cache = new Map<string, Promise<unknown[]>>();

  async function read(table: string, query: string): Promise<unknown[]> {
    let reason = "PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_ANON_KEY not set";
    for (let attempt = 0; project && key && attempt < 2; attempt++) {
      try {
        const res = await fetch(`${project}/rest/v1/${table}?${query}`, {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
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
    if (required) throw new Error(`[${table}] could not be read, not publishing: ${reason}`);
    console.warn(`[${table}] could not be read, left out of this build: ${reason}`);
    return [];
  }

  return (table: string, query: string): Promise<unknown[]> => {
    const id = `${table}?${query}`;
    let hit = cache.get(id);
    if (!hit) cache.set(id, (hit = read(table, query)));
    return hit;
  };
}
