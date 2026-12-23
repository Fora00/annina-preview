/**
 * The booking rules live once, in the backend, next to the code that applies them
 * (the edge function, the mock and the tests). The app reads the same file, so the
 * settings page checks, names and durations here cannot drift from the server's.
 */
export {
  checkSettings, DEFAULT_SETTINGS, durationFor, slugify,
} from "../../../backend/supabase/functions/_shared/availability.ts";
export type { Breed } from "../../../backend/supabase/functions/_shared/availability.ts";
export { COMMON_BREEDS } from "../../../backend/supabase/functions/_shared/breeds.ts";
export { holidaysToAdd } from "../../../backend/supabase/functions/_shared/holidays.ts";
