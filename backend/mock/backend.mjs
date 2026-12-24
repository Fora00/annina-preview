#!/usr/bin/env node
/**
 * Annina's mock backend: a local stand-in for Supabase so the whole flow can be
 * tried before a project exists — a client sends the booking form, Annina sees
 * it in the app and builds the dog's record.
 *
 * It is a plug-in for the factory's demo server (`pnpm demo annina`, see
 * common/src/demo). The server owns static files, ports and persistence; this
 * file owns only what is specific to this site:
 *   1. POST /functions/v1/request | intake — what the Supabase edge functions
 *      do, using the SAME validation (supabase/functions/_shared/*.ts)
 *   2. POST /__mock/rpc/<method> — what the app's data layer calls; the methods
 *      mirror supabase/migrations/ (import_booking, import_intake)
 *
 * State: deploy/.state/annina.json (git-ignored). `pnpm demo annina --reset`
 * starts again from the seed.
 */
import { randomBytes, randomUUID } from "node:crypto";

import { MAX_BODY_BYTES, validate } from "../supabase/functions/_shared/validate.ts";
import { intakeCheck, intakeFields, requestCheck, requestFields, sameRequest } from "../supabase/functions/_shared/specs.ts";
import { buildFeed } from "../supabase/functions/_shared/ics-feed.ts";
import { REFUSED } from "../../app/src/lib/data-errors.ts";
import { holidaysToAdd } from "../supabase/functions/_shared/holidays.ts";
import { correctContacts } from "../supabase/functions/_shared/client-contacts.ts";
import { NO_CONTACTS, checkContacts, checkListino } from "../supabase/functions/_shared/studio-info.ts";
import { composeEmail } from "../supabase/functions/_shared/email.ts";
import {
  DEFAULT_SETTINGS, checkSettings, computeAvailability, dateOfInstant, durationFor, isDate, pendingHolds, slotIsOffered,
} from "../supabase/functions/_shared/availability.ts";

/* -- state ----------------------------------------------------------------- */

const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const day = 86_400_000;

function seed() {
  const o1 = randomUUID(), o2 = randomUUID(), d1 = randomUUID(), d2 = randomUUID();
  const tomorrow10 = new Date(now + day); tomorrow10.setHours(10, 0, 0, 0);
  return {
    owners: [
      { id: o1, name: "Famiglia Esempio", phone: "340 000 0001", email: null, notes: null, created_at: iso(now) },
      { id: o2, name: "Mario Prova", phone: "340 000 0002", email: "mario@example.com", notes: null, created_at: iso(now) },
    ],
    dogs: [
      { id: d1, owner_id: o1, name: "Birillo (prova)", breed: "Labrador", birth_year: 2019, weight_kg: 32,
        coat: "pelo corto, perde molto", health_notes: "Pelle sensibile; croste sui gomiti (normali). Cuore: soffio lieve, niente asciugatura troppo calda.",
        allergies: null, behaviour: "Tranquillo, soffre un po' il phon.", products: "Shampoo dermatologico (esempio)",
        notes: null, frequency: "ogni 2-3 mesi", created_at: iso(now) },
      { id: d2, owner_id: o2, name: "Luna (prova)", breed: "Border collie", birth_year: 2022, weight_kg: 18,
        coat: "pelo lungo", health_notes: null, allergies: null, behaviour: null, products: null,
        notes: null, frequency: null, created_at: iso(now) },
    ],
    // Luna has NO consent on purpose, so the "missing consent" warning is visible.
    consents: [{ id: randomUUID(), dog_id: d1, signed_name: "Famiglia Esempio", text_version: "carta", source: "paper", signed_at: iso(now - 60 * day) }],
    visits: [
      { id: randomUUID(), dog_id: d1, visited_on: iso(now - 90 * day).slice(0, 10), service: "Bagno e asciugatura",
        products_used: "Shampoo dermatologico (esempio)", notes: "Pelle un po' arrossata sul ventre.", price_eur: 40, created_at: iso(now) },
    ],
    appointments: [
      { id: randomUUID(), dog_id: d1, title: "Birillo (prova)", starts_at: iso(tomorrow10.getTime()), duration_min: 90,
        status: "confirmed", notes: "Bagno completo", created_at: iso(now) },
    ],
    inbox: [],
    emails: [],
    // The demo starts with the holidays closed, so it never offers Christmas Day.
    closures: holidaysToAdd(iso(now).slice(0, 10), []).map((h) => ({ id: randomUUID(), starts_on: h.date, ends_on: h.date, note: h.name })),
  };
}

