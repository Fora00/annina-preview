/**
 * What the app knows and every change it can make, as plain functions on one object: no browser, no
 * storage. store.ts runs each of them inside one IndexedDB transaction, so an operation that throws
 * leaves nothing behind. Tested in test/core.test.mjs.
 */
import { REFUSED } from "./data-errors.ts";
import { isSignature } from "./signature.ts";
import type {
  AppointmentRow, Appointment, ClientForm, Consent, Dog, DogDetail, DogPatch, DogRow, Owner, OwnerPatch, Settings, State, Visit, VisitInput,
} from "./types.ts";

export const FORMAT = "baubau-barber";
export const VERSION = 1;

export const emptyState = (): State => ({
  format: FORMAT, version: VERSION, owners: [], dogs: [], consents: [], visits: [], appointments: [],
  settings: { breeds: [], defaultDurationMin: 90, bufferMin: 0, pin: null },
  changes: 0, backup: null,
});

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const clean = (v: unknown) => { const t = String(v ?? "").trim(); return t === "" ? null : t; };
const must: (ok: unknown, message: string) => asserts ok = (ok, message) => { if (!ok) throw new Error(message); };
const find = <T extends { id: string }>(list: T[], key: string | null, what: string): T => {
  const row = list.find((x) => x.id === key);
  must(row, `${what} non trovato.`);
  return row;
};
const ownerOf = (s: State, dog: Dog | undefined) => s.owners.find((o) => o.id === dog?.owner_id) ?? null;
const digits = (v: string | null) => (v ?? "").replace(/\D/g, "").replace(/^(00)?39(?=\d{9,})/, "");
const same = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export const slugify = (name: string) =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
export const durationFor = (settings: Settings, breed: string | null) =>
  settings.breeds.find((b) => slugify(b.name) === slugify(breed ?? ""))?.minutes ?? settings.defaultDurationMin;

function checkDog(d: DogPatch) {
  must(d.birth_year == null || (Number.isInteger(d.birth_year) && d.birth_year >= 1990 && d.birth_year <= 2100), REFUSED.year);
  must(d.weight_kg == null || (d.weight_kg > 0 && d.weight_kg < 1000), REFUSED.weight);
}
const checkTime = (startsAt: string, minutes: number) => {
  must(!Number.isNaN(Date.parse(startsAt)), "Controlla il giorno e l'ora.");
  must(Number.isInteger(minutes) && minutes >= 15 && minutes <= 600, REFUSED.duration);
};

const newDog = (s: State, ownerId: string | null, d: DogPatch): Dog => {
  const dog: Dog = {
    id: id(), owner_id: ownerId, species: d.species ?? "cane", name: clean(d.name) ?? "", breed: clean(d.breed), birth_year: d.birth_year ?? null,
    weight_kg: d.weight_kg ?? null, coat: clean(d.coat), health_notes: clean(d.health_notes), allergies: clean(d.allergies),
    behaviour: clean(d.behaviour), products: clean(d.products), notes: clean(d.notes), frequency: clean(d.frequency),
  };
  s.dogs.push(dog);
  return dog;
};
const sign = (s: State, dogId: string, name: string, version: string, source: Consent["source"], signature: string | null = null) =>
  s.consents.push({ id: id(), dog_id: dogId, signed_name: name, text_version: version, source, signed_at: now(), signature });

/* -- reads ------------------------------------------------------------------ */

export const listAppointments = (s: State, from: string, to: string): AppointmentRow[] =>
  s.appointments.filter((a) => a.status !== "cancelled" && a.starts_at >= from && a.starts_at < to)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .map((a) => {
      const dog = s.dogs.find((d) => d.id === a.dog_id), owner = ownerOf(s, dog);
      return { ...a, dog_name: dog?.name ?? null, owner_name: owner?.name ?? null, owner_phone: owner?.phone ?? null };
    });

/** By the animal's name, the owner's name or the phone. */
export function listDogs(s: State, query: string): DogRow[] {
  const q = query.trim().toLowerCase(), n = digits(query);
  return s.dogs.map((d) => ({ d, o: ownerOf(s, d) }))
    .filter(({ d, o }) => !q || d.name.toLowerCase().includes(q) || o?.name.toLowerCase().includes(q) || (n.length >= 3 && digits(o?.phone ?? null).includes(n)))
    .sort((a, b) => a.d.name.localeCompare(b.d.name, "it"))
    .map(({ d, o }) => ({
      id: d.id, name: d.name, species: d.species, breed: d.breed, owner_name: o?.name ?? null,
      has_consent: s.consents.some((c) => c.dog_id === d.id),
      last_visit: s.visits.filter((v) => v.dog_id === d.id).map((v) => v.visited_on).sort().at(-1) ?? null,
    }));
}

