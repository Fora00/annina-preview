/**
 * The booking calendar on /prenota/ — the only client-side script that decides anything
 * on the public site (plan/DECISIONS.md). It is progressive enhancement: the page
 * works without it, with a plain text box for the breed and one for "which days suit you".
 *
 * What it does, when the public `availability` function answers:
 *   - offers Annina's own list of breeds in a select; the visitor picks one, or "other breed"
 *     (then types it). Each breed has the time SHE decided, so the right DURATION is used
 *   - shows only the days and times that are free FOR THAT DURATION, and asks again when the
 *     breed changes
 *   - writes the pick into the form: `slot` (a UTC instant), `razza_id`, and the time in
 *     words in the old text box so the request reads well to a person
 * If the function does not answer (network, not deployed, nothing free) the calendar never
 * appears and the text boxes stay — a visitor is never stuck.
 *
 * Only a breed id goes to the server; the duration is worked out there from the settings.
 * DOM is built with createElement/textContent: nothing from a response is ever parsed as HTML.
 */

interface Slot { t: string; s: string }
interface BreedInfo { id: string; name: string }
interface Availability {
  timezone: string;
  durationMin: number;
  days: Record<string, Slot[]>;
  breeds: BreedInfo[];
}
interface Strings {
  prev: string; next: string; pickDay: string; pickTime: string;
  slotOne: string; slotMany: string; unavailable: string; chosen: string; pickError: string; none: string;
  duration: string; noDays: string; slotGone: string;
  breedLabel: string; breedPlaceholder: string; breedOther: string;
  hourShort: string; minuteShort: string;
}

/** The value of the "other breed" option: not an id, so it can never collide with one. */
const OTHER = "__altra";

const pad = (n: number) => String(n).padStart(2, "0");
/** `month` is zero-based, like Date. */
const key = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

type Child = Node | string | null | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean> = {}, ...children: Child[]) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false) continue;
    node.setAttribute(name, value === true ? "" : value);
  }
  for (const child of children) if (child) node.append(child);
  return node;
}

/**
 * Reads a response, tolerating an OLDER one: the site and the function are deployed separately, so
 * for a while the site may be newer than the function (or the other way round). Only what the
 * calendar cannot work without is required (days and a time zone); the breed list and the duration
 * are extras, and their absence just means those parts are not shown. Anything else is ignored.
 */
function normalize(value: unknown): Availability | null {
  const v = value as Partial<Availability> | null;
  if (!v || typeof v !== "object" || typeof v.timezone !== "string" || !v.days || typeof v.days !== "object" || Array.isArray(v.days)) return null;
  const breeds = Array.isArray(v.breeds)
    ? v.breeds.filter((b): b is BreedInfo => !!b && typeof b.id === "string" && typeof b.name === "string")
    : [];
  return { timezone: v.timezone, days: v.days, durationMin: typeof v.durationMin === "number" ? v.durationMin : 0, breeds };
}