// Assigned by createBackend(); one backend per process is enough for a dev mock.
let state;
let save;

/** Example rows, only so the demo has something to edit: the real table starts empty. */
const demoPrices = () => [["Taglia piccola", "fino a 10 kg", 3000], ["Taglia media", "10–25 kg", 4000], ["Taglia grande", "oltre 25 kg", 5000]]
  .map(([taglia, esempio, prezzo_cents], ordine) => ({ id: randomUUID(), taglia, esempio, prezzo_cents, ordine, visibile: true }));
const sortedPrices = () => [...state.listino].sort((a, b) => a.ordine - b.ordine || a.taglia.localeCompare(b.taglia));
const checkedOrThrow = (checked) => { if (!checked.ok) throw new Error(checked.error); return checked.value; };

const byId = (list, id) => list.find((x) => x.id === id) ?? null;
const ownerOf = (dog) => (dog ? byId(state.owners, dog.owner_id) : null);
/** The CHECKs of migration 1 a person can run into (app/src/lib/data-errors.ts has the sentences). */
const given = (v) => v !== null && v !== undefined && v !== "";
const yearOk = (v) => !given(v) || (Number.isInteger(Number(v)) && v >= 1990 && v <= 2100);
const weightOk = (v) => !given(v) || (Number(v) > 0 && Number(v) < 1000);
const durationOk = (v) => Number.isInteger(v) && v >= 15 && v <= 600;
const must = (ok, message) => { if (!ok) throw new Error(message); };
const prune = (patch) => Object.fromEntries(Object.entries(patch ?? {}).filter(([, v]) => v !== undefined));

/* -- the app's data layer (mirrors data-supabase.ts and the migrations) --------- */

/** The public calendar: appointments AND open requests' held slots block time. Same inputs as load-availability.ts. */
function availabilityDays(from, to, { breedId } = {}) {
  const now = new Date();
  const holds = pendingHolds(
    state.inbox.filter((r) => r.kind === "booking" && !r.handled).map((r) => ({
      slot: r.payload.slot ?? "", created_at: r.created_at, breed_id: r.payload.razza_id,
    })),
    state.availability, now,
  );
  const busy = [...state.appointments.filter((a) => a.status !== "cancelled"), ...holds];
  // The duration is worked out here from the settings, never taken from the browser.
  const durationMin = durationFor(state.availability, breedId);
  return { durationMin, days: computeAvailability({ settings: state.availability, closures: state.closures, busy, now, from, to, durationMin }) };
}

/** "That time was just taken": the same check the `request` edge function runs on submit. */
function slotStillFree(values) {
  if (!values.slot) return null; // free text: nothing to check
  // The same visitor sending the same request again (Back button, double click) is not
  // "someone else took it": accept it as done, store nothing new.
  if (state.inbox.some((r) => r.kind === "booking" && !r.handled && r.payload.slot === values.slot && sameRequest(r.payload, values))) return "/grazie/";
  const day = dateOfInstant(values.slot, state.availability.timezone);
  return slotIsOffered(availabilityDays(day, day, { breedId: values.razza_id }).days, values.slot) ? null : "/prenota/#orario";
}

