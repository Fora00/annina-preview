// POST { inbox_id, kind: "accepted"|"declined", appointment?: { startsAt, durationMin }, note? }
// → emails the client about what Annina decided, and records it in `emails`.
//
// Called by the signed-in app, never by the public: the caller's token is verified HERE and the
// address must be in `staff`. It is deliberately NOT callable for an open request: the email says
// what she decided, so the request must already be accepted/declined — a stranger cannot make the
// site mail an arbitrary address, and Annina cannot mail before she has answered.
//
// Idempotent: a second call for the same request and kind answers "already_sent" and sends nothing.
import { createClient } from "npm:@supabase/supabase-js@2";
import { composeEmail, resendPayload, type EmailKind } from "../_shared/email.ts";

const origin = Deno.env.get("APP_ORIGIN") || "*";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  Vary: "Origin",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "method not allowed" });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  /* who is calling? a signed-in user whose email is in `staff` */
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = token ? await db.auth.getUser(token) : { data: { user: null } };
  const email = auth.user?.email?.toLowerCase();
  if (!email) return json(401, { error: "Accesso scaduto: esci e rientra." });
  const { data: staff } = await db.from("staff").select("email").eq("email", email).maybeSingle();
  if (!staff) return json(403, { error: "Questo account non è autorizzato." });

  /* what is asked */
  let body: { inbox_id?: unknown; kind?: unknown; appointment?: { startsAt?: unknown; durationMin?: unknown } | null; note?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: "richiesta non valida" }); }
  const inboxId = String(body.inbox_id ?? "");
  const kind = body.kind as EmailKind;
  if (!UUID.test(inboxId) || (kind !== "accepted" && kind !== "declined")) return json(400, { error: "richiesta non valida" });
  const a = body.appointment;
  const appointment = a && typeof a.startsAt === "string" && !Number.isNaN(Date.parse(a.startsAt)) && Number.isInteger(a.durationMin) && (a.durationMin as number) >= 10 && (a.durationMin as number) <= 600
    ? { startsAt: new Date(a.startsAt).toISOString(), durationMin: a.durationMin as number } : null;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : null;

  const { data: row } = await db.from("inbox").select("id, kind, payload, created_at, handled, outcome").eq("id", inboxId).maybeSingle();
  if (!row) return json(404, { error: "Richiesta non trovata." });
  if (!row.handled || row.outcome !== kind) return json(409, { error: "Prima rispondi alla richiesta, poi si può avvisare il cliente." });

  const { data: already } = await db.from("emails").select("id").eq("inbox_id", inboxId).eq("kind", kind).eq("status", "sent").maybeSingle();
  if (already) return json(200, { status: "already_sent" });

  const { data: tz } = await db.from("availability_settings").select("data").maybeSingle();
  const composed = composeEmail({
    kind, inboxId, inboxKind: row.kind, payload: row.payload, createdAt: row.created_at,
    appointment: kind === "accepted" ? appointment : null, note: kind === "declined" ? note : null,
    studio: {
      name: Deno.env.get("STUDIO_NAME") || "BauBau Barber", timezone: (tz?.data as { timezone?: string } | null)?.timezone || "Europe/Rome",
      phone: Deno.env.get("STUDIO_PHONE") || undefined, address: Deno.env.get("STUDIO_ADDRESS") || undefined,
    },
  });
  if (!composed) return json(422, { status: "no_email", error: "Il cliente non ha lasciato un'email valida: scrivigli su WhatsApp." });

  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("MAIL_FROM");
  if (!key || !from) return json(503, { status: "not_configured", error: "L'invio delle email non è ancora attivo: scrivi al cliente su WhatsApp." });

  const record = { inbox_id: inboxId, kind, to_email: composed.to, subject: composed.subject, body_text: composed.text, has_calendar: composed.ics !== null,
    context: { appointment: kind === "accepted" ? appointment : null, note: kind === "declined" ? note : null } };
  // Two calls at once both pass the "already sent" check above. The key is the request plus a hash
  // of the exact message: the mail service sends one; a corrected retry is a different key.
  const mail = JSON.stringify(resendPayload(composed, { from, replyTo: Deno.env.get("MAIL_REPLY_TO") || undefined }));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(mail)));
  const idempotencyKey = `${inboxId}/${kind}/${Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("")}`;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: mail,
    });
    // The other call is still sending: it records the outcome, this one must not write "failed".
    if (res.status === 409) return json(409, { error: "Questa email è già in invio: ricarica tra un momento." });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(String(out?.message ?? `il servizio di posta ha risposto ${res.status}`));
    await db.from("emails").insert({ ...record, status: "sent", provider_id: out?.id ?? null });
    return json(200, { status: "sent", to: composed.to });
  } catch (e) {
    const message = (e instanceof Error ? e.message : "errore sconosciuto").slice(0, 500);
    await db.from("emails").insert({ ...record, status: "failed", error: message });
    return json(502, { status: "failed", error: `Email non inviata (${message}). Scrivi al cliente su WhatsApp.` });
  }
});
