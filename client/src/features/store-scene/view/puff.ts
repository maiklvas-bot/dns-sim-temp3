/** Облака: волнистый край рисуется под размер текста, текст всегда внутри. */
import { h, svg, type Child } from "./dom";

function outline(w: number, height: number, seed: number, n0 = 2.5) {
  let a = w / 2 + 25, b = height / 2 + 11;
  while (Math.pow(w / 2 / a, n0) + Math.pow(height / 2 / b, n0) > 1) { a += 5; b += 1; }
  const pt = (t: number): [number, number] => {
    const c = Math.cos(t), s = Math.sin(t);
    return [Math.sign(c) * Math.pow(Math.abs(c), 2 / n0) * a, Math.sign(s) * Math.pow(Math.abs(s), 2 / n0) * b];
  };
  const N = 360, L = [0];
  let prev = pt(0);
  for (let n = 1; n <= N; n++) {
    const q = pt((n / N) * 2 * Math.PI);
    L.push(L[n - 1] + Math.hypot(q[0] - prev[0], q[1] - prev[1]));
    prev = q;
  }
  const k = Math.max(9, Math.round(L[N] / (34 + Math.min(16, height / 6)))), W: number[] = [];
  let r = seed || 7;
  for (let n = 0; n < k; n++) { r = (r * 73 + 41) % 997; W.push(0.78 + (0.5 * r) / 997); }
  const S = W.reduce((x, y) => x + y, 0);
  let u = 0, n = 0;
  const P = W.map((v) => {
    const g = (u / S) * L[N];
    u += v;
    while (L[n + 1] < g) n++;
    return pt(((n + (g - L[n]) / (L[n + 1] - L[n] || 1)) / N) * 2 * Math.PI);
  });
  const C = P.map((p, i) => Math.hypot(P[(i + 1) % k][0] - p[0], P[(i + 1) % k][1] - p[1]));
  const m = Math.max(...C) * 0.36 + 3, X = a + m, Y = b + m, f = (v: number) => v.toFixed(1);
  const d = `M${f(P[0][0] + X)} ${f(P[0][1] + Y)}` + P.map((_, i) => {
    const e = P[(i + 1) % k], rr = C[i] * 0.525;
    return `A${f(rr)} ${f(rr)} 0 0 1 ${f(e[0] + X)} ${f(e[1] + Y)}`;
  }).join("") + "Z";
  return { W: 2 * X, H: 2 * Y, d, m };
}

/** Реплика с хвостиком или мысль с кружками. */
export function puff(box: HTMLElement, content: Child[], mode: "say" | "think") {
  box.style.width = box.style.height = "";
  const text = h("span", { class: "tx" }, ...content);
  box.replaceChildren(text);
  const o = outline(text.offsetWidth, text.offsetHeight, (box.textContent?.length ?? 0) + 3), x = o.W / 2, H = o.H, y = H - o.m - 5;
  const tail = mode === "think"
    ? [svg("circle", { cx: x - 3, cy: H + 7, r: 8.5 }), svg("circle", { cx: x + 5, cy: H + 25, r: 5 })]
    : [svg("path", { d: `M${x - 13} ${y}Q${x - 7} ${H + 3} ${x - 3} ${H + 17}Q${x + 9} ${H + 5} ${x + 13} ${y}Z` })];
  box.style.width = `${o.W}px`;
  box.style.height = `${o.H}px`;
  box.prepend(svg("svg", { class: "pf", width: o.W, height: o.H, "aria-hidden": "true" }, ...tail, svg("path", { d: o.d })));
}

/** Облако в листе: ширина задана листом, поэтому край подгоняется под неё. */
export function puffSheet(box: HTMLElement) {
  const w = box.offsetWidth, height = box.offsetHeight;
  if (!w || box.querySelector(".pf")) return;
  const d = outline(w - 112, height - 68, 5, 5);
  box.prepend(svg("svg", { class: "pf", width: w, height, viewBox: `0 0 ${d.W} ${d.H}`, preserveAspectRatio: "none", "aria-hidden": "true" },
    svg("circle", { cx: -1, cy: d.H / 2 + 4, r: 6.5, "vector-effect": "non-scaling-stroke" }),
    svg("path", { d: d.d, "vector-effect": "non-scaling-stroke" })));
}
