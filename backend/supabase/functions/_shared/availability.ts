// Which days and times a client may ask for. Pure: no Deno, no Node, no I/O, no
// clock of its own (`now` is passed in) — so the same code runs in the real edge
// function and in the local mock backend, and can be tested with plain inputs.
// Keep it free of anything runtime-specific, like validate.ts.
//
// The rule is simple on purpose: a start time is offered when the appointment
// fits inside an opening window of the weekly schedule, the day is not closed,
// there is enough notice, and fewer than `capacity` other appointments overlap
// it (plus `bufferMin` of gap). Every time is wall-clock in `timezone`, and the
// result carries the exact UTC instant so no client ever converts a zone.

export type Window = [start: string, end: string]; // "HH:MM", "HH:MM"

/**
 * A breed the visitor can pick, with the time Annina needs for it (her own number, in
 * minutes). The visitor chooses from HER list; there is no estimate and no size class.
 */
export interface Breed {
  /** Stable key sent by the booking form: lowercase letters, digits, hyphens. */
  id: string;
  /** What the visitor and Annina read, e.g. "Labrador Retriever". */
  name: string;
  /** How long a booking for this breed takes. */
  minutes: number;
}

export interface Settings {
  /** IANA zone the opening hours are written in. */
  timezone: string;
  /** ISO weekday "1" (Monday) … "7" (Sunday) → opening windows. Missing/empty = closed. */
  weekly: Record<string, Window[]>;
  /** Granularity of the start times offered, in minutes. */
  slotStepMin: number;
  /** Length assumed when the visitor picks "other breed", or the breed is not in the list, in minutes. */
  defaultDurationMin: number;
  /** The breeds on offer, each with Annina's time. May be empty: everything then takes `defaultDurationMin`. */
  breeds: Breed[];
  /** Gap kept between two appointments, in minutes. */
  bufferMin: number;
  /** Nothing is offered sooner than this many hours from now. */
  minNoticeHours: number;
  /** Nothing is offered further than this many days from today. */
  maxDaysAhead: number;
  /** How many appointments may overlap (one groomer = 1). */
  capacity: number;
  /**
   * How long an unanswered request keeps the slot it asked for, in hours, so two
   * visitors cannot ask for the same one. 0 turns it off.
   */
  holdHours: number;
}

/** A closed stretch of days, both ends included ("YYYY-MM-DD"). */
export interface Closure {
  starts_on: string;
  ends_on: string;
}

export interface Busy {
  starts_at: string; // ISO instant
  duration_min: number;
}

export interface Slot {
  /** Wall-clock time in `timezone`, for display: "10:30". */
  t: string;
  /** The same instant in UTC, for storing: "2026-11-21T09:30:00.000Z". */
  s: string;
}

/**
 * Invented hours (2026-11-04) until Annina gives hers. The SQL seed in
 * the migrations must say the same; the settings page replaces them.
 */
export const DEFAULT_SETTINGS: Settings = {
  timezone: "Europe/Rome",
  weekly: {
    "1": [],
    "2": [["09:00", "12:30"], ["14:30", "18:00"]],
    "3": [["09:00", "12:30"], ["14:30", "18:00"]],
    "4": [["09:00", "12:30"], ["14:30", "18:00"]],
    "5": [["09:00", "12:30"], ["14:30", "18:00"]],
    "6": [["09:00", "13:00"]],
    "7": [],
  },
  slotStepMin: 30,
  defaultDurationMin: 90,
  breeds: [
    { id: "labrador-retriever", name: "Labrador Retriever", minutes: 90 },
    { id: "shiba-inu", name: "Shiba Inu", minutes: 120 },
    { id: "chihuahua", name: "Chihuahua", minutes: 30 },
    { id: "pastore-tedesco", name: "Pastore Tedesco", minutes: 120 },
    { id: "golden-retriever", name: "Golden Retriever", minutes: 120 },
    { id: "yorkshire-terrier", name: "Yorkshire Terrier", minutes: 45 },
    { id: "bulldog-francese", name: "Bulldog Francese", minutes: 60 },
    { id: "barboncino", name: "Barboncino", minutes: 90 },
  ],
  bufferMin: 15,
  minNoticeHours: 48,
  maxDaysAhead: 90,
  capacity: 1,
  holdHours: 48,
};

/* -- time zones ---------------------------------------------------------------- */

const MINUTE = 60_000;
const DAY = 86_400_000;

