// A client fills in the form on Annina's iPad: it is stored, and they can reach nothing else.
import { appTest } from "./lib/app.mjs";
await appTest(4410, async ({ B, check, page, go, at, see, set, press, client, code, text, path }) => {
  await go("/cliente/"); await see("Prima volta: scegli un codice");
  await set("#new-pin", "4321"); await press("Salva e continua");
  await page.waitForSelector("#client:not([hidden])");
  await press("Ho finito"); check("an empty form is not sent", await page.$eval("#thanks", (e) => e.hidden));
  await set("#owner_name", "Ada Prova"); await set("#health_notes", "Pelle delicata"); await page.reload();
  await page.waitForSelector("#client:not([hidden])");
  check("a reload keeps what was written", await page.$eval("#health_notes", (e) => e.value) === "Pelle delicata");
  for (const [k, v] of Object.entries({ owner_phone: "340 111 2222", name: "Birillo" })) await set(`#${k}`, v);
  await page.click("#consent"); await press("Ho finito"); await see("Manca la firma"); check("no signature, no record", true); await page.click("#consent");
  check("the notice for old animals is not there for the others", await page.$eval("#old", (e) => e.hidden));
  await client("Birillo", { breed: "Labrador", birth_year: String(new Date().getFullYear() - 13) });
  check("after sending, nothing of it is left on screen", await page.$eval("#owner_name", (e) => e.value) === "" && !(await text()).includes("Birillo"));
  for (const p of ["/", "/cani/", "/calendario/", "/impostazioni/", "/tempi/", "/cani/nuovo/", "/appuntamenti/nuovo/"]) { await go(p).catch(() => {}); await at("/cliente/"); }
  check("every other page sends back here", path() === "/app/cliente/");
  await page.goBack().catch(() => {}); await at("/cliente/"); check("so does the Back button", true);
  await page.waitForSelector("#client:not([hidden])"); await press("Annina"); await code("0000"); await see("Codice sbagliato");
  check("a wrong code opens nothing", path() === "/app/cliente/");
  await client("Luna"); await code("4321"); await at("/cani/scheda/"); await see("Ada Prova");
  check("the right code opens the new record", (await text()).includes("Luna"));
  await go("/cani/"); await page.waitForFunction(() => document.querySelectorAll("#dogs li").length === 2);
  check("both animals are there, consent signed", !(await text()).includes("senza consenso"));
  await press("Birillo"); await at("/cani/scheda/"); await see("Birillo"); await page.waitForSelector("main .signature path[d^=M]");
  const kept = await page.evaluate(() => new Promise((r) => { const q = indexedDB.open("baubau-barber"); q.onsuccess = () => { const g = q.result.transaction("kv").objectStore("kv").get("state"); g.onsuccess = () => r(g.result.consents.map((c) => c.text_version.includes("anziano"))); }; }));
  check("the signature is on the record, with the old-age notice only for the old one", JSON.stringify(kept) === "[true,false]", JSON.stringify(kept));
  for (const width of [390, 820, 1180]) { await page.setViewport({ width, height: 1000 }); for (const p of ["/", "/calendario/", "/calendario/?v=mese", "/cani/", "/tempi/", "/impostazioni/", "/cani/nuovo/", "/appuntamenti/nuovo/", "/cliente/"]) {
    await go(p); if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) check(`no overflow at ${width} on ${p}`, false); 
    if (p === "/cliente/") { await page.waitForSelector("#client:not([hidden])"); await press("Annina"); await code("4321"); await at("/"); } } }
  check("no page is wider than the screen", true);
});
