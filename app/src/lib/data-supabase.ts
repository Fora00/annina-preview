import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { functionsBase, supabaseAnonKey } from "./env";
import { friendlyError } from "@factory/common/app";
import type { Data } from "./data";
import { dbMessage, likeTerm, REFUSED } from "./data-errors";
import { DEFAULT_SETTINGS, checkSettings } from "../../../backend/supabase/functions/_shared/availability.ts";
import { correctContacts } from "../../../backend/supabase/functions/_shared/client-contacts.ts";
import { checkContacts, checkListino, type Checked } from "../../../backend/supabase/functions/_shared/studio-info.ts";
import type {
  Appointment, AppointmentRow, AvailabilitySettings, ClosureRow, Consent, Contatti, Dog, DogDetail, DogRow, EmailRow, InboxRow, ListinoRow, MailResult, Owner, Visit,
} from "./types";

/** Supabase returns `{ error }` instead of throwing; pages expect a rejection. */
function ok<T>(result: { data: T; error: PostgrestError | null }): T {
  if (result.error) throw new Error(dbMessage(result.error.message));
  return result.data;
}

/** The same checks the mock and the tests use, before the database repeats them. */
function valid<T>(checked: Checked<T>): T {
  if (!checked.ok) throw new Error(checked.error);
  return checked.value;
}

