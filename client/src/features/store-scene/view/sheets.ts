/** Листы отдела и сотрудника. */
import { DEPT, type DeptId } from "../scene/dept";
import { DEPT_IDS, JB, NA, SELL, crew, type JobKind } from "../sim/context";
import type { HallSim } from "../sim/hall-sim";
import { cloudLine, deptNumbers, problem, staffStatus, workerLine, type Line } from "../sim/report";
import { h, icon, named, nameClass, type Child } from "./dom";

export type SheetData = { sim: HallSim; dep: DeptId; worker: number | null; minutesPerSecond: number; portraits: Map<string, string>; disabled: boolean };

const cloud = (line: Line, portraits: Map<string, string>) => {
  const url = portraits.get(line.who.n);
  return h("div", { class: "cloud" },
    url ? h("img", { class: `av port ${nameClass(line.who.n)}`, src: url, alt: "" }) : h("span", { class: `av nm ${nameClass(line.who.n)}`, "aria-hidden": "true" }, line.who.n[0]),
    h("div", {}, h("small", {}, h("b", {}, named(line.who.n)), `, ${line.where}`), h("p", {}, line.text)));
};
const head = (title: Child) =>
  h("div", { class: "row" }, h("h2", { class: "sp" }, title),
    h("button", { type: "button", class: "ib", "data-act": "close", "aria-label": "Ко всему залу" }, icon("x")));
const choice = (act: string, disabled: boolean, title: Child[], text: string) =>
  h("button", { type: "button", "data-act": act, disabled }, h("b", {}, ...title), h("small", {}, text));

/** Ключ: пока он не изменился, лист не перерисовывается. */
export function sheetKey(d: SheetData): string {
  const s = d.sim.s;
  const who = d.worker != null ? s.staff[d.worker] : null;
  const line = who ? workerLine(who) : cloudLine(s, d.dep);
  return JSON.stringify([
    d.dep, d.worker, d.disabled, line && [line.who.n, line.where, line.text, d.portraits.get(line.who.n)],
    who ? DEPT_IDS.map((k) => problem(s, k)) : [problem(s, d.dep), deptNumbers(s, d.dep, d.minutesPerSecond), s.staff.map((q) => [q.off, q.hold, staffStatus(q, d.dep)]), crew(s, d.dep).filter((q) => q.idle).map((q) => q.n), s.me.at],
    who && [who.off, who.hold, who.at],
  ]);
}

export function sheet(d: SheetData): Child[] {
  const s = d.sim.s;
  if (d.worker != null) {
    const who = s.staff[d.worker];
    const off = d.disabled || !!who.off || !!who.hold;
    const others = DEPT_IDS.filter((k) => k !== who.at).map((k) => [k, ...problem(s, k)] as const).sort((a, b) => b[1] - a[1]);
    return [
      head(named(who.n)),
      cloud(workerLine(who), d.portraits),
      h("h3", {}, "Дать дело"),
      h("div", { class: "cw" }, ...(Object.keys(JB) as JobKind[]).filter((k) => k !== "price" || (who.at && SELL.includes(who.at))).map((k) => choice(`job:${k}`, off, [JB[k][0]], JB[k][1]))),
      h("h3", {}, "Отправить в отдел"),
      h("div", { class: "cw" }, ...others.map(([k, level, text]) => choice(`send:${k}`, off, [h("i", { class: `d${level}` }), DEPT[k].n], text))),
    ];
  }
  const k = d.dep, [level, text] = problem(s, k), line = cloudLine(s, k), me = s.me.at;
  return [
    head(DEPT[k].n),
    line && cloud(line, d.portraits),
    h("div", { class: `stt s${level}` }, h("i", { class: `d${level}` }), h("b", {}, text)),
    ...crew(s, k).filter((q) => q.idle).map((q) => h("button", { type: "button", class: "b", "data-act": `worker:${s.staff.indexOf(q)}`, disabled: d.disabled }, `Найти ${NA[q.n]} дело`)),
    h("div", { class: "dn" }, ...deptNumbers(s, k, d.minutesPerSecond).map(([n, label]) => h("span", {}, h("b", { class: "n" }, String(n)), h("small", {}, label)))),
    h("h3", {}, "Кого поставить сюда"),
    h("div", { class: "cw" },
      ...s.staff.map((q, n) => choice(`put:${n}`, d.disabled || q.at === k || !!q.off || !!q.hold, [named(q.n)], staffStatus(q, k))),
      choice("put:me", d.disabled || me === k || k === "cash" || k === "wh", ["Подойду сам"], me === k ? "ты здесь" : k === "cash" || k === "wh" ? "не твоя задача" : "до первого клиента")),
  ];
}
