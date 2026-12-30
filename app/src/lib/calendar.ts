/** The arithmetic of the calendar page, without a browser. Local time throughout. Tested in test/calendar.test.mjs. */
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
/** The whole weeks that cover a month: 28, 35 or 42 days. */
export function monthDays(d: Date): Date[] {
  const start = monday(new Date(d.getFullYear(), d.getMonth(), 1)), last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const out: Date[] = [];
  for (let x = start; x <= last || out.length % 7 !== 0; x = addDays(x, 1)) out.push(x);
  return out;
}

export interface Timed { starts_at: string; duration_min: number }
export interface Placed<T> { item: T; start: number; end: number; lane: number; lanes: number }

/** One day's appointments in minutes from midnight; those that overlap stand side by side. */
export function place<T extends Timed>(items: T[]): Placed<T>[] {
  const all = items.map((item): Placed<T> => {
    const d = new Date(item.starts_at), start = d.getHours() * 60 + d.getMinutes();
    return { item, start, end: Math.min(start + item.duration_min, 1440), lane: 0, lanes: 1 };
  }).sort((a, b) => a.start - b.start || b.end - a.end);
  let group: Placed<T>[] = [], until = -1;
  const close = () => { const lanes = Math.max(0, ...group.map((p) => p.lane)) + 1; for (const p of group) p.lanes = lanes; group = []; };
  for (const p of all) {
    if (p.start >= until) close();
    while (group.some((o) => o.lane === p.lane && o.end > p.start)) p.lane++;
    group.push(p);
    until = Math.max(group.length === 1 ? -1 : until, p.end);
  }
  close();
  return all;
}

/** Whole hours to show: her usual day, stretched when something falls outside it. */
export const hoursFor = (placed: Placed<unknown>[], from = 8, to = 19): [number, number] =>
  [Math.min(from, ...placed.map((p) => Math.floor(p.start / 60))), Math.max(to, ...placed.map((p) => Math.ceil(p.end / 60)))];
