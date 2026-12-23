// Italian national holidays, so closing for them is one tap in Orari. Pure, like availability.ts:
// no clock, no I/O. Not applied on their own: they become ordinary closures that Annina sees and can delete.

export interface Holiday { date: string; name: string } // "YYYY-MM-DD"

// San Francesco (4 October) is a national holiday again from 2026.
const FIXED: [monthDay: string, name: string][] = [
  ["01-01", "Capodanno"], ["01-06", "Epifania"], ["04-25", "Festa della Liberazione"], ["05-01", "Festa dei lavoratori"],
  ["06-02", "Festa della Repubblica"], ["08-15", "Ferragosto"], ["10-04", "San Francesco"], ["11-01", "Ognissanti"],
  ["12-08", "Immacolata"], ["12-25", "Natale"], ["12-26", "Santo Stefano"],
];

/** Easter Sunday (Gregorian calendar, the "anonymous" algorithm), as a UTC timestamp. */
function easter(year: number): number {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function holidaysOf(year: number): Holiday[] {
  const sunday = easter(year);
  return [
    ...FIXED.map(([md, name]) => ({ date: `${year}-${md}`, name })),
    { date: isoDay(sunday), name: "Pasqua" },
    { date: isoDay(sunday + 86_400_000), name: "Pasquetta" },
  ].sort((a, b) => a.date.localeCompare(b.date));
}

/** The holidays from `today` (included) to the same day next year (excluded) that no closure covers yet. */
export function holidaysToAdd(today: string, closures: { starts_on: string; ends_on: string }[]): Holiday[] {
  const year = Number(today.slice(0, 4));
  const end = `${year + 1}${today.slice(4)}`;
  return [...holidaysOf(year), ...holidaysOf(year + 1)].filter(({ date }) =>
    date >= today && date < end && !closures.some((c) => c.starts_on <= date && date <= c.ends_on));
}
