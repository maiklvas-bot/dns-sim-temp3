import { strict as a } from "node:assert";
import { NavGrid, seeded, type Box } from "./crowd";
import DATA from "./scene.json";
const D: Record<string, { spots: number[][]; staff: number[]; staff2?: number[] }> = {
  tv: { spots: [[-11.6, -5.3], [-9.2, -5.0], [-8.4, -5.3], [-5.2, -5.9]], staff: [-4.9, -4.7] }, pc: { spots: [[-2.4, -3.4], [-0.8, -3.4], [1, -3.4], [2.8, -3.4]], staff: [-3.9, -4.6] },
  big: { spots: [[5.4, -5.1], [7, -5.0], [8.8, -5.1], [10.6, -5.0]], staff: [4.1, -5.0] }, ph: { spots: [[-10.4, 3.1], [-8.9, 3.1], [-6.8, 3.1], [-9.6, -0.8], [-7.4, -0.8]], staff: [-4.7, 1.3] },
  acc: { spots: [[-2.2, 0.4], [-2.2, 2.4], [2.7, 0.4], [2.7, 2.4], [0.4, 4.2]], staff: [0.25, -1.1] }, cash: { spots: [[7.4, 2.2], [6.6, 2.75], [5.7, 3.1], [4.8, 3.5], [4.0, 4.0], [3.2, 4.5], [2.5, 5.1]], staff: [7.4, 0], staff2: [9.8, 0] },
  out: { spots: [[6.5, 5.7], [6.4, 6.8], [5.5, 7.5]], staff: [8.5, 6.2] }, wh: { spots: [[14, 4]], staff: [15.6, 1.4] } };
const g = new NavGrid(DATA.occ as unknown as Box[]), P: [string, number[]][] = [["вход", [-8.2, 7.9]]];
for (const k in D) { D[k].spots.forEach((s, i) => P.push([k + i, s])); P.push([k + " сотрудник", D[k].staff]); if (D[k].staff2) P.push([k + " сотрудник 2", D[k].staff2!]); }
let far = 0; for (const [n, [x, z]] of P) { const [u, w] = g.nearest(x, z), d = Math.hypot(u - x, w - z); if (d > 0.35) { far++; console.log("точка занята мебелью:", n, "сдвиг", d.toFixed(2)); } }
let bad = 0, cross = 0, n = 0; for (const [, p] of P) for (const [nm, q] of P) if (p !== q) { n++; const s = g.nearest(p[0], p[1]), r = g.route(s[0], s[1], q[0], q[1]); if (!r.length) { bad++; continue; } let [x, z] = s; for (const [u, w] of r) { const m = Math.ceil(Math.hypot(u - x, w - z) / 0.05); for (let i = 1; i <= m; i++) if (!g.isFree(x + ((u - x) * i) / m, z + ((w - z) * i) / m)) { cross++; break; } x = u; z = w; } const e = g.nearest(q[0], q[1]); a.ok(Math.hypot(x - e[0], z - e[1]) < 0.01, nm); }
const s1 = seeded("смена 17"), s2 = seeded("смена 17"), s3 = seeded("смена 18"), A = [s1(), s1(), s1()], B = [s2(), s2(), s2()];
a.deepEqual(A, B); a.notEqual(A[0], s3()); console.log({ путей: n, безДороги: bad, сквозьМебель: cross, точекВМебели: far }); a.equal(bad, 0); a.equal(cross, 0);
