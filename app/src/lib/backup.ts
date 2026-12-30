import { isIos, isStandalone } from "@factory/common/pwa-client";
import { slugify } from "./core";
import { data } from "./data";
import { el, href, localDay } from "./ui";

/** On the iPad through the share sheet (Salva su File, AirDrop, Mail, Stampa), elsewhere a download. False = she closed the sheet. */
async function hand(file: File): Promise<boolean> {
  if (isIos() && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if ((e as Error).name === "AbortError") return false; throw new Error("Non sono riuscita ad aprire la condivisione. Riprova."); }
    return true;
  }
  const a = el("a", { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}

/** The whole archive, as JSON: the only file the app can read back. */
export async function saveBackup(): Promise<boolean> {
  const all = await data.getAll();
  if (!(await hand(new File([JSON.stringify(all, null, 2)], `baubau-${localDay(new Date())}.json`, { type: "application/json" })))) return false;
  await data.markBackup(all.changes);
  return true;
}

/** One record, or all of them (no `id`), as a PDF to read, print or give to the client. */
export async function savePdf(id?: string): Promise<boolean> {
  const ids = id ? [id] : (await data.listDogs("")).map((d) => d.id);
  const records = (await Promise.all(ids.map((x) => data.getDog(x)))).filter((d) => d !== null);
  const { recordsPdf } = await import("./pdf");
  const name = id ? `scheda-${slugify(records[0]?.dog.name ?? "") || "animale"}` : `baubau-schede-${localDay(new Date())}`;
  return hand(new File([(await recordsPdf(records)) as BlobPart], `${name}.pdf`, { type: "application/pdf" }));
}

export async function backupStatus() {
  const { backup, changes, dogs } = await data.getAll();
  const behind = dogs.length > 0 && (!backup || backup.changes !== changes);
  const days = backup ? Math.floor((Date.now() - Date.parse(backup.at)) / 86_400_000) : null;
  return { at: backup?.at ?? null, behind, due: behind && (days === null || days >= 7) };
}

/** What Oggi must say before anything else: wrong place to write, or a copy long overdue. */
export async function warnings(): Promise<HTMLElement | null> {
  const link = (text: string) => el("a", { class: "btn secondary", href: href("/impostazioni/"), style: "margin-top:.75rem" }, text);
  // On iPadOS the installed app and Safari keep separate archives: what is written here would not be there.
  if (isIos() && !isStandalone()) return el("div", { class: "card warn" }, el("strong", {}, "Prima installa l'app sull'iPad. "), "I dati scritti qui in Safari non passano all'app installata. Tocca Condividi e scegli «Aggiungi a Home», poi apri BauBau dalla schermata Home.");
  if ((await backupStatus()).due) return el("div", { class: "card warn" }, el("strong", {}, "È ora di fare una copia di sicurezza. "), "Le schede sono solo su questo iPad: se si rompe o si perde, resta quello che hai copiato.", el("div", {}, link("Fai la copia")));
  return null;
}
