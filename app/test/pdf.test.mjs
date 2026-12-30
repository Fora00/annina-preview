import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import * as core from "../src/lib/core.ts";
import { recordsPdf } from "../src/lib/pdf.ts";

test("accents, emoji, endless words and long notes all make a valid PDF", async () => {
  const s = core.emptyState();
  const id = core.createDog(s, { name: "Birillò 🐶 žluťoučký", health_notes: "Perché così è più • «ok» €\tù\r\n".repeat(200), notes: "x".repeat(3000) }, { name: "Ada", phone: "340" }, "Ada");
  core.addVisit(s, id, { visited_on: "2027-01-12", service: "Bagno", products_used: null, notes: null, price_eur: 42.5 });
  core.createDog(s, { name: "Luna" }, {}, null);
  s.consents[0].signature = `M10 10${"L300 150L20 40".repeat(200)}M5 5L9 9`;
  s.consents.push({ ...s.consents[0], id: "x", signature: "rotto" });
  const pdf = await PDFDocument.load(await recordsPdf(s.dogs.map((d) => core.getDog(s, d.id))));
  assert.ok(pdf.getPageCount() > 5);
  assert.equal((await PDFDocument.load(await recordsPdf([]))).getPageCount(), 1);
});