function zoneParts(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(ms));
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { y: n("year"), m: n("month"), d: n("day"), h: n("hour"), mi: n("minute"), s: n("second") };
}

/** How far `timeZone` is ahead of UTC at instant `ms`, in milliseconds. */
function offsetMs(ms: number, timeZone: string): number {
  const p = zoneParts(ms, timeZone);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - ms;
}

/** The UTC instant of wall-clock `date` + `hhmm` in `timeZone`. Handles DST. */
export function zonedToUtcMs(date: string, hhmm: string, timeZone: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = hhmm.split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const first = offsetMs(guess, timeZone);
  let t = guess - first;
  const second = offsetMs(t, timeZone); // the offset may differ on the far side of a DST change
  if (second !== first) t = guess - second;
  return t;
}

/** "HH:MM" of an instant on the wall clock of `timeZone`. */
function wallTime(ms: number, timeZone: string): string {
  const p = zoneParts(ms, timeZone);
  return `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`;
}

/** Today's date in `timeZone` as "YYYY-MM-DD". */
export function todayIn(now: Date, timeZone: string): string {
  const p = zoneParts(now.getTime(), timeZone);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

const dateMs = (date: string) => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
};
const msToDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** ISO weekday as a string key: Monday "1" … Sunday "7". */
export function isoWeekday(date: string): string {
  const js = new Date(dateMs(date)).getUTCDay(); // 0 = Sunday
  return String(js === 0 ? 7 : js);
}

/* -- input hygiene ------------------------------------------------------------- */

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s: string) => DATE.test(s) && !Number.isNaN(dateMs(s));

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Malformed windows are dropped rather than trusted: this reads data a person typed. */
function cleanWindows(windows: unknown): [number, number][] {
  if (!Array.isArray(windows)) return [];
  const out: [number, number][] = [];
  for (const w of windows) {
    if (!Array.isArray(w) || !TIME.test(String(w[0])) || !TIME.test(String(w[1]))) continue;
    const [a, b] = [minutes(String(w[0])), minutes(String(w[1]))];
    if (b > a) out.push([a, b]);
  }
  return out;
}

const MAX_BREEDS = 100;

/** "Shiba Inu!" → "shiba-inu": the stable id of a breed, from its name. */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/**
 * How long a booking takes: the time Annina set for the breed the visitor picked. A missing or
 * unknown breed (the visitor chose "other", or the list changed since) takes `defaultDurationMin`.
 * The server calls this itself — a duration sent by a browser is never trusted.
 */
export function durationFor(settings: Settings, breedId?: string | null): number {
  const breed = breedId ? settings.breeds.find((b) => b.id === breedId) : undefined;
  return breed ? breed.minutes : settings.defaultDurationMin;
}

/**
 * Checks settings coming from the settings page. Returns the cleaned value, or
 * an Italian message for the person who typed it. `computeAvailability` is
 * defensive anyway; this is for telling her what is wrong.
 */
