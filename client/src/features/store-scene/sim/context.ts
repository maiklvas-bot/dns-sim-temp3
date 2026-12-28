/** Состояние жизни зала и общие запросы к нему. Без DOM и без three: всё проверяется тестом. */
import { DEPT, type DeptId } from "../scene/dept";
import type { Pt } from "../scene/crowd";
import type { Actor, HallScene } from "../scene/types";

export type CustomerState = "go" | "look" | "need" | "help" | "q" | "pay" | "pick" | "pick0" | "bye";
export type Customer = {
  p: Actor; d: DeptId; st: CustomerState; t: number; i: number;
  /** ждёт лично игрока */ me?: boolean;
  /** потерянный заказ: pick0 только после того, как дошла до окна выдачи */ lost?: boolean;
  /** сколько секунд стоит и ждёт продавца */ nw: number;
  /** уже стоит в очереди, а не идёт к ней */ inq?: boolean;
  qi: number; o?: number; by?: Staff | null; kd?: "card" | "note"; h: number; w?: number | null; qw?: number | null;
};

export type StaffName = "Настя" | "Олег" | "Света" | "Артём" | "Дима";
export type JobKind = "price" | "stock" | "cells";
export type Staff = {
  n: StaffName | "Ты"; p: Actor; me?: boolean; at: DeptId | null;
  busy: Customer | null; pay: Customer | null; cx: 0 | 1 | null; sl: number | null;
  off?: boolean; offUntil?: number; hold?: boolean; mine?: boolean;
  idle?: boolean; st?: boolean; idl: number; nx: number; rv: DeptId | null;
  job: { k: JobKind; n: number; t: number; go?: boolean } | null;
  f: { k: number; t: number; g?: boolean } | null;
  wk: { n: number; t: number } | null;
  w: number; ps: number; ph: number; pt: number; gr?: boolean; sz: number; ls: number; rn: number; lt: number;
  sy?: { t: string; e: number; q: boolean };
};

export type DeptStats = { help: number; left: number; buy: number };

/** Что зал показывает поверх сцены сразу, в момент события. */
export type HallEffects = { toast(text: string): void; tell(name: string, text: string): void };

export const SELL: DeptId[] = ["tv", "pc", "big", "ph", "acc"];
export const OW = [6.9, 5.8, 7.65];
export const CXS: [number, number] = [7.78, 10.18];
export const DEPT_IDS = Object.keys(DEPT) as DeptId[];

export const NA: Record<string, string> = { Настя: "Насте", Олег: "Олегу", Света: "Свете", Артём: "Артёму", Дима: "Диме" };
export const fem = (s: { n: string }) => s.n === "Настя" || s.n === "Света";
export const TO: Record<DeptId, string> = { tv: "к телевизорам", pc: "к ноутбукам", big: "к бытовой технике", ph: "к смартфонам", acc: "к аксессуарам", cash: "на кассу", out: "на выдачу", wh: "на приёмку" };
export const PLC: Record<DeptId, string> = { tv: "в телевизорах", pc: "в ноутбуках", big: "в технике", ph: "в смартфонах", acc: "в аксессуарах", cash: "на кассе", out: "на выдаче", wh: "на складе" };
export const JB: Record<JobKind, [string, string]> = {
  price: ["Сверить ценники", "в своём отделе, покупателей не бросит"],
  stock: ["Выставить товар", "привезёт коробки со склада"],
  cells: ["Разложить заказы", "со склада по ячейкам выдачи"],
};
export const SEAT: Partial<Record<DeptId, Pt>> = { tv: [-8.65, -6.9], pc: [-0.4, -5.75], big: [6.9, -6.85], ph: [-6.45, 1.2], cash: [8.95, -0.45], out: [9.2, 6.5] };

export class HallState {
  /** секунды жизни зала: идут только пока смена не на паузе */
  t = 0;
  running = false;
  customers: Customer[] = [];
  staff: Staff[] = [];
  me!: Staff;
  stats = Object.fromEntries(DEPT_IDS.map((k) => [k, { help: 0, left: 0, buy: 0 }])) as Record<DeptId, DeptStats>;
  target = 17;
  daypart: 0 | 1 | 2 = 0;
  spawnIn = 0;
  seq = 0;
  /** когда нашли потерянный заказ и кто */
  foundAt = -Infinity;
  foundBy = "";
  /** открытый отдел */
  dep: DeptId | null = null;
}

export type HallCtx = { scene: HallScene; rnd: () => number; s: HallState; fx: HallEffects };

export const crew = (s: HallState, k: DeptId | null) => s.staff.filter((q) => q.at === k && !q.off && !q.hold && (!q.job || q.job.k === "price"));
export const queue = (s: HallState) => s.customers.filter((c) => c.st === "pay" || (c.st === "q" && c.inq));
export const need = (s: HallState, k?: DeptId) => s.customers.filter((c) => c.st === "need" && !c.me && c.nw > 2 && (!k || c.d === k));
export const lostOrder = (s: HallState) => s.customers.find((c) => c.st === "pick0");
export const byName = (s: HallState, n: string) => s.staff.find((q) => q.n === n);
export const pick = <T>(ctx: HallCtx, list: readonly T[]) => list[Math.floor(ctx.rnd() * list.length)];
export const say = (ctx: HallCtx, who: Staff, t: string, d = 3.6, q = false) => { who.sy = { t, e: ctx.s.t + d, q }; };
/* передвижение видно всегда: облачко над человеком и строка сверху */
export const tell = (ctx: HallCtx, who: Staff, t: string) => { say(ctx, who, t, 4); ctx.fx.tell(who.n, t); };

export const newStaff = (n: Staff["n"], p: Actor, at: DeptId | null): Staff => ({
  n, p, at, busy: null, pay: null, cx: at === "cash" ? 0 : null, sl: at === "out" ? 0 : null,
  idl: 0, nx: 0, rv: null, job: null, f: null, wk: null, w: 0, ps: -1, ph: 0, pt: 0, sz: 0, ls: 0, rn: 0, lt: 0,
});