const methods = {
  listAppointments(from, to) {
    return state.appointments
      .filter((a) => a.status !== "cancelled" && a.starts_at >= from && a.starts_at < to)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      .map((a) => {
        const dog = byId(state.dogs, a.dog_id);
        return { ...a, dog_name: dog?.name ?? null, owner_name: ownerOf(dog)?.name ?? null, owner_phone: ownerOf(dog)?.phone ?? null };
      });
  },
  createAppointment(dogId, startsAt, durationMin, notes) {
    const dog = byId(state.dogs, dogId);
    must(durationOk(durationMin), REFUSED.duration);
    state.appointments.push({ id: randomUUID(), dog_id: dogId, title: dog?.name ?? "Appuntamento",
      starts_at: startsAt, duration_min: durationMin, status: "confirmed", notes, created_at: iso(Date.now()) });
    save();
  },
  rescheduleAppointment(id, startsAt, durationMin, notes) {
    const a = byId(state.appointments, id);
    if (!a || a.status !== "confirmed") throw new Error("appuntamento non trovato o già concluso");
    if (Number.isNaN(Date.parse(startsAt))) throw new Error("Controlla il giorno e l'ora.");
    must(durationOk(durationMin), REFUSED.duration);
    a.starts_at = new Date(startsAt).toISOString(); a.duration_min = durationMin; a.notes = notes?.trim() || null;
    save();
  },
  setAppointmentStatus(id, status) {
    const a = byId(state.appointments, id);
    if (!a) throw new Error("appuntamento non trovato");
    a.status = status; save();
  },
  listInbox() {
    return [...state.inbox].sort((a, b) => Number(a.handled) - Number(b.handled) || b.created_at.localeCompare(a.created_at)).slice(0, 100);
  },
  countOpenInbox: () => state.inbox.filter((r) => !r.handled).length,
  declineRequest(id, note) {
    const row = state.inbox.find((r) => r.id === id && !r.handled);
    if (!row) throw new Error("richiesta non trovata o già gestita");
    row.handled = true;
    row.outcome = "declined";
    row.outcome_note = String(note ?? "").trim().slice(0, 500) || null;
    save(); // the calendar only counts OPEN requests, so the time it held is free again
  },
  markInboxHandled(id) {
    const r = byId(state.inbox, id);
    if (!r) throw new Error("richiesta non trovata");
    r.handled = true; save();
  },
  correctInboxContacts(id, contacts) {
    const row = byId(state.inbox, id);
    if (!row) throw new Error("Richiesta non trovata: ricarica la pagina.");
    row.payload = correctContacts(row.kind, row.payload, contacts); save();
  },
  importBooking(inboxId, existingDogId, startsAt, durationMin) {
    const row = state.inbox.find((r) => r.id === inboxId && r.kind === "booking" && !r.handled);
    if (!row) throw new Error("richiesta non trovata o già gestita");
    const p = row.payload;
    if (startsAt) must(durationOk(durationMin), REFUSED.duration); // before anything is written: all or nothing
    let dogId = existingDogId;
    if (!dogId) {
      const owner = { id: randomUUID(), name: p.nome, phone: p.telefono || null, email: p.email || null, notes: null, created_at: iso(Date.now()) };
      state.owners.push(owner);
      const dog = { id: randomUUID(), owner_id: owner.id, name: p.cane, breed: p.razza || null, birth_year: null, weight_kg: null,
        coat: null, health_notes: null, allergies: null, behaviour: null, products: null, notes: null, frequency: null, created_at: iso(Date.now()) };
      state.dogs.push(dog); dogId = dog.id;
    }
    if (startsAt) {
      state.appointments.push({ id: randomUUID(), dog_id: dogId, title: p.cane, starts_at: startsAt, duration_min: durationMin,
        status: "confirmed", notes: [p.servizio, p.messaggio].filter(Boolean).join("\n") || null, created_at: iso(Date.now()) });
    }
    row.handled = true; row.outcome = "accepted"; save();
    return dogId;
  },
  importIntake(inboxId) {
    const row = state.inbox.find((r) => r.id === inboxId && r.kind === "intake" && !r.handled);
    if (!row) throw new Error("richiesta non trovata o già gestita");
    const p = row.payload;
    const owner = { id: randomUUID(), name: p.owner_name, phone: p.owner_phone || null, email: p.owner_email || null, notes: null, created_at: iso(Date.now()) };
    state.owners.push(owner);
    // Like import_intake (migration 4): a value the table would refuse is left empty.
    const year = /^\d{4}$/.test(p.birth_year ?? "") && yearOk(p.birth_year) ? Number(p.birth_year) : null;
    const kg = /^\d{1,3}([.,]\d)?$/.test(p.weight_kg ?? "") ? Number(p.weight_kg.replace(",", ".")) || null : null;
    const dog = { id: randomUUID(), owner_id: owner.id, name: p.dog_name, breed: p.breed || null, birth_year: year, weight_kg: kg,
      coat: p.coat || null, health_notes: p.health_notes || null, allergies: p.allergies || null, behaviour: p.behaviour || null,
      products: null, notes: null, frequency: null, created_at: iso(Date.now()) };
    state.dogs.push(dog);
    state.consents.push({ id: randomUUID(), dog_id: dog.id, signed_name: p.signed_name, text_version: p.consent_version, source: "form", signed_at: row.created_at });
    row.handled = true; row.outcome = "accepted"; save();
    return dog.id;
  },
  createDog(dog, owner, paperConsent) {
    // Same rules as create_dog() in the migrations: all-or-nothing, only whitelisted columns.
    const clean = (v) => { const t = String(v ?? "").trim(); return t === "" ? null : t; };
    const name = clean(dog?.name);
    if (!name) throw new Error("Il cane ha bisogno di un nome.");
    const ownerName = clean(owner?.name), phone = clean(owner?.phone), email = clean(owner?.email);
    if ((phone || email) && !ownerName) throw new Error(REFUSED.ownerName);
    const year = clean(dog?.birth_year) === null ? null : Number(dog.birth_year);
    must(yearOk(year), REFUSED.year);
    const kg = clean(dog?.weight_kg) === null ? null : Number(dog.weight_kg);
    must(weightOk(kg), REFUSED.weight);
    let ownerId = null;
    if (ownerName) {
      ownerId = randomUUID();
      state.owners.push({ id: ownerId, name: ownerName, phone, email, notes: null, created_at: iso(Date.now()) });
    }
    const row = { id: randomUUID(), owner_id: ownerId, name, breed: clean(dog?.breed), birth_year: year, weight_kg: kg, coat: clean(dog?.coat),
      health_notes: clean(dog?.health_notes), allergies: clean(dog?.allergies), behaviour: clean(dog?.behaviour), products: clean(dog?.products),
      notes: clean(dog?.notes), frequency: clean(dog?.frequency), created_at: iso(Date.now()) };
    state.dogs.push(row);
    const signed = clean(paperConsent);
    if (signed) state.consents.push({ id: randomUUID(), dog_id: row.id, signed_name: signed, text_version: "carta", source: "paper", signed_at: iso(Date.now()) });
    save();
    return row.id;
  },
  listDogs(query) {
    const q = String(query ?? "").trim().toLowerCase();
    return state.dogs
      .filter((d) => !q || d.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d) => ({
        id: d.id, name: d.name, breed: d.breed, owner_name: ownerOf(d)?.name ?? null,
        has_consent: state.consents.some((c) => c.dog_id === d.id),
        last_visit: state.visits.filter((v) => v.dog_id === d.id).map((v) => v.visited_on).sort().at(-1) ?? null,
      }));
  },
  getDog(id) {
    const dog = byId(state.dogs, id);
    if (!dog) return null;
    return {
      dog, owner: ownerOf(dog),
      consents: state.consents.filter((c) => c.dog_id === id).sort((a, b) => b.signed_at.localeCompare(a.signed_at)),
      visits: state.visits.filter((v) => v.dog_id === id).sort((a, b) => b.visited_on.localeCompare(a.visited_on)),
      appointments: state.appointments.filter((a) => a.dog_id === id).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
    };
  },
  saveDog(id, dogPatch, ownerPatch) {
    const dog = byId(state.dogs, id);
    if (!dog) throw new Error("cane non trovato");
    const op = prune(ownerPatch), dp = prune(dogPatch);
    must(ownerOf(dog) || op.name || !(op.phone || op.email), REFUSED.ownerName);
    must(yearOk(dp.birth_year), REFUSED.year);
    must(weightOk(dp.weight_kg), REFUSED.weight);
    if (Object.keys(op).length) {
      const owner = ownerOf(dog);
      if (owner) Object.assign(owner, op);
      else if (op.name) {
        const created = { id: randomUUID(), phone: null, email: null, notes: null, created_at: iso(Date.now()), ...op };
        state.owners.push(created); dog.owner_id = created.id;
      }
    }
    Object.assign(dog, dp); save();
  },
  addVisit(dogId, visit) {
    if (!byId(state.dogs, dogId)) throw new Error("cane non trovato");
    must(!given(visit.price_eur) || visit.price_eur >= 0, REFUSED.price);
    must(!given(visit.price_eur) || visit.price_eur < 10_000, REFUSED.number);
    state.visits.push({ id: randomUUID(), dog_id: dogId, ...visit, created_at: iso(Date.now()) }); save();
  },
  /* -- opening hours (mirrors availability_settings / closures) -- */
  getAvailabilitySettings: () => state.availability,
  saveAvailabilitySettings(settings) {
    const checked = checkSettings(settings);
    if (!checked.ok) throw new Error(checked.error);
    state.availability = checked.value; save();
  },
  listClosures: () => [...state.closures].sort((a, b) => a.starts_on.localeCompare(b.starts_on)),
  addClosure(startsOn, endsOn, note) {
    if (!isDate(startsOn) || !isDate(endsOn) || endsOn < startsOn) throw new Error("Controlla le date: la fine non può venire prima dell'inizio.");
    state.closures.push({ id: randomUUID(), starts_on: startsOn, ends_on: endsOn, note: note || null }); save();
  },
  deleteClosure(id) {
    state.closures = state.closures.filter((c) => c.id !== id); save();
  },
  /**
   * Mirrors the `send-confirmation` edge function, with a local OUTBOX instead of a mail provider:
   * the email is composed by the very same code, stored with status "preview" and never leaves this
   * machine. A client address ending in `@mail-fails.example` makes the "provider" fail, so the
   * failure path can be tried. Expected outcomes are returned, not thrown.
   */
  sendConfirmation(inboxId, kind, appointment, note) {
    if (kind !== "accepted" && kind !== "declined") throw new Error("richiesta non valida");
    const row = byId(state.inbox, inboxId);
    if (!row) throw new Error("Richiesta non trovata.");
    if (!row.handled || row.outcome !== kind) throw new Error("Prima rispondi alla richiesta, poi si può avvisare il cliente.");
    if (state.emails.some((e) => e.inbox_id === inboxId && e.kind === kind && e.status !== "failed")) return { status: "already_sent" };
    const ok = appointment && !Number.isNaN(Date.parse(appointment.startsAt)) && Number.isInteger(appointment.durationMin) && appointment.durationMin >= 10 && appointment.durationMin <= 600;
    const composed = composeEmail({
      kind, inboxId, inboxKind: row.kind, payload: row.payload, createdAt: row.created_at,
      appointment: kind === "accepted" && ok ? { startsAt: new Date(appointment.startsAt).toISOString(), durationMin: appointment.durationMin } : null,
      note: kind === "declined" ? String(note ?? "").trim().slice(0, 500) : null,
      studio: { name: "BauBau Barber", timezone: state.availability.timezone },
    });
    if (!composed) return { status: "no_email", error: "Il cliente non ha lasciato un'email valida: scrivigli su WhatsApp." };
    const record = { id: randomUUID(), inbox_id: inboxId, kind, to_email: composed.to, subject: composed.subject, body_text: composed.text,
      has_calendar: composed.ics !== null, provider_id: null, error: null, created_at: iso(Date.now()),
      context: { appointment: kind === "accepted" && ok ? { startsAt: new Date(appointment.startsAt).toISOString(), durationMin: appointment.durationMin } : null, note: kind === "declined" ? String(note ?? "").trim().slice(0, 500) || null : null } };
    if (composed.to.endsWith("@mail-fails.example")) {
      state.emails.push({ ...record, status: "failed", error: "il servizio di posta ha risposto 422 (indirizzo rifiutato)" }); save();
      return { status: "failed", error: "Email non inviata (il servizio di posta ha risposto 422 (indirizzo rifiutato)). Scrivi al cliente su WhatsApp." };
    }
    state.emails.push({ ...record, status: "preview" }); save();
    return { status: "preview", to: composed.to };
  },
  listEmails: () => [...state.emails].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100),
  /* -- prices and contacts shown on the site (mirrors listino / contatti) -- */
  listListino: () => sortedPrices(),
  addListino(item) { state.listino.push({ id: randomUUID(), ...checkedOrThrow(checkListino(item)) }); save(); },
  updateListino(id, item) {
    const row = byId(state.listino, id);
    if (!row) throw new Error("prezzo non trovato");
    Object.assign(row, checkedOrThrow(checkListino(item))); save();
  },
  deleteListino(id) { state.listino = state.listino.filter((r) => r.id !== id); save(); },
  getContatti: () => state.contatti,
  saveContatti(input) { state.contatti = checkedOrThrow(checkContacts(input)); save(); },
  getIcsToken: () => state.settings.ics_token,
  rotateIcsToken() { state.settings.ics_token = randomBytes(24).toString("hex"); save(); return state.settings.ics_token; },
  /** Everything she owns, for a backup she can keep. Mirrors a select * on each table. */
  exportAll() {
    const { owners, dogs, consents, visits, appointments, inbox, closures, availability, emails, listino, contatti } = state;
    return { exported_at: iso(Date.now()), owners, dogs, consents, visits, appointments, inbox, emails, closures, availability_settings: availability, listino, contatti };
  },
  addPaperConsent(dogId, signedName) {
    if (!byId(state.dogs, dogId)) throw new Error("cane non trovato");
    state.consents.push({ id: randomUUID(), dog_id: dogId, signed_name: signedName, text_version: "carta", source: "paper", signed_at: iso(Date.now()) }); save();
  },
};

