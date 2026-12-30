/**
 * Records as a PDF, made on the iPad (no print dialog, no network). Loaded only when asked for.
 * Text only, in the PDF's own Helvetica: it has every Italian letter; anything else (emoji) is left out.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { isSignature } from "./signature.ts";
import type { DogDetail } from "./types.ts";

const W = 595, H = 842, M = 50, INK = rgb(0.05, 0.14, 0.18), MUTED = rgb(0.35, 0.45, 0.5);
const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });

export async function recordsPdf(records: DogDetail[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(records.length === 1 ? `Scheda di ${records[0]!.dog.name}` : "Schede BauBau Barber"); pdf.setLanguage("it");
  const plain = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const known = new Set(plain.getCharacterSet());
  const safe = (t: string) => [...t.replace(/\t/g, " ")].filter((c) => c === "\n" || known.has(c.codePointAt(0)!)).join("");
  let page = pdf.addPage([W, H]), y = H - M;

  function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const fits = (t: string) => font.widthOfTextAtSize(t, size) <= width;
    return safe(text).split("\n").flatMap((line) => {
      const out: string[] = []; let now = "";
      for (let word of line.split(" ")) {
        if (now && fits(`${now} ${word}`)) { now += ` ${word}`; continue; }
        if (now) out.push(now);
        while (!fits(word)) { let n = word.length - 1; while (n > 1 && !fits(word.slice(0, n))) n--; out.push(word.slice(0, n)); word = word.slice(n); }
        now = word;
      }
      return [...out, now];
    });
  }
  function write(text: string, { font = plain, size = 11, color = INK, x = M, gap = 0 } = {}) {
    for (const line of wrap(text, font, size, W - M - x)) {
      if (y - size < M) { page = pdf.addPage([W, H]); y = H - M; }
      y -= size * 1.4;
      page.drawText(line, { x, y, size, font, color });
    }
    y -= gap;
  }
  const title = (t: string) => { if (y < M + 70) { page = pdf.addPage([W, H]); y = H - M; } y -= 10; write(t, { font: bold, size: 13, gap: 3 }); };
  const row = (label: string, value: string | number | null | undefined) => {
    if (value == null || value === "") return;
    write(label, { size: 9, color: MUTED }); write(String(value), { gap: 4 });
  };

  if (records.length === 0) write("Nessuna scheda.");
  records.forEach(({ dog, owner, consents, visits, appointments }, i) => {
    if (i > 0) { page = pdf.addPage([W, H]); y = H - M; }
    write("BauBau Barber", { size: 9, color: MUTED }); write(dog.name, { font: bold, size: 22, gap: 4 });
    row("Animale", [dog.species === "gatto" ? "Gatto" : "Cane", dog.breed, dog.birth_year && `nato nel ${dog.birth_year}`, dog.weight_kg && `${String(dog.weight_kg).replace(".", ",")} kg`].filter(Boolean).join(", "));
    row("Pelo", dog.coat); row("Proprietario", [owner?.name, owner?.phone, owner?.email].filter(Boolean).join(" · "));
    if (dog.health_notes || dog.allergies || dog.behaviour) title("Salute e carattere");
    row("Salute", dog.health_notes); row("Allergie", dog.allergies); row("Carattere", dog.behaviour);
    if (dog.products || dog.notes || dog.frequency) title("Prodotti e note");
    row("Prodotti che funzionano", dog.products); row("Note", dog.notes); row("Ogni quanto deve tornare", dog.frequency);
    title("Visite");
    if (visits.length === 0) write("Nessuna visita registrata.", { color: MUTED });
    for (const v of visits) row([day(v.visited_on), v.service, v.price_eur != null && `${String(v.price_eur).replace(".", ",")} €`].filter(Boolean).join(" · "), [v.notes, v.products_used && `Prodotti: ${v.products_used}`].filter(Boolean).join("\n") || "Senza note");
    const next = appointments.filter((a) => a.status === "confirmed" && Date.parse(a.starts_at) > Date.now()).reverse();
    if (next.length) title("Prossimi appuntamenti");
    for (const a of next) write(`${day(a.starts_at)}, ore ${time(a.starts_at)}${a.notes ? ` · ${a.notes}` : ""}`);
    title("Consenso");
    if (consents.length === 0) write("Nessun consenso firmato.", { color: MUTED });
    for (const c of consents) {
      write(`${c.signed_name}, ${day(c.signed_at)} (${c.source === "paper" ? "su carta" : `sull'iPad, testo ${c.text_version}`})`);
      if (!isSignature(c.signature)) continue;
      if (y < M + 70) { page = pdf.addPage([W, H]); y = H - M; }
      page.drawSvgPath(c.signature, { x: M, y: y - 4, scale: 0.3, borderColor: INK, borderWidth: 3 });
      y -= 70;
    }
  });
  const pages = pdf.getPages();
  pages.forEach((p, i) => p.drawText(`${day(new Date().toISOString())} · pagina ${i + 1} di ${pages.length}`, { x: M, y: 28, size: 8, font: plain, color: MUTED }));
  return pdf.save();
}
