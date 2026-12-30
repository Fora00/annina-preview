/** The one door to the data, for every page. Everything stays on this iPad: no server, no account. */
import * as core from "./core.ts";
import { onceInFlight } from "./data-once.ts";
import { read, replace, undoRestore, write } from "./store.ts";
import type { Appointment, ClientForm, DogPatch, OwnerPatch, Settings, State, VisitInput } from "./types.ts";

export const data = onceInFlight({
  /** Appointments (not cancelled) starting in [fromIso, toIso). */
  listAppointments: (from: string, to: string) => read((s) => core.listAppointments(s, from, to)),
  createAppointment: (dogId: string, startsAt: string, minutes: number, notes: string | null) => write((s) => core.createAppointment(s, dogId, startsAt, minutes, notes)),
  rescheduleAppointment: (id: string, startsAt: string, minutes: number, notes: string | null) => write((s) => core.rescheduleAppointment(s, id, startsAt, minutes, notes)),
  setAppointmentStatus: (id: string, status: Appointment["status"]) => write((s) => core.setAppointmentStatus(s, id, status)),
  listDogs: (query: string) => read((s) => core.listDogs(s, query)),
  getDog: (id: string) => read((s) => core.getDog(s, id)),
  createDog: (dog: DogPatch, owner: OwnerPatch, paper: string | null) => write((s) => core.createDog(s, dog, owner, paper)),
  saveDog: (id: string, dog: DogPatch, owner: OwnerPatch) => write((s) => core.saveDog(s, id, dog, owner)),
  deleteDog: (id: string) => write((s) => core.deleteDog(s, id)),
  addVisit: (dogId: string, visit: VisitInput) => write((s) => core.addVisit(s, dogId, visit)),
  addPaperConsent: (dogId: string, name: string) => write((s) => core.addPaperConsent(s, dogId, name)),
  saveClientForm: (form: ClientForm, dogId: string | null) => write((s) => core.saveClientForm(s, form, dogId)),
  getSettings: () => read((s) => s.settings),
  saveSettings: (settings: Settings) => write((s) => core.saveSettings(s, settings)),
  getAll: () => read((s) => s),
  /** Call once the file has really left the app; `changes` is the count inside that file. */
  markBackup: (changes: number) => write((s) => { s.changes -= 1; s.backup = { at: new Date().toISOString(), changes }; }),
  updateFromBackup: (state: State) => replace(state),
  undoRestore,
});
