/** Что происходит в отделе словами: метки, реплики сотрудников и цифры листа. */
import { DEPT, type DeptId } from "../scene/dept";
import { JB, PLC, crew, fem, lostOrder, need, queue, type HallState, type Staff } from "./context";

export type Level = 0 | 1 | 2;

export function problem(s: HallState, k: DeptId): [Level, string] {
  const waiting = need(s, k).length, cr = crew(s, k);
  if (k === "cash") {
    const q = queue(s).length;
    if (q > 3) return [2, `Очередь ${q}, ${cr.length > 1 ? "две кассы" : cr.length ? "одна касса" : "касса пустая"}`];
    if (q && !cr.length) return [2, "На кассе никого"];
    if (q > 2) return [1, `В очереди ${q}`];
    return q ? [0, `В очереди ${q}, справляются`] : [0, "Очереди нет"];
  }
  if (k === "out") {
    const q = s.customers.filter((c) => c.st === "pick" || c.st === "pick0").length;
    if (lostOrder(s))
      return s.staff.some((p) => p.f && p.f.k < 10 && p.n !== "Артём") ? [1, "Ищут потерянный заказ"] : [2, "Не могут найти заказ"];
    if (q && !cr.length && s.me.at !== "out") return [2, "Ждут, а на выдаче никого"];
    return q > 1 ? [1, `Ждут ${q}`] : [0, "Спокойно"];
  }
  if (k === "wh") return s.t - s.foundAt < 30 ? [0, "Заказ нашёлся"] : cr.length ? [0, "Идёт приёмка"] : [1, "Приёмка стоит"];
  const staffed = cr.length || s.me.at === k;
  if (waiting >= 2 && !staffed) return [2, `Ждут ${waiting}, продавца нет`];
  if (waiting >= 1 && !staffed) return [1, "Ждёт один, продавца нет"];
  if (waiting >= 3) return [2, `Ждут ${waiting}, продавец один`];
  return waiting ? [1, `Ждут ${waiting}`] : [0, "Спокойно"];
}

export type Line = { who: Staff; where: string; text: string };
const line = (who: Staff, text: string): Line => ({
  who, text, where: who.job ? `занят${fem(who) ? "а" : ""} делом` : who.at ? PLC[who.at] : "в зале",
});
/** Что случилось, словами сотрудника: говорит тот, кто в отделе, а если там пусто, ближайший по списку. */
export function cloudLine(s: HallState, k: DeptId): Line | null {
  const [level] = problem(s, k);
  const cr = crew(s, k), idle = cr.find((q) => q.idle);
  if (idle && level < 2) return line(idle, "Покупателей нет, не знаю, чем заняться. Куда меня отправить?");
  if (!level) return null;
  const who = cr.find((q) => q.f && q.f.k < 10) ?? cr[0] ?? s.staff.find((q) => !q.off && !q.busy && !q.pay) ?? s.staff.find((q) => !q.off);
  if (!who) return null;
  const staffed = cr.length || s.me.at === k, waiting = need(s, k).length, q = queue(s).length;
  const orders = s.customers.filter((c) => c.st === "pick" || c.st === "pick0").length;
  let text: string;
  if (k === "cash") {
    if (!cr.length) text = `На кассе никого, а в очереди уже ${q}. Пробить покупки некому.`;
    else if (q > 3) text = cr.length > 1 ? `Кассы работают две, но в очереди всё равно ${q}. Люди нервничают.` : `Касса одна, а в очереди уже ${q}. Нужен второй кассир.`;
    else text = `В очереди уже ${q}. Подойдут ещё, и ${cr.length > 1 ? "две кассы не успеют" : "одна касса не успеет"}.`;
  } else if (k === "out") {
    if (lostOrder(s)) text = level < 2 ? "Ищу заказ в соседних ячейках. Женщина пока ждёт." : "Женщина ждёт заказ, а найти его не могут. Нужна помощь с поиском.";
    else text = !staffed ? `Заказов ждут: ${orders}. На выдаче никого, отдать некому.` : `Заказов ждут сразу ${orders}. Выдаём по одному, очередь растёт.`;
  } else if (k === "wh") text = "На складе никого, приёмка стоит. Нужен человек.";
  else if (!staffed) text = `Помощи ждут: ${waiting}. Продавца в отделе нет, долго стоять не будут.`;
  else text = waiting > 2 ? `Помощи ждут сразу ${waiting}. Рук не хватает, кто-то сейчас уйдёт.` : `Помощи ждут: ${waiting}. Подойдут ещё, и можем не успеть.`;
  return line(who, text);
}
export const workerLine = (who: Staff): Line =>
  line(who, who.idle ? "Покупателей нет, не знаю, чем заняться. Куда меня отправить?"
    : who.job ? `Сейчас занят${fem(who) ? "а" : ""}: ${JB[who.job.k][0].toLowerCase()}. Могу бросить, если нужно.`
    : "Работаю. Нужно куда-то перейти?");

export const staffStatus = (q: Staff, k: DeptId) =>
  q.off ? "на обеде" : q.hold ? "ждёт тебя" : q.at === k ? "уже здесь"
    : q.job ? `занят${fem(q) ? "а" : ""}: ${JB[q.job.k][0].toLowerCase()}`
    : (q.idle ? "без дела, " : "сейчас ") + (q.at ? PLC[q.at] : "в зале");

/** minutesPerSecond: сколько минут магазина проходит за секунду смены. */
export function deptNumbers(s: HallState, k: DeptId, minutesPerSecond: number): [number, string][] {
  const q = queue(s).length, cr = crew(s, k), here = s.customers.filter((c) => c.d === k && c.st !== "bye").length;
  if (k === "cash")
    return [[q, "в очереди"], [cr.length, "касс работает"], [Math.max(0, Math.ceil(((q * 4.2) / Math.max(1, cr.length)) * minutesPerSecond)), "минут ждать"]];
  if (k === "out") return [[here, "на выдаче"], [cr.length, "выдают"]];
  if (k === "wh") return [[cr.length, "на приёмке"]];
  return [[here, "в отделе"], [need(s, k).length, "ждут продавца"], [s.stats[k].buy, "купили"], [s.stats[k].left, "ушли без помощи"]];
}

/** Нижняя строка зала. Уровень: 0 спокойно, 1 внимание, 2 плохо. */
export function counters(s: HallState): { value: number; label: string; level: Level }[] {
  const waiting = need(s).length, q = queue(s).length;
  return [
    { value: s.customers.length, label: "В зале", level: 0 },
    { value: waiting, label: "Ждут продавца", level: waiting > 4 ? 2 : waiting > 2 ? 1 : 0 },
    { value: q, label: "В очереди", level: q > 3 ? 2 : 0 },
    { value: s.customers.filter((c) => c.st === "pick" || c.st === "pick0").length, label: "Ждут заказ", level: lostOrder(s) ? 2 : 0 },
  ];
}
export const deptName = (k: DeptId) => DEPT[k].n;