/** Asks for the days free for a given breed ("" = none: the studio's base duration). */
async function load(endpoint: string, breed: string): Promise<Availability | null> {
  const today = new Date();
  const end = new Date(today.getTime() + 92 * 86_400_000);
  const query = new URLSearchParams({
    from: key(today.getFullYear(), today.getMonth(), today.getDate()),
    to: key(end.getFullYear(), end.getMonth(), end.getDate()),
    breed,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${endpoint}?${query}`, { signal: controller.signal });
    if (!res.ok) return null;
    return normalize(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 75 → "1 h 15 min", 90 → "1 h 30 min", 120 → "2 h", 30 → "30 min". */
export function formatDuration(minutes: number, s: Pick<Strings, "hourShort" | "minuteShort">): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} ${s.minuteShort}`;
  return rest === 0 ? `${hours} ${s.hourShort}` : `${hours} ${s.hourShort} ${rest} ${s.minuteShort}`;
}

/** Lowercase, no accents, single spaces: how a remembered breed name is matched to an option. */
const same = (a: string, b: string) => {
  const n = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return n(a) !== "" && n(a) === n(b);
};

export async function initBookingCalendar(root: HTMLElement): Promise<void> {
  const endpoint = root.dataset.endpoint;
  const form = root.closest("form");
  const q = <T extends HTMLElement>(sel: string) => form?.querySelector<T>(sel) ?? null;
  const slotInput = q<HTMLInputElement>('input[name="slot"]');
  const textBox = q<HTMLTextAreaElement>("#giorni");
  const textField = q<HTMLElement>("#giorni-field");
  const breedText = q<HTMLInputElement>("#razza");
  const breedField = q<HTMLElement>("#razza-field");
  const breedId = q<HTMLInputElement>('input[name="razza_id"]');
  if (!endpoint || !form || !slotInput || !textBox || !textField) return;
  const strings = JSON.parse(root.dataset.i18n ?? "{}") as Strings;

  const breedNow = () => breedId?.value ?? "";
  let availability = await load(endpoint, breedNow());
  if (!availability) return; // the text boxes stay: nothing else to do

  const hasDays = (a: Availability) => Object.values(a.days).some((d) => d.length > 0);
  if (!hasDays(availability)) {
    textField.before(h("p", { class: "text-sm text-ink-muted", role: "note" }, strings.none));
    return;
  }

  /* -- formatting, in the studio's own zone so a visitor abroad sees the right day -- */
  const monthFmt = new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });
  const dayFmt = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const weekdayFmt = new Intl.DateTimeFormat("it-IT", { weekday: "short", timeZone: "UTC" });
  // 1 Jan 2024 was a Monday: seven consecutive days give Monday … Sunday.
  const weekdays = Array.from({ length: 7 }, (_, i) => weekdayFmt.format(new Date(Date.UTC(2024, 0, 1 + i))));

  /* -- state --------------------------------------------------------------------- */
  const dates = () => Object.keys(availability!.days).filter((d) => (availability!.days[d]?.length ?? 0) > 0).sort();
  const first = utc(dates()[0]!);
  let year = first.getUTCFullYear();
  let month = first.getUTCMonth();
  const range = () => {
    const all = dates();
    const a = utc(all[0] ?? key(year, month, 1));
    const z = utc(all.at(-1) ?? key(year, month, 1));
    return { firstMonth: a.getUTCFullYear() * 12 + a.getUTCMonth(), lastMonth: z.getUTCFullYear() * 12 + z.getUTCMonth() };
  };
  let selectedDate: string | null = null;

  /* -- the breed: Annina's list, plus "other" ------------------------------------- */
  if (breedText && breedField && breedId && availability.breeds.length > 0) {
    const select = h("select", {
      id: "razza-scelta",
      class: "w-full min-h-11 rounded-lg border border-line-strong bg-surface-raised px-3 py-2.5 text-ink",
    });
    select.append(
      h("option", { value: "" }, strings.breedPlaceholder),
      ...availability.breeds.map((b) => h("option", { value: b.id }, b.name)),
      h("option", { value: OTHER }, strings.breedOther),
    );
    breedField.before(h("div", { class: "grid gap-1" }, h("label", { for: "razza-scelta", class: "text-sm font-semibold text-ink" }, strings.breedLabel), select));

    // Something is already typed (remembered, or autofilled): pick the matching breed, else "other".
    const typed = breedText.value.trim();
    if (typed !== "") {
      const match = availability.breeds.find((b) => same(b.name, typed));
      select.value = match ? match.id : OTHER;
      if (match) { breedId.value = match.id; breedText.value = match.name; }
    }
    breedField.hidden = select.value !== OTHER; // the text box is only for "other breed"

    select.addEventListener("change", () => {
      const chosen = availability!.breeds.find((b) => b.id === select.value);
      breedId.value = chosen?.id ?? "";
      if (chosen) {
        breedText.value = chosen.name; // the name is what a person reads in the request
        breedField.hidden = true;
      } else if (select.value === OTHER) {
        breedText.value = "";
        breedField.hidden = false;
        breedText.focus();
      } else {
        breedText.value = "";
        breedField.hidden = true;
      }
      void refresh();
    });
    if (breedNow() !== "") availability = (await load(endpoint, breedNow())) ?? availability; // a remembered breed changes the duration
  }

  /* -- structure ----------------------------------------------------------------- */
  const title = h("p", { class: "text-sm font-semibold text-ink", id: "cal-title" }, strings.pickDay);
  const durationNote = h("p", { class: "text-sm text-ink-muted", "aria-live": "polite" });
  const monthName = h("h3", { class: "text-base font-semibold capitalize text-ink", "aria-live": "polite" });
  const nav = (label: string, glyph: string, step: number) => {
    const button = h("button", {
      type: "button", "aria-label": label,
      class: "min-h-11 min-w-11 rounded-lg border border-line-strong bg-surface-raised text-lg text-ink hover:border-accent disabled:cursor-not-allowed disabled:opacity-40",
    }, glyph);
    button.addEventListener("click", () => {
      const index = year * 12 + month + step;
      year = Math.floor(index / 12);
      month = index % 12;
      renderGrid();
    });
    return button;
  };
  const prev = nav(strings.prev, "‹", -1);
  const next = nav(strings.next, "›", 1);
  const head = h("div", { class: "flex items-center justify-between gap-3" }, prev, monthName, next);
  const grid = h("div", { class: "grid grid-cols-7 gap-1", role: "group", "aria-labelledby": "cal-title" });
  const times = h("div", { class: "min-h-0" });
  const status = h("p", { class: "text-sm font-semibold text-ink", role: "status", "aria-live": "polite" });
  root.replaceChildren(title, durationNote, head, grid, times, status);

  /* -- the month grid ------------------------------------------------------------ */
  function renderGrid() {
    const index = year * 12 + month;
    const { firstMonth, lastMonth } = range();
    prev.toggleAttribute("disabled", index <= firstMonth);
    next.toggleAttribute("disabled", index >= lastMonth);
    monthName.textContent = monthFmt.format(new Date(Date.UTC(year, month, 1)));

    const cells: Node[] = weekdays.map((w) => h("span", { class: "py-1 text-center text-xs uppercase text-ink-muted", "aria-hidden": "true" }, w));
    const weekdayOf = (day: number) => (new Date(Date.UTC(year, month, day)).getUTCDay() + 6) % 7; // Monday first
    // In the first month start at the week of the first free day: no rows of greyed, past days to scroll over.
    const firstFree = index === firstMonth ? Number(dates()[0]?.slice(8) ?? 1) : 1;
    const start = Math.max(1, firstFree - weekdayOf(firstFree));
    const offset = weekdayOf(start);
    for (let i = 0; i < offset; i++) cells.push(h("span", { "aria-hidden": "true" }));

    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    for (let day = start; day <= daysInMonth; day++) {
      const date = key(year, month, day);
      const free = availability!.days[date]?.length ?? 0;
      const label = dayFmt.format(utc(date));
      if (free === 0) {
        cells.push(h("button", {
          type: "button", disabled: true, "aria-label": `${label}: ${strings.unavailable}`,
          class: "min-h-11 rounded-lg text-sm text-ink-muted opacity-40",
        }, String(day)));
        continue;
      }
      const button = h("button", {
        type: "button", "data-date": date, "aria-pressed": String(date === selectedDate),
        "aria-label": `${label}: ${free} ${free === 1 ? strings.slotOne : strings.slotMany}`,
        class: "min-h-11 rounded-lg border border-line-strong bg-surface-raised text-sm font-semibold text-ink hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-contrast",
      }, String(day));
      button.addEventListener("click", () => selectDay(date));
      cells.push(button);
    }
    grid.replaceChildren(...cells);
  }

  function renderDuration() {
    // An older function sends no duration: then there is nothing to say, rather than "0 min".
    durationNote.textContent = availability!.durationMin > 0 ? `${strings.duration} ${formatDuration(availability!.durationMin, strings)}` : "";
  }

  /* -- picking a day, then a time ------------------------------------------------- */
  const chosenSlot = () => slotInput!.value;

  function selectDay(date: string, keepSlot = false) {
    selectedDate = date;
    if (!keepSlot) {
      slotInput!.value = "";
      textBox!.value = "";
      status.textContent = "";
    }
    // Update pressed state in place: re-rendering would drop keyboard focus.
    grid.querySelectorAll<HTMLButtonElement>("button[data-date]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.date === date)));

    const group = h("fieldset", { class: "mt-4 grid gap-2" },
      h("legend", { class: "mb-2 text-sm font-semibold text-ink" }, `${strings.pickTime} · ${dayFmt.format(utc(date))}`),
    );
    const options = h("div", { class: "grid grid-cols-4 gap-2" });
    for (const slot of availability!.days[date] ?? []) {
      const id = `slot-${slot.s}`;
      const radio = h("input", { type: "radio", name: "slot-choice", id, value: slot.s, class: "peer sr-only", ...(slot.s === chosenSlot() ? { checked: true } : {}) });
      radio.addEventListener("change", () => {
        slotInput!.value = slot.s;
        const words = `${dayFmt.format(utc(date))}, ${slot.t}`;
        textBox!.value = words;
        status.textContent = `${strings.chosen} ${words}`;
      });
      options.append(h("label", { for: id },
        radio,
        h("span", {
          class: "inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg border border-line-strong bg-surface-raised px-1 text-sm font-semibold text-ink hover:border-accent peer-checked:border-accent peer-checked:bg-accent peer-checked:text-accent-contrast peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
        }, slot.t)));
    }
    group.append(options);
    times.replaceChildren(group);
  }

  /* -- the breed changed: ask again for THAT duration ------------------------------ */
  let latest = 0;
  async function refresh() {
    const ticket = ++latest; // only the newest answer counts: the visitor may change it twice quickly
    const fresh = await load(endpoint!, breedNow());
    if (ticket !== latest || !fresh) return; // a failed refresh keeps what is on screen
    availability = fresh;
    renderDuration();

    const previous = chosenSlot();
    const stillOffered = previous !== "" && Object.values(fresh.days).some((d) => d.some((s) => s.s === previous));
    if (previous !== "" && !stillOffered) {
      slotInput!.value = "";
      textBox!.value = "";
      selectedDate = null;
      times.replaceChildren();
      status.textContent = strings.slotGone;
    } else if (!hasDays(fresh)) {
      status.textContent = strings.noDays;
    } else if (status.textContent === strings.noDays) {
      status.textContent = "";
    }
    renderGrid();
    if (selectedDate && (fresh.days[selectedDate]?.length ?? 0) > 0) selectDay(selectedDate, stillOffered);
    else if (selectedDate) { selectedDate = null; times.replaceChildren(); }
  }

  /* -- no request without a slot, once the calendar is the way to ask ------------- */
  form.addEventListener("submit", (event) => {
    if (slotInput.value) return;
    event.preventDefault();
    status.textContent = strings.pickError;
    // Go to what is missing: a time if the day is already chosen, else a day. Then bring the
    // message into view too: on a phone it sits below the grid and would be off screen.
    const missing = times.querySelector<HTMLElement>('input[type="radio"]') ?? grid.querySelector<HTMLElement>("button[data-date]") ?? grid;
    missing.focus({ preventScroll: true });
    status.scrollIntoView({ block: "end" });
  });

  renderDuration();
  renderGrid();
  textField.hidden = true; // the calendar replaces the text box, now that it works
  root.hidden = false;
  root.dataset.ready = "true";
}