/** PostgREST types a to-one embed as an array in some versions; accept both. */
const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export const supabaseData: Data = {
  async listAppointments(fromIso, toIso) {
    const rows = ok(
      await supabase
        .from("appointments")
        .select("*, dogs(name, owners(name, phone))")
        .neq("status", "cancelled")
        .gte("starts_at", fromIso)
        .lt("starts_at", toIso)
        .order("starts_at"),
    );
    return (rows ?? []).map((r): AppointmentRow => {
      type Own = { name: string; phone: string | null };
      const dog = one(r.dogs as { name: string; owners: Own | Own[] | null } | null);
      const owner = one(dog?.owners);
      const { dogs: _dogs, ...appointment } = r;
      return { ...(appointment as Appointment), dog_name: dog?.name ?? null, owner_name: owner?.name ?? null, owner_phone: owner?.phone ?? null };
    });
  },

  async createAppointment(dogId, startsAt, durationMin, notes) {
    const { data: dog } = await supabase.from("dogs").select("name").eq("id", dogId).single();
    ok(
      await supabase.from("appointments").insert({
        dog_id: dogId, title: dog?.name ?? "Appuntamento", starts_at: startsAt, duration_min: durationMin, notes,
      }),
    );
  },

  async rescheduleAppointment(id, startsAt, durationMin, notes) {
    // .select() so that "no row matched" (already done or cancelled elsewhere) is an error, not silence.
    const rows = ok(await supabase.from("appointments").update({ starts_at: startsAt, duration_min: durationMin, notes })
      .eq("id", id).eq("status", "confirmed").select("id"));
    if (!rows || rows.length === 0) throw new Error("appuntamento non trovato o già concluso");
  },

  async setAppointmentStatus(id, status) {
    ok(await supabase.from("appointments").update({ status }).eq("id", id));
  },

  async listInbox() {
    return (ok(await supabase.from("inbox").select("*").order("handled").order("created_at", { ascending: false }).limit(100)) ??
      []) as InboxRow[];
  },

  async countOpenInbox() {
    const { count, error } = await supabase.from("inbox").select("id", { count: "exact", head: true }).eq("handled", false);
    if (error) throw new Error(error.message);
    return count ?? 0;
  },

  async markInboxHandled(id) {
    ok(await supabase.from("inbox").update({ handled: true }).eq("id", id));
  },

  async correctInboxContacts(row, contacts) {
    const payload = correctContacts(row.kind, row.payload, contacts);
    // select(): a row hidden by RLS or gone is not an error for PostgREST, it is just zero rows.
    const saved = ok(await supabase.from("inbox").update({ payload }).eq("id", row.id).select("id"));
    if (!saved || saved.length === 0) throw new Error("Richiesta non trovata: ricarica la pagina.");
  },

  async declineRequest(inboxId, note) {
    ok(await supabase.rpc("decline_inbox", { p_inbox_id: inboxId, p_note: note }));
  },

  async sendConfirmation(inboxId, kind, appointment, note) {
    try {
      const { data: session } = await supabase.auth.getSession();
      const res = await fetch(`${functionsBase}/send-confirmation`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.session?.access_token ?? ""}`, apikey: supabaseAnonKey },
        body: JSON.stringify({ inbox_id: inboxId, kind, appointment, note }),
      });
      const body = (await res.json().catch(() => ({}))) as { status?: string; to?: string; error?: string };
      if (res.ok) return { status: (body.status as MailResult["status"]) ?? "sent", ...(body.to ? { to: body.to } : {}) };
      const known = ["no_email", "not_configured", "failed"] as const;
      const status = known.find((k) => k === body.status) ?? "failed";
      return { status, error: body.error ?? `Email non inviata (errore ${res.status}). Scrivi al cliente su WhatsApp.` };
    } catch (e) {
      return { status: "failed", error: `${friendlyError(e)} Scrivi al cliente su WhatsApp.` };
    }
  },

  async listEmails() {
    return (ok(await supabase.from("emails").select("*").order("created_at", { ascending: false }).limit(100)) ?? []) as EmailRow[];
  },

  async importBooking(inboxId, existingDogId, startsAt, durationMin) {
    return ok(
      await supabase.rpc("import_booking", {
        p_inbox_id: inboxId, p_dog_id: existingDogId, p_starts_at: startsAt, p_duration_min: durationMin,
      }),
    ) as string;
  },

  async importIntake(inboxId) {
    return ok(await supabase.rpc("import_intake", { p_inbox_id: inboxId })) as string;
  },

  async listDogs(query) {
    let q = supabase.from("dogs").select("id, name, breed, owners(name), consents(id), visits(visited_on)").order("name");
    const term = query.trim();
    if (term) q = q.ilike("name", likeTerm(term));
    return (ok(await q) ?? []).map((d): DogRow => {
      const visits = ((d.visits ?? []) as { visited_on: string }[]).map((v) => v.visited_on).sort();
      return {
        id: d.id, name: d.name, breed: d.breed,
        owner_name: one(d.owners as { name: string } | { name: string }[] | null)?.name ?? null,
        has_consent: ((d.consents ?? []) as unknown[]).length > 0,
        last_visit: visits.at(-1) ?? null,
      };
    });
  },

  async getDog(id): Promise<DogDetail | null> {
    const { data: dog, error } = await supabase.from("dogs").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!dog) return null;
    const [owner, consents, visits, appointments] = await Promise.all([
      dog.owner_id ? supabase.from("owners").select("*").eq("id", dog.owner_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      supabase.from("consents").select("*").eq("dog_id", id).order("signed_at", { ascending: false }),
      supabase.from("visits").select("*").eq("dog_id", id).order("visited_on", { ascending: false }),
      supabase.from("appointments").select("*").eq("dog_id", id).order("starts_at", { ascending: false }),
    ]);
    return {
      dog: dog as Dog,
      owner: ok(owner) as Owner | null,
      consents: (ok(consents) ?? []) as Consent[],
      visits: (ok(visits) ?? []) as Visit[],
      appointments: (ok(appointments) ?? []) as Appointment[],
    };
  },

  async saveDog(id, dogPatch, ownerPatch) {
    // A failed read must stop here: "no owner" by mistake would create a second one.
    const dog = ok(await supabase.from("dogs").select("owner_id").eq("id", id).maybeSingle());
    if (!dog) throw new Error("cane non trovato");
    if (!dog.owner_id && !ownerPatch.name && (ownerPatch.phone || ownerPatch.email)) throw new Error(REFUSED.ownerName);
    if (Object.keys(ownerPatch).length > 0) {
      if (dog.owner_id) {
        ok(await supabase.from("owners").update(ownerPatch).eq("id", dog.owner_id));
      } else if (ownerPatch.name) {
        const created = ok(await supabase.from("owners").insert(ownerPatch).select("id").single());
        if (!created) throw new Error("proprietario non creato");
        ok(await supabase.from("dogs").update({ owner_id: created.id }).eq("id", id));
      }
    }
    if (Object.keys(dogPatch).length > 0) ok(await supabase.from("dogs").update(dogPatch).eq("id", id));
  },

  async createDog(dog, owner, paperConsentSignedBy) {
    return ok(await supabase.rpc("create_dog", { p_dog: dog, p_owner: owner, p_paper_consent: paperConsentSignedBy })) as string;
  },

  async addVisit(dogId, visit) {
    ok(await supabase.from("visits").insert({ dog_id: dogId, ...visit }));
  },

  async getAvailabilitySettings() {
    const row = ok(await supabase.from("availability_settings").select("data").maybeSingle());
    if (!row) throw new Error("Orari non trovati nel database: applica le migrazioni (supabase db push).");
    // Rows saved before a setting existed lack it: fill from the defaults, as the edge function does.
    return { ...DEFAULT_SETTINGS, ...(row.data as Partial<AvailabilitySettings>) };
  },

  async saveAvailabilitySettings(settings) {
    // The same checks the mock and the tests use; the database stores whatever it is given.
    const checked = checkSettings(settings);
    if (!checked.ok) throw new Error(checked.error);
    ok(await supabase.from("availability_settings").update({ data: checked.value }).eq("id", true));
  },

  async listClosures() {
    return (ok(await supabase.from("closures").select("*").order("starts_on")) ?? []) as ClosureRow[];
  },

  async addClosure(startsOn, endsOn, note) {
    if (endsOn < startsOn) throw new Error("Controlla le date: la fine non può venire prima dell'inizio.");
    ok(await supabase.from("closures").insert({ starts_on: startsOn, ends_on: endsOn, note }));
  },

  async deleteClosure(id) {
    ok(await supabase.from("closures").delete().eq("id", id));
  },

  async listListino() {
    return (ok(await supabase.from("listino").select("*").order("ordine").order("taglia")) ?? []) as ListinoRow[];
  },

  async addListino(item) {
    ok(await supabase.from("listino").insert(valid(checkListino(item))));
  },

  async updateListino(id, item) {
    ok(await supabase.from("listino").update(valid(checkListino(item))).eq("id", id));
  },

  async deleteListino(id) {
    ok(await supabase.from("listino").delete().eq("id", id));
  },

  async getContatti() {
    const row = ok(await supabase.from("contatti").select("whatsapp, telefono, email, indirizzo, orari, maps, instagram").maybeSingle());
    if (!row) throw new Error("Contatti non trovati nel database: applica le migrazioni (supabase db push).");
    return row as Contatti;
  },

  async saveContatti(contacts) {
    ok(await supabase.from("contatti").update(valid(checkContacts(contacts))).eq("id", true));
  },

  async getIcsToken() {
    const row = ok(await supabase.from("settings").select("ics_token").maybeSingle());
    if (!row) throw new Error("Impostazioni non trovate nel database: applica le migrazioni (supabase db push).");
    return row.ics_token as string;
  },

  async rotateIcsToken() {
    return ok(await supabase.rpc("rotate_ics_token")) as string;
  },

  async exportAll() {
    const tables = ["owners", "dogs", "consents", "visits", "appointments", "inbox", "emails", "closures", "availability_settings", "listino", "contatti"] as const;
    const parts = await Promise.all(tables.map(async (t) => [t, ok(await supabase.from(t).select("*"))] as const));
    return { exported_at: new Date().toISOString(), ...Object.fromEntries(parts) };
  },

  async addPaperConsent(dogId, signedName) {
    ok(await supabase.from("consents").insert({ dog_id: dogId, signed_name: signedName, text_version: "carta", source: "paper" }));
  },
};
