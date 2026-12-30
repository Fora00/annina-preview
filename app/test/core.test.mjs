import { test } from "node:test";
import assert from "node:assert/strict";
import * as core from "../src/lib/core.ts";

const form = (over = {}, dog = {}) => ({ owner_name: "Ada Prova", owner_phone: "340 111 2222", owner_email: null, consent: true, signed_name: "Ada Prova", signature: "M1 1L90 90", consent_version: "v",
  dog: { name: "Birillo", species: "cane", breed: "Labrador", health_notes: "Pelle delicata", ...dog }, ...over });

test("a client's form makes owner, animal and signed consent", () => {
  const s = core.emptyState(), id = core.saveClientForm(s, form(), null), d = core.getDog(s, id);
  assert.equal(d.owner.phone, "340 111 2222"); assert.equal(d.dog.health_notes, "Pelle delicata");
  assert.deepEqual([d.consents.length, d.consents[0].source, d.consents[0].text_version], [1, "form", "v"]);
});
test("no consent, no signature or no phone: refused", () => {
  for (const over of [{ consent: false }, { signed_name: " " }, { signature: null }, { signature: "<svg>" }, { owner_phone: "" }]) assert.throws(() => core.saveClientForm(core.emptyState(), form(over), null));
});
test("the same phone (with or without +39) and name is the same animal; a second animal shares the owner", () => {
  const s = core.emptyState(), a = core.saveClientForm(s, form(), null);
  assert.equal(core.saveClientForm(s, form({ owner_phone: "+39 3401112222" }, { name: "birillo" }), null), a);
  assert.notEqual(core.saveClientForm(s, form({}, { name: "Luna" }), null), a);
  assert.deepEqual([s.owners.length, s.dogs.length], [1, 2]);
});
test("a form never overwrites what Annina wrote: empty fields are filled, differences go to the notes", () => {
  const s = core.emptyState();
  const id = core.createDog(s, { name: "Birillo", health_notes: "Soffio al cuore", notes: "Mio appunto" }, { name: "Ada", phone: "3401112222" }, null);
  core.saveClientForm(s, form(), id);
  const { dog, owner } = core.getDog(s, id);
  assert.equal(dog.breed, "Labrador"); assert.equal(dog.health_notes, "Soffio al cuore"); assert.equal(owner.name, "Ada");
  assert.match(dog.notes, /^Mio appunto\n.*nome del proprietario: Ada Prova.*salute: Pelle delicata/);
});
test("deleting an animal removes all of it, and the owner only with the last one", () => {
  const s = core.emptyState(), a = core.saveClientForm(s, form(), null), b = core.saveClientForm(s, form({}, { name: "Luna" }), null);
  core.createAppointment(s, a, "2027-01-12T09:00:00Z", 60, null); core.addVisit(s, a, { visited_on: "2027-01-12", service: null, products_used: null, notes: "x", price_eur: 40 });
  core.deleteDog(s, a); assert.deepEqual([s.owners.length, s.visits.length, s.appointments.length, s.consents.length], [1, 0, 0, 1]);
  core.deleteDog(s, b); assert.equal(s.owners.length, 0);
});
test("search by animal, owner and phone", () => {
  const s = core.emptyState(); core.saveClientForm(s, form(), null);
  for (const q of ["biri", "ada", "111 22", ""]) assert.equal(core.listDogs(s, q).length, 1, q);
  assert.equal(core.listDogs(s, "zzz").length, 0);
});
test("impossible values are refused", () => {
  const s = core.emptyState(), id = core.createDog(s, { name: "A" }, {}, null);
  assert.throws(() => core.saveDog(s, id, { birth_year: 1850 }, {})); assert.throws(() => core.saveDog(s, id, { weight_kg: 0 }, {}));
  assert.throws(() => core.createAppointment(s, id, "boh", 60, null)); assert.throws(() => core.createAppointment(s, id, "2027-01-12T09:00:00Z", 5, null));
  assert.throws(() => core.createDog(s, { name: "B" }, { phone: "1" }, null)); assert.throws(() => core.saveSettings(s, { ...s.settings, pin: "12" }));
});
test("her time for a breed, whatever the capitals", () => {
  const s = core.emptyState(); core.saveSettings(s, { ...s.settings, breeds: [{ name: "Shiba Inu", minutes: 120 }] });
  assert.equal(core.durationFor(s.settings, "shiba inu"), 120); assert.equal(core.durationFor(s.settings, "Altro"), 90);
});
test("a backup comes back identical; anything else is refused", () => {
  const s = core.emptyState(); core.saveClientForm(s, form(), null);
  assert.deepEqual(core.readBackup(JSON.stringify(s)), s);
  for (const bad of ["", "null", "[]", "{}", JSON.stringify({ ...s, version: 99 }), JSON.stringify({ ...s, dogs: null }), JSON.stringify({ ...s, dogs: [{}] })]) assert.throws(() => core.readBackup(bad), /./, bad.slice(0, 30));
});
