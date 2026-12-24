/**
 * The two tables the public may read (migration 20261224120000), fetched when the site is built.
 * The nightly build sets REQUIRE_PUBLIC_DATA=1 (pages.yml): if they cannot be read it stops, and
 * yesterday's site stays online.
 */
import { publicDataReader } from "@factory/common/public-data";

export const publicRows = publicDataReader({
  url: import.meta.env.PUBLIC_SUPABASE_URL,
  anonKey: import.meta.env.PUBLIC_SUPABASE_ANON_KEY,
  required: process.env.REQUIRE_PUBLIC_DATA === "1",
});
