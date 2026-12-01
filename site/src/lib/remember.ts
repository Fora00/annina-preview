/**
 * "Remember my details on this device" — the visitor's own convenience, never a default.
 *
 * What it keeps (in this browser's localStorage, nowhere else): the owner's name, phone
 * and email, and the dog's basics (name, breed, year of birth, weight, coat). What
 * it NEVER keeps: health notes, allergies, behaviour, the consent tick, the signature, a
 * message, a chosen time or service. Those are written each time on purpose.
 *
 * It is opt-in: nothing is stored until the visitor ticks the box, unticking removes it
 * at once, and "Dimentica" removes it too. If storage is unavailable (a private window,
 * blocked site data) the whole thing quietly does not appear and the form works as before.
 * Both forms share one profile, so a returning visitor fills neither twice.
 */

const KEY = "bbb:profile:v1";
const MAX_LENGTH = 160;

/** Canonical keys. Each form maps its own field names onto these. */
export const PROFILE_KEYS = ["owner_name", "owner_phone", "owner_email", "dog_name", "breed", "birth_year", "weight_kg", "coat"] as const;
export type ProfileKey = (typeof PROFILE_KEYS)[number];
export type Profile = Partial<Record<ProfileKey, string>>;

export interface RememberStrings {
  label: string;
  note: string;
  forget: string;
  forgotten: string;
}

function storage(): Storage | null {
  try {
    const s = window.localStorage;
    const probe = "bbb:probe";
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch {
    return null; // private window, blocked site data, quota…
  }
}

/** Reads the saved profile, ignoring anything that is not a short string under a known key. */
export function readProfile(s: Storage): Profile | null {
  try {
    const raw = s.getItem(KEY);
    if (!raw) return null;
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object") return null;
    const out: Profile = {};
    for (const key of PROFILE_KEYS) {
      const v = (data as Record<string, unknown>)[key];
      if (typeof v === "string" && v.length <= MAX_LENGTH) out[key] = v;
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null; // corrupt JSON must not break the form
  }
}

function writeProfile(s: Storage, profile: Profile) {
  const clean = Object.fromEntries(Object.entries(profile).filter(([, v]) => typeof v === "string" && v.trim() !== ""));
  if (Object.keys(clean).length === 0) s.removeItem(KEY);
  else s.setItem(KEY, JSON.stringify(clean));
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/**
 * Wires a form. `fields` maps a canonical key to the id of that form's control, e.g.
 * `{ owner_name: "nome", dog_name: "cane" }`. `mount` is where the checkbox goes.
 */
export function initRemember(form: HTMLFormElement, fields: Partial<Record<ProfileKey, string>>, mount: HTMLElement, strings: RememberStrings): void {
  const s = storage();
  if (!s) return; // nothing to offer

  const controls = Object.entries(fields).flatMap(([key, id]) => {
    const el = form.querySelector<Control>(`#${id}`);
    return el ? [[key as ProfileKey, el] as const] : [];
  });
  if (controls.length === 0) return;

  const saved = readProfile(s);

  // Fill only empty controls: never overwrite what the visitor (or their browser's own autofill) already put there.
  if (saved) {
    for (const [key, el] of controls) {
      const value = saved[key];
      if (value && el.value === "") {
        el.value = value;
        el.dispatchEvent(new Event("input", { bubbles: true })); // so the size estimate and the calendar react
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  }

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.id = `remember-${mount.id || "box"}`;
  checkbox.checked = saved !== null;
  checkbox.className = "mt-1 size-5 accent-accent";

  const label = document.createElement("label");
  label.htmlFor = checkbox.id;
  label.className = "font-semibold";
  label.textContent = strings.label;

  const note = document.createElement("p");
  note.className = "text-sm text-ink-muted";
  note.textContent = strings.note;

  const forget = document.createElement("button");
  forget.type = "button";
  forget.className = "text-sm font-semibold text-accent underline underline-offset-4";
  forget.textContent = strings.forget;

  const status = document.createElement("p");
  status.className = "text-sm font-semibold text-ink";
  status.setAttribute("role", "status");

  const row = document.createElement("div");
  row.className = "flex items-start gap-3";
  row.append(checkbox, label);
  mount.className = "grid gap-1 rounded-lg border border-line bg-surface-muted p-4";
  mount.append(row, note, forget, status);
  forget.hidden = saved === null;

  const snapshot = (): Profile => Object.fromEntries(controls.map(([key, el]) => [key, el.value.trim().slice(0, MAX_LENGTH)]));

  const save = () => {
    if (!checkbox.checked) return;
    try {
      writeProfile(s, snapshot());
      forget.hidden = false;
    } catch {
      /* quota or a blocked write: the form still works */
    }
  };

  let timer: number | undefined;
  const later = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(save, 300);
  };
  for (const [, el] of controls) {
    el.addEventListener("input", later);
    el.addEventListener("change", later);
  }
  form.addEventListener("submit", save); // catches a value typed just before sending

  checkbox.addEventListener("change", () => {
    if (checkbox.checked) {
      save();
      status.textContent = "";
    } else {
      s.removeItem(KEY);
      forget.hidden = true;
    }
  });

  forget.addEventListener("click", () => {
    s.removeItem(KEY);
    checkbox.checked = false;
    forget.hidden = true;
    status.textContent = strings.forgotten;
  });
}