export function checkSettings(input: unknown): { ok: true; value: Settings } | { ok: false; error: string } {
  const s = input as Partial<Settings> | null;
  if (!s || typeof s !== "object") return { ok: false, error: "Impostazioni mancanti." };
  const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  if (typeof s.timezone !== "string" || s.timezone === "") return { ok: false, error: "Fuso orario mancante." };
  try { new Intl.DateTimeFormat("en", { timeZone: s.timezone }); } catch { return { ok: false, error: "Fuso orario non valido." }; }
  if (!int(s.slotStepMin, 5, 240)) return { ok: false, error: "L'intervallo tra gli orari deve essere tra 5 e 240 minuti." };
  if (!int(s.defaultDurationMin, 15, 600)) return { ok: false, error: "La durata deve essere tra 15 e 600 minuti." };
  if (!int(s.bufferMin, 0, 120)) return { ok: false, error: "La pausa tra appuntamenti deve essere tra 0 e 120 minuti." };
  if (!int(s.minNoticeHours, 0, 720)) return { ok: false, error: "Il preavviso deve essere tra 0 e 720 ore." };
  if (!int(s.maxDaysAhead, 1, 365)) return { ok: false, error: "Il calendario può guardare avanti da 1 a 365 giorni." };
  if (!int(s.capacity, 1, 20)) return { ok: false, error: "Il numero di appuntamenti contemporanei deve essere tra 1 e 20." };
  // Settings saved before breeds existed have none: take the default instead of refusing them.
  const breeds = s.breeds ?? DEFAULT_SETTINGS.breeds;
  if (!Array.isArray(breeds) || breeds.length > MAX_BREEDS) return { ok: false, error: `Al massimo ${MAX_BREEDS} razze.` };
  const seen = new Set<string>();
  for (const breed of breeds) {
    if (!breed || typeof breed.name !== "string" || breed.name.trim() === "" || breed.name.length > 60) return { ok: false, error: "Ogni razza ha bisogno di un nome (al massimo 60 lettere)." };
    if (typeof breed.id !== "string" || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(breed.id)) return { ok: false, error: `La razza «${breed.name}» non ha un identificativo valido.` };
    if (seen.has(breed.id)) return { ok: false, error: `Due razze hanno lo stesso identificativo (${breed.id}): cambia uno dei due nomi.` };
    seen.add(breed.id);
    // 15 is the shortest appointment the database accepts: a shorter breed could be booked but not accepted.
    if (!int(breed.minutes, 15, 600)) return { ok: false, error: `«${breed.name}»: il tempo deve essere tra 15 e 600 minuti.` };
  }
  // Settings saved before this existed have no value: take the default instead of refusing them.
  const holdHours = s.holdHours ?? DEFAULT_SETTINGS.holdHours;
  if (!int(holdHours, 0, 720)) return { ok: false, error: "Le ore di blocco di una richiesta devono essere tra 0 e 720." };

  const weekly: Record<string, Window[]> = {};
  for (let day = 1; day <= 7; day++) {
    const raw = (s.weekly ?? {})[String(day)] ?? [];
    const windows: Window[] = [];
    for (const w of raw) {
      if (!Array.isArray(w) || !TIME.test(String(w[0])) || !TIME.test(String(w[1]))) {
        return { ok: false, error: "Gli orari vanno scritti come 09:00." };
      }
      if (minutes(String(w[1])) <= minutes(String(w[0]))) return { ok: false, error: "In ogni fascia la fine deve venire dopo l'inizio." };
      windows.push([String(w[0]), String(w[1])]);
    }
    const sorted = [...windows].sort((a, b) => minutes(a[0]) - minutes(b[0]));
    for (let i = 1; i < sorted.length; i++) {
      if (minutes(sorted[i]![0]) < minutes(sorted[i - 1]![1])) return { ok: false, error: "Due fasce dello stesso giorno si sovrappongono." };
    }
    weekly[String(day)] = sorted;
  }
  return {
    ok: true,
    value: {
      timezone: s.timezone, weekly, slotStepMin: s.slotStepMin!, defaultDurationMin: s.defaultDurationMin!,
      bufferMin: s.bufferMin!, minNoticeHours: s.minNoticeHours!, maxDaysAhead: s.maxDaysAhead!, capacity: s.capacity!, holdHours,
      breeds: breeds.map((b) => ({ id: b.id, name: b.name.trim(), minutes: b.minutes })),
    },
  };
}

/* -- the calculation ----------------------------------------------------------- */

export interface AvailabilityInput {
  settings: Settings;
  closures: Closure[];
  /** Appointments that are not cancelled. */
  busy: Busy[];
  now: Date;
  /** "YYYY-MM-DD", inclusive. Clamped to [today, today + maxDaysAhead]. */
  from: string;
  to: string;
  /** Defaults to `settings.defaultDurationMin`. */
  durationMin?: number;
}

/**
 * Date → free start times for that date. A date with none is simply absent, so
 * "is this day bookable" is `date in result`.
 */
