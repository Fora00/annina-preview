/**
 * The one door to the data. Pages call these methods and never know whether the
 * answer comes from the local mock server or from Supabase — which is what lets
 * the app be built and tried before the real project exists, and connected
 * later by changing `PUBLIC_DATA_MODE` and nothing else.
 *
 * The two implementations must stay behaviourally identical: data-mock.ts talks
 * to backend/mock/backend.mjs, data-supabase.ts to the tables and the SQL
 * functions in backend/supabase/migrations/. When you add a method, add it to all three.
 */
import type {
  AppointmentRow, AvailabilitySettings, ClosureRow, Contatti, DogDetail, DogPatch, DogRow, EmailRow, InboxRow, ListinoInput, ListinoRow, MailAppointment, MailResult, OwnerPatch, VisitInput,
} from "./types";
import type { ClientContacts } from "../../../backend/supabase/functions/_shared/client-contacts.ts";
import { mode } from "./env";
import { mockData } from "./data-mock";
import { supabaseData } from "./data-supabase";
import { onceInFlight } from "./data-once";

export interface Data {
  /** Appointments (not cancelled) starting in [fromIso, toIso). */
  listAppointments(fromIso: string, toIso: string): Promise<AppointmentRow[]>;
  createAppointment(dogId: string, startsAtIso: string, durationMin: number, notes: string | null): Promise<void>;
  setAppointmentStatus(id: string, status: "confirmed" | "done" | "cancelled"): Promise<void>;
  /** Move a confirmed appointment (time, length, note). Rejects if it is already done or cancelled. */
  rescheduleAppointment(id: string, startsAtIso: string, durationMin: number, notes: string | null): Promise<void>;

  listInbox(): Promise<InboxRow[]>;
  countOpenInbox(): Promise<number>;
  markInboxHandled(id: string): Promise<void>;
  /** Correct the phone or email the client typed wrong. Rejects with an Italian message (correctContacts). */
  correctInboxContacts(row: InboxRow, contacts: ClientContacts): Promise<void>;
  /** Refuse a request. Frees the time it was holding; the note is kept with it. Rejects if it was already answered. */
  declineRequest(inboxId: string, note: string | null): Promise<void>;
  /**
   * Tell the client what she decided (after she accepted or declined). NEVER rejects for an expected outcome:
   * it returns a status ("no_email", "not_configured", "failed"…) so that a mail problem can never undo or
   * hide her decision. Sending twice for the same request and kind sends once.
   */
  sendConfirmation(inboxId: string, kind: "accepted" | "declined", appointment: MailAppointment | null, note: string | null): Promise<MailResult>;
  /** The outbox, newest first. */
  listEmails(): Promise<EmailRow[]>;
  /** Existing dog → reused; otherwise owner + dog are created. Returns the dog id. */
  importBooking(inboxId: string, existingDogId: string | null, startsAtIso: string | null, durationMin: number): Promise<string>;
  /** Owner + dog + consent from a signed form. Returns the dog id. */
  importIntake(inboxId: string): Promise<string>;

  listDogs(query: string): Promise<DogRow[]>;
  getDog(id: string): Promise<DogDetail | null>;
  saveDog(id: string, dog: DogPatch, owner: OwnerPatch): Promise<void>;
  /** A dog added by hand: owner + dog (+ a consent signed on paper) in one go. Returns the dog id. Rejects with an Italian message. */
  createDog(dog: DogPatch, owner: OwnerPatch, paperConsentSignedBy: string | null): Promise<string>;
  addVisit(dogId: string, visit: VisitInput): Promise<void>;
  /** Opening hours and booking rules; what the public calendar is computed from. */
  getAvailabilitySettings(): Promise<AvailabilitySettings>;
  /** Rejects with an Italian message if the settings are invalid (checkSettings). */
  saveAvailabilitySettings(settings: AvailabilitySettings): Promise<void>;
  listClosures(): Promise<ClosureRow[]>;
  addClosure(startsOn: string, endsOn: string, note: string | null): Promise<void>;
  deleteClosure(id: string): Promise<void>;
  /** Prices on the public site, in her order. The site reads the visible ones when it is built (every night). */
  listListino(): Promise<ListinoRow[]>;
  /** Add and update reject with an Italian message if the row is invalid (checkListino). */
  addListino(item: ListinoInput): Promise<void>;
  updateListino(id: string, item: ListinoInput): Promise<void>;
  deleteListino(id: string): Promise<void>;
  /** Contacts on the public site; null = not shown. */
  getContatti(): Promise<Contatti>;
  /** Normalises what she typed; rejects with an Italian message if a field is invalid (checkContacts). */
  saveContatti(contacts: Contatti): Promise<void>;
  /** The secret in the calendar-feed link. Treat it like a password. */
  getIcsToken(): Promise<string>;
  /** Replace the token (the old link stops working). Returns the new one. */
  rotateIcsToken(): Promise<string>;
  /** Everything she owns, as one object she can save as a backup. */
  exportAll(): Promise<Record<string, unknown>>;
  /** A consent signed on paper at the desk. Form consents come from importIntake. */
  addPaperConsent(dogId: string, signedName: string): Promise<void>;
}

export const data: Data = onceInFlight<Data>(mode === "supabase" ? supabaseData : mockData);
