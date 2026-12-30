/** A finger signature, kept as an SVG path in a 600×200 box: small, sharp at any size, the same on screen and in the PDF. */
export const SIGN_W = 600, SIGN_H = 200;
/** Only what the pad itself writes: anything else (a damaged backup) is not drawn. */
export const isSignature = (p: unknown): p is string => typeof p === "string" && /^(M\d+ \d+(L\d+ \d+)*)+$/.test(p);

const NS = "http://www.w3.org/2000/svg";
export function signatureSvg(path: string, label: string): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg"), line = document.createElementNS(NS, "path");
  svg.setAttribute("viewBox", `0 0 ${SIGN_W} ${SIGN_H}`); svg.setAttribute("class", "signature"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label);
  if (isSignature(path)) line.setAttribute("d", path);
  svg.append(line);
  return svg;
}

/** Turns an empty <svg><path/></svg> into a pad. `value()` is null until there is more than a stray touch. */
export function signaturePad(svg: SVGSVGElement) {
  const line = svg.querySelector("path")!;
  let path = "", length = 0, last: [number, number] | null = null, pen: number | null = null;
  const at = (ev: PointerEvent): [number, number] => {
    const b = svg.getBoundingClientRect(), fit = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)));
    return [fit(((ev.clientX - b.left) / b.width) * SIGN_W, SIGN_W), fit(((ev.clientY - b.top) / b.height) * SIGN_H, SIGN_H)];
  };
  const draw = () => line.setAttribute("d", path);
  svg.addEventListener("pointerdown", (ev) => {
    if (pen !== null) return; // a palm resting on the glass is not a second pen
    ev.preventDefault(); pen = ev.pointerId; svg.setPointerCapture(pen);
    last = at(ev); path += `M${last[0]} ${last[1]}`; draw();
  });
  svg.addEventListener("pointermove", (ev) => {
    if (ev.pointerId !== pen || !last) return;
    const p = at(ev), step = Math.hypot(p[0] - last[0], p[1] - last[1]);
    if (step < 3) return;
    length += step; last = p; path += `L${p[0]} ${p[1]}`; draw();
  });
  for (const end of ["pointerup", "pointercancel"] as const) svg.addEventListener(end, (ev) => { if (ev.pointerId === pen) { pen = null; last = null; } });
  return { value: () => (length >= 80 ? path : null), clear: () => { path = ""; length = 0; last = null; draw(); } };
}
