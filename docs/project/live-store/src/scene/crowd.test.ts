import { strict as a } from "node:assert";
import { NavGrid, seeded, type Box } from "./crowd";
import DATA from "./scene.json";
import { DEPT as D, DOOR } from "./dept";
const g = new NavGrid(DATA.occ as unknown as Box[]), P: [string, number[]][] = [["вход", DOOR]];
for (const k in D) { D[k].spots.forEach((s, i) => P.push([k + i, s])); P.push([k + " сотрудник", D[k].staff]); if (D[k].staff2) P.push([k + " сотрудник 2", D[k].staff2!]); }
let far = 0; for (const [n, [x, z]] of P) { const [u, w] = g.nearest(x, z), d = Math.hypot(u - x, w - z); if (d > 0.35) { far++; console.log("точка занята мебелью:", n, "сдвиг", d.toFixed(2)); } }
let bad = 0, cross = 0, n = 0; for (const [, p] of P) for (const [nm, q] of P) if (p !== q) { n++; const s = g.nearest(p[0], p[1]), r = g.route(s[0], s[1], q[0], q[1]); if (!r.length) { bad++; continue; } let [x, z] = s; for (const [u, w] of r) { const m = Math.ceil(Math.hypot(u - x, w - z) / 0.05); for (let i = 1; i <= m; i++) if (!g.isFree(x + ((u - x) * i) / m, z + ((w - z) * i) / m)) { cross++; break; } x = u; z = w; } const e = g.nearest(q[0], q[1]); a.ok(Math.hypot(x - e[0], z - e[1]) < 0.01, nm); }
const s1 = seeded("смена 17"), s2 = seeded("смена 17"), s3 = seeded("смена 18"), A = [s1(), s1(), s1()], B = [s2(), s2(), s2()];
a.deepEqual(A, B); a.notEqual(A[0], s3()); console.log({ путей: n, безДороги: bad, сквозьМебель: cross, точекВМебели: far }); a.equal(bad, 0); a.equal(cross, 0);