/* -- the plug-in the demo server calls ------------------------------------- */

export function createBackend(kit) {
  const store = kit.createStore(kit.stateFile, seed, { reset: kit.reset });
  state = store.state;
  save = store.save;
  // A state file written before opening hours existed has neither key.
  state.availability = { ...structuredClone(DEFAULT_SETTINGS), ...state.availability };
  state.closures ??= [];
  state.emails ??= [];
  state.listino ??= demoPrices();
  state.contatti ??= { ...NO_CONTACTS };
  state.settings ??= { ics_token: randomBytes(24).toString("hex") }; // like the row the migrations insert
  save();

  async function acceptForm(req, res, kind, spec, okPath, failPath, extra, precheck) {
    let params;
    try { params = new URLSearchParams(await kit.readBody(req, MAX_BODY_BYTES)); } catch { return kit.redirect(res, failPath); }
    const verdict = validate((name) => params.get(name), spec, extra);
    if (verdict.result === "spam") return kit.redirect(res, okPath);
    if (verdict.result === "invalid") return kit.redirect(res, failPath);
    const elsewhere = precheck?.(verdict.values);
    if (elsewhere) return kit.redirect(res, elsewhere);
    state.inbox.push({ id: randomUUID(), kind, payload: verdict.values, handled: false, created_at: iso(Date.now()) });
    save();
    console.log(`  inbox ← ${kind}: ${verdict.values.cane ?? verdict.values.dog_name}`);
    kit.redirect(res, okPath);
  }

  return {
    async handle(req, res, url) {
      const path = url.pathname;
      if (req.method === "POST" && path === "/functions/v1/request") {
        await acceptForm(req, res, "booking", requestFields, "/grazie/", "/prenota/#errore", requestCheck, slotStillFree);
        return true;
      }
      if (req.method === "POST" && path === "/functions/v1/intake") {
        await acceptForm(req, res, "intake", intakeFields, "/grazie/", "/scheda/#errore", intakeCheck);
        return true;
      }
      if (req.method === "GET" && path === "/functions/v1/availability") {
        const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
        if (!isDate(from) || !isDate(to) || to < from) return kit.sendJson(res, 400, { error: "from/to must be YYYY-MM-DD, to >= from" }), true;
        if ((Date.parse(to) - Date.parse(from)) / day > 92) return kit.sendJson(res, 400, { error: "at most 92 days" }), true;
        const clean = (v) => (v ?? "").slice(0, 40);
        const { durationMin, days } = availabilityDays(from, to, { breedId: clean(url.searchParams.get("breed")) });
        const breeds = state.availability.breeds.map(({ id, name }) => ({ id, name })); // public: ids and names, not her minutes
        kit.sendJson(res, 200, { timezone: state.availability.timezone, durationMin, breeds, days });
        return true;
      }
      // What anon may read through Supabase's REST API, so a site build can be pointed at this server
      // (PUBLIC_SUPABASE_URL=http://localhost:<port>). The query string is ignored: same rows, same order.
      if (req.method === "GET" && path === "/rest/v1/listino") {
        kit.sendJson(res, 200, sortedPrices().filter((r) => r.visibile).map(({ id: _id, ...row }) => row));
        return true;
      }
      if (req.method === "GET" && path === "/rest/v1/contatti") return kit.sendJson(res, 200, [state.contatti]), true;
      if (req.method === "GET" && path === "/functions/v1/ics") {
        // Same contract as the edge function: 404 (not 401) for a wrong or missing token.
        const token = url.searchParams.get("token") ?? "";
        if (!token || token !== state.settings.ics_token) { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("Not found"); return true; }
        const since = new Date(Date.now() - 60 * day).toISOString();
        const rows = state.appointments.filter((a) => a.status !== "cancelled" && a.starts_at >= since).sort((a, b) => a.starts_at.localeCompare(b.starts_at))
          .map((a) => { const dog = byId(state.dogs, a.dog_id); return { ...a, dog_name: dog?.name ?? null, owner_name: ownerOf(dog)?.name ?? null }; });
        const body = buildFeed(rows, { calendarName: "BauBau Barber", productName: "BauBau Barber//Area Annina", host: "baubaubarber", timezone: state.availability.timezone });
        res.writeHead(200, { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300" });
        res.end(body);
        return true;
      }
      if (req.method === "POST" && path.startsWith("/__mock/rpc/")) {
        const name = path.slice("/__mock/rpc/".length);
        if (!Object.hasOwn(methods, name)) return kit.sendJson(res, 404, { error: `metodo sconosciuto: ${name}` }), true;
        let args = [];
        try { ({ args = [] } = JSON.parse((await kit.readBody(req, 200_000)) || "{}")); }
        catch { return kit.sendJson(res, 400, { error: "richiesta non valida" }), true; }
        try { kit.sendJson(res, 200, { result: methods[name](...args) ?? null }); }
        catch (e) { kit.sendJson(res, 400, { error: e.message }); }
        return true;
      }
      return false; // not ours: the demo server serves static files
    },
  };
}