export function getDog(s: State, dogId: string): DogDetail | null {
  const dog = s.dogs.find((d) => d.id === dogId);
  if (!dog) return null;
  const mine = <T extends { dog_id: string | null }>(list: T[]) => list.filter((x) => x.dog_id === dogId);
  return {
    dog, owner: ownerOf(s, dog),
    consents: mine(s.consents).sort((a, b) => b.signed_at.localeCompare(a.signed_at)),
    visits: mine(s.visits).sort((a, b) => b.visited_on.localeCompare(a.visited_on)),
    appointments: mine(s.appointments).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
  };
}

/* -- writes ----------------------------------------------------------------- */

export function createAppointment(s: State, dogId: string, startsAt: string, minutes: number, notes: string | null) {
  const dog = find(s.dogs, dogId, "Animale");
  checkTime(startsAt, minutes);
  s.appointments.push({ id: id(), dog_id: dogId, title: dog.name, starts_at: new Date(startsAt).toISOString(), duration_min: minutes, status: "confirmed", notes: clean(notes) });
}
export function rescheduleAppointment(s: State, key: string, startsAt: string, minutes: number, notes: string | null) {
  const a = find(s.appointments, key, "Appuntamento");
  must(a.status === "confirmed", "Questo appuntamento è già concluso.");
  checkTime(startsAt, minutes);
  Object.assign(a, { starts_at: new Date(startsAt).toISOString(), duration_min: minutes, notes: clean(notes) });
}
export function setAppointmentStatus(s: State, key: string, status: Appointment["status"]) {
  find(s.appointments, key, "Appuntamento").status = status;
}

export function createDog(s: State, dog: DogPatch, owner: OwnerPatch, paperConsent: string | null): string {
  must(clean(dog.name), "Scrivi il nome dell'animale.");
  checkDog(dog);
  const name = clean(owner.name), phone = clean(owner.phone), email = clean(owner.email);
  must(name || !(phone || email), REFUSED.ownerName);
  let ownerId: string | null = null;
  if (name) { ownerId = id(); s.owners.push({ id: ownerId, name, phone, email }); }
  const row = newDog(s, ownerId, dog);
  const signed = clean(paperConsent);
  if (signed) sign(s, row.id, signed, "carta", "paper");
  return row.id;
}

export function saveDog(s: State, dogId: string, patch: DogPatch, ownerPatch: OwnerPatch) {
  const dog = find(s.dogs, dogId, "Animale"), owner = ownerOf(s, dog);
  must(owner || ownerPatch.name || !(ownerPatch.phone || ownerPatch.email), REFUSED.ownerName);
  checkDog(patch);
  if (owner) Object.assign(owner, ownerPatch);
  else if (ownerPatch.name) {
    const created: Owner = { id: id(), name: ownerPatch.name, phone: ownerPatch.phone ?? null, email: ownerPatch.email ?? null };
    s.owners.push(created);
    dog.owner_id = created.id;
  }
  Object.assign(dog, patch);
}

/** The animal and all that is about it; the owner too, once no other animal is theirs. */
export function deleteDog(s: State, dogId: string) {
  const dog = find(s.dogs, dogId, "Animale");
  s.dogs = s.dogs.filter((d) => d.id !== dogId);
  s.consents = s.consents.filter((x) => x.dog_id !== dogId);
  s.visits = s.visits.filter((x) => x.dog_id !== dogId);
  s.appointments = s.appointments.filter((x) => x.dog_id !== dogId);
  if (!s.dogs.some((d) => d.owner_id === dog.owner_id)) s.owners = s.owners.filter((o) => o.id !== dog.owner_id);
}

export function addVisit(s: State, dogId: string, v: VisitInput) {
  find(s.dogs, dogId, "Animale");
  must(v.price_eur == null || (v.price_eur >= 0 && v.price_eur < 10_000), REFUSED.price);
  const visit: Visit & { dog_id: string } = { id: id(), dog_id: dogId, ...v };
  s.visits.push(visit);
}
export function addPaperConsent(s: State, dogId: string, name: string) {
  find(s.dogs, dogId, "Animale");
  must(clean(name), "Scrivi chi ha firmato.");
  sign(s, dogId, name.trim(), "carta", "paper");
}

/**
 * The form a client fills in on the iPad. `dogId` when Annina opened it from an animal's record;
 * otherwise the same phone and the same name mean the same animal, so nobody is stored twice.
 * What is already written is never overwritten: a different answer is added to the notes.
 */
