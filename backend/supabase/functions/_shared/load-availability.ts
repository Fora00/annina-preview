// Reads what the calculation needs from the database and runs it. Deno-only (it
// takes a supabase-js client), so it lives beside, not inside, availability.ts.
// Used by the public `availability` function and by the slot re-check in `request`,
// so the calendar a visitor sees and the check done on submit cannot disagree.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  computeAvailability, DEFAULT_SETTINGS, durationFor, pendingHolds, type Settings, type Slot,
} from "./availability.ts";

const DAY = 86_400_000;
/** `holdHours` is capped at 720 (30 days); one more day of margin. */
const HOLD_LOOKBACK_DAYS = 31;

export interface Loaded {
  settings: Settings;
  /** How long the booking being asked about takes: derived here, never taken from the browser. */
  durationMin: number;
  days: Record<string, Slot[]>;
}

export interface LoadOptions {
  /** The breed the visitor picked (an id from the settings). Unknown or missing → the default duration. */
  breedId?: string | null;
  now?: Date;
}

export async function loadAvailability(db: SupabaseClient, from: string, to: string, options: LoadOptions = {}): Promise<Loaded> {
  const now = options.now ?? new Date();
  const [settingsRow, closures, appointments, pending] = await Promise.all([
    db.from("availability_settings").select("data").maybeSingle(),
    db.from("closures").select("starts_on, ends_on").gte("ends_on", from),
    // A day of margin each side: an appointment can start before `from` and run into it.
    db.from("appointments")
      .select("starts_at, duration_min")
      .neq("status", "cancelled")
      .gte("starts_at", new Date(Date.parse(from) - 2 * DAY).toISOString())
      .lte("starts_at", new Date(Date.parse(to) + 2 * DAY).toISOString()),
    // Only the slot and the time: nothing else of a request ever leaves this function.
    db.from("inbox")
      .select("slot:payload->>slot, breed_id:payload->>razza_id, created_at")
      .eq("kind", "booking")
      .eq("handled", false)
      .gte("created_at", new Date(now.getTime() - HOLD_LOOKBACK_DAYS * DAY).toISOString()),
  ]);
  const failed = settingsRow.error ?? closures.error ?? appointments.error ?? pending.error;
  if (failed) throw new Error(failed.message);

  const settings: Settings = { ...DEFAULT_SETTINGS, ...(settingsRow.data?.data as Partial<Settings> | undefined) };
  const holds = pendingHolds(
    ((pending.data ?? []) as { slot: string | null; breed_id: string | null; created_at: string }[]).map((r) => ({
      slot: r.slot ?? "", created_at: r.created_at, breed_id: r.breed_id,
    })),
    settings,
    now,
  );
  const durationMin = durationFor(settings, options.breedId);
  const days = computeAvailability({
    settings, closures: closures.data ?? [], busy: [...(appointments.data ?? []), ...holds], now, from, to, durationMin,
  });
  return { settings, durationMin, days };
}