export function computeAvailability(input: AvailabilityInput): Record<string, Slot[]> {
  const { settings, closures, busy, now } = input;
  const tz = settings.timezone;
  const duration = input.durationMin ?? settings.defaultDurationMin;
  const step = Math.max(5, settings.slotStepMin);
  const nowMs = now.getTime();
  const earliest = nowMs + settings.minNoticeHours * 60 * MINUTE;

  const today = todayIn(now, tz);
  const last = msToDate(dateMs(today) + settings.maxDaysAhead * DAY);
  const from = input.from < today ? today : input.from;
  const to = input.to > last ? last : input.to;

  // Pre-compute each appointment's blocked interval once.
  const blocked = busy
    .map((b) => {
      const start = Date.parse(b.starts_at);
      return Number.isNaN(start) ? null : { start, end: start + b.duration_min * MINUTE };
    })
    .filter((b): b is { start: number; end: number } => b !== null);
  const gap = settings.bufferMin * MINUTE;

  const result: Record<string, Slot[]> = {};
  for (let day = dateMs(from); day <= dateMs(to); day += DAY) {
    const date = msToDate(day);
    if (closures.some((c) => c.starts_on <= date && date <= c.ends_on)) continue;

    const slots = new Map<number, Slot>();
    for (const [open, close] of cleanWindows(settings.weekly[isoWeekday(date)])) {
      const windowStart = zonedToUtcMs(date, hhmm(open), tz);
      const windowEnd = zonedToUtcMs(date, hhmm(close), tz);
      const length = duration * MINUTE;

      // 1. the regular grid of start times
      const candidates = new Set<number>();
      for (let at = open; at + duration <= close; at += step) candidates.add(zonedToUtcMs(date, hhmm(at), tz));

      // 2. times that touch an existing appointment: right after it (plus the pause) and
      //    right before it (ending the pause earlier). Without these, a gap that fits the
      //    service but does not line up with the grid stays empty — one booking at 10:30
      //    could swallow a whole morning. Rounded the safe way so they never overlap.
      for (const b of blocked) {
        const after = Math.ceil((b.end + gap) / MINUTE) * MINUTE;
        const before = Math.floor((b.start - gap - length) / MINUTE) * MINUTE;
        for (const c of [after, before]) if (c >= windowStart && c + length <= windowEnd) candidates.add(c);
      }

      for (const startMs of candidates) {
        if (startMs < earliest) continue;
        const endMs = startMs + length;
        const overlapping = blocked.filter((b) => startMs < b.end + gap && endMs + gap > b.start).length;
        if (overlapping >= settings.capacity) continue;
        slots.set(startMs, { t: wallTime(startMs, tz), s: new Date(startMs).toISOString() });
      }
    }
    if (slots.size > 0) result[date] = [...slots.entries()].sort((x, y) => x[0] - y[0]).map(([, slot]) => slot);
  }
  return result;
}

/* -- pending requests hold their slot ------------------------------------------- */

/** A booking request nobody has answered yet: only what the calculation needs. */
export interface PendingRequest {
  /** The start the visitor picked, an ISO instant ("" or garbage when they typed free text). */
  slot: string;
  created_at: string;
  /** The breed they picked, so the hold lasts as long as Annina's time for it. Optional. */
  breed_id?: string | null;
}

/**
 * At most this many requests hold a time at once, the oldest first. A studio with one person
 * never has this many unanswered, so a flood of made-up requests cannot empty the calendar.
 * Nothing is refused: a later request is still stored, it just does not block its time.
 */
export const MAX_HOLDS = 20;

/**
 * Turns unanswered requests into busy intervals, so a slot someone has already asked
 * for stops being offered. A hold lasts `holdHours` from the request, never counts
 * once its time has passed, and goes away the moment the request is answered (the
 * caller only passes requests that are still open). Requests without a valid slot
 * hold nothing.
 */
export function pendingHolds(requests: PendingRequest[], settings: Settings, now: Date): Busy[] {
  const maxAge = settings.holdHours * 3_600_000;
  if (!(maxAge > 0)) return [];
  const holds: Busy[] = [];
  for (const r of [...requests].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) {
    if (holds.length >= MAX_HOLDS) break;
    const start = Date.parse(r.slot);
    const created = Date.parse(r.created_at);
    if (Number.isNaN(start) || Number.isNaN(created)) continue;
    if (now.getTime() - created > maxAge) continue; // the hold has lapsed
    const duration = durationFor(settings, r.breed_id);
    if (start + duration * MINUTE <= now.getTime()) continue; // that time is gone
    holds.push({ starts_at: new Date(start).toISOString(), duration_min: duration });
  }
  return holds;
}

/** Is exactly this instant among the offered start times? */
export function slotIsOffered(days: Record<string, Slot[]>, slotIso: string): boolean {
  const instant = Date.parse(slotIso);
  if (Number.isNaN(instant)) return false;
  return Object.values(days).some((slots) => slots.some((s) => Date.parse(s.s) === instant));
}

/** The calendar date ("YYYY-MM-DD") of an instant in `timeZone`. */
export function dateOfInstant(slotIso: string, timeZone: string): string {
  return todayIn(new Date(slotIso), timeZone);
}