export function saveClientForm(s: State, f: ClientForm, dogId: string | null): string {
  const ownerName = clean(f.owner_name), phone = clean(f.owner_phone), dogName = clean(f.dog.name), signed = clean(f.signed_name);
  must(ownerName && phone && dogName, "Servono il tuo nome, il telefono e il nome dell'animale.");
  must(f.consent && signed, "Per finire serve il consenso firmato.");
  must(isSignature(f.signature), "Manca la firma: falla con il dito nel riquadro.");
  checkDog(f.dog);
  let owner = s.owners.find((o) => digits(o.phone) !== "" && digits(o.phone) === digits(phone)) ?? null;
  const known = dogId ? find(s.dogs, dogId, "Animale") : s.dogs.find((d) => owner && d.owner_id === owner.id && same(d.name, dogName));
  if (known) owner = ownerOf(s, known) ?? owner;
  if (!owner) { owner = { id: id(), name: ownerName, phone, email: clean(f.owner_email) }; s.owners.push(owner); }

  if (!known) {
    const dog = newDog(s, owner.id, f.dog);
    sign(s, dog.id, signed, f.consent_version, "form", f.signature);
    return dog.id;
  }
  known.owner_id ??= owner.id;
  const differs: string[] = [];
  const merge = (label: string, old: unknown, value: unknown, set: () => void) => {
    if (value == null || value === "") return;
    if (old == null || old === "") set();
    else if (!same(String(old), String(value))) differs.push(`${label}: ${value}`);
  };
  merge("nome del proprietario", owner.name, ownerName, () => { owner.name = ownerName; });
  merge("telefono", digits(owner.phone), digits(phone), () => { owner.phone = phone; });
  merge("email", owner.email, clean(f.owner_email), () => { owner.email = clean(f.owner_email); });
  merge("nome", known.name, dogName, () => { known.name = dogName; });
  for (const [key, label] of [["breed", "razza"], ["birth_year", "anno di nascita"], ["weight_kg", "peso"], ["coat", "pelo"], ["health_notes", "salute"], ["allergies", "allergie"], ["behaviour", "carattere"]] as const) {
    const value = typeof f.dog[key] === "number" ? f.dog[key] : clean(f.dog[key]);
    merge(label, known[key], value, () => { Object.assign(known, { [key]: value }); });
  }
  if (f.dog.species) known.species = f.dog.species;
  if (differs.length) known.notes = [known.notes, `Dalla scheda del cliente (${new Date().toLocaleDateString("it-IT")}) — ${differs.join("; ")}`].filter(Boolean).join("\n");
  sign(s, known.id, signed, f.consent_version, "form", f.signature);
  return known.id;
}

export function saveSettings(s: State, next: Settings) {
  const breeds = next.breeds.map((b) => ({ name: b.name.trim(), minutes: b.minutes })).filter((b) => b.name);
  for (const b of breeds) must(Number.isInteger(b.minutes) && b.minutes >= 15 && b.minutes <= 600, `${b.name}: ${REFUSED.duration}`);
  must(new Set(breeds.map((b) => slugify(b.name))).size === breeds.length, "La stessa razza è scritta due volte.");
  must(Number.isInteger(next.defaultDurationMin) && next.defaultDurationMin >= 15 && next.defaultDurationMin <= 600, REFUSED.duration);
  must(Number.isInteger(next.bufferMin) && next.bufferMin >= 0 && next.bufferMin <= 120, "La pausa deve essere tra 0 e 120 minuti.");
  must(next.pin === null || /^\d{4}$/.test(next.pin), "Il codice deve essere di 4 cifre.");
  s.settings = { ...next, breeds };
}

/* -- backup ----------------------------------------------------------------- */

/** A file she chose → a state, or an Italian reason why not. Nothing is replaced unless every part is there. */
export function readBackup(raw: string): State {
  let s: State;
  try { s = JSON.parse(raw) as State; } catch { throw new Error("Questo file non è una copia di BauBau."); }
  must(s && typeof s === "object" && s.format === FORMAT, "Questo file non è una copia di BauBau.");
  must(Number.isInteger(s.version) && s.version <= VERSION, "Questa copia viene da una versione più nuova dell'app: aggiorna l'app e riprova.");
  const rows = (list: unknown, ...keys: string[]) =>
    Array.isArray(list) && list.every((r) => r && typeof r === "object" && ["id", ...keys].every((k) => typeof (r as Record<string, unknown>)[k] === "string"));
  must(rows(s.owners, "name") && rows(s.dogs, "name") && rows(s.consents, "dog_id", "signed_at") && rows(s.visits, "dog_id", "visited_on") && rows(s.appointments, "starts_at") && Array.isArray(s.settings?.breeds),
    "La copia è incompleta o rovinata: non ho cambiato niente.");
  const base = emptyState();
  return { ...base, ...s, settings: { ...base.settings, ...s.settings } };
}
