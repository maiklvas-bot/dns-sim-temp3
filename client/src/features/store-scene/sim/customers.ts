/** Покупатели: приходят, смотрят, ждут продавца, стоят в очереди и уходят. */
import { DEPT, DOOR, type DeptId } from "../scene/dept";
import { SELL, pick, type Customer, type HallCtx } from "./context";

export function addCustomer(ctx: HallCtx, d: DeptId, who?: string): Customer {
  const c: Customer = { p: ctx.scene.person(false, false, who), d, st: "go", t: 0, i: -1, nw: 0, qi: -1, h: 0 };
  ctx.s.customers.push(c);
  return c;
}
/** Свободная точка отдела или -1. */
export function spot(ctx: HallCtx, d: DeptId): number {
  const busy = ctx.s.customers.filter((c) => c.d === d && c.i >= 0).map((c) => c.i);
  const free = DEPT[d].spots.map((_, n) => n).filter((n) => !busy.includes(n));
  return free.length ? pick(ctx, free) : -1;
}
const atDoor = (ctx: HallCtx, c: Customer) => ctx.scene.place(c.p, DOOR[0] + ctx.rnd() - 0.5, DOOR[1]);

export function spawn(ctx: HallCtx, inside = false) {
  const w = ctx.rnd(), d: DeptId = !inside && w < 0.12 ? "out" : pick(ctx, SELL);
  const c = addCustomer(ctx, d);
  c.i = spot(ctx, d);
  if (c.i < 0) {
    c.d = SELL.find((k) => spot(ctx, k) >= 0) ?? "acc";
    c.i = Math.max(0, spot(ctx, c.d));
  }
  const q = DEPT[c.d].spots[c.i];
  if (inside) {
    ctx.scene.place(c.p, ...q);
    c.p.face = DEPT[c.d].look;
    c.st = "look";
    c.t = ctx.rnd() * 9 + 2;
  } else {
    atDoor(ctx, c);
    ctx.scene.walk(c.p, ...q, DEPT[c.d].look);
  }
}
/** Покупательница, чей заказ не найдут: идёт на выдачу как все. */
export function spawnLost(ctx: HallCtx) {
  const c = addCustomer(ctx, "out", "Female_Adult_09");
  c.lost = true;
  atDoor(ctx, c);
}
export function gone(ctx: HallCtx, c: Customer) {
  c.st = "bye";
  c.i = -1;
  ctx.scene.walk(c.p, DOOR[0] + ctx.rnd() * 1.4 - 0.7, DOOR[1]);
}
export function toCash(ctx: HallCtx, c: Customer) {
  c.st = "q";
  c.i = -1;
  c.d = "cash";
  c.qi = -1;
  c.o = ctx.s.seq++;
}
export function backToDept(ctx: HallCtx, c: Customer) {
  c.me = false;
  c.nw = 0;
  c.t = 30;
  c.i = spot(ctx, c.d);
  ctx.scene.walk(c.p, ...DEPT[c.d].spots[Math.max(0, c.i)], DEPT[c.d].look);
}
/** В письме или звонке сказано про очередь, значит у кассы она есть на самом деле. */
export function surge(ctx: HallCtx, n: number) {
  let k = n - ctx.s.customers.filter((c) => c.st === "q" || c.st === "pay").length;
  for (const c of ctx.s.customers.filter((c) => c.st === "look" && !c.me)) {
    if (k <= 0) break;
    toCash(ctx, c);
    k--;
  }
  while (k-- > 0) {
    const c = addCustomer(ctx, "acc");
    atDoor(ctx, c);
    toCash(ctx, c);
  }
}

export function customersStep(ctx: HallCtx, dt: number) {
  const { s } = ctx;
  s.spawnIn -= dt;
  const live = s.customers.filter((c) => c.st !== "bye").length;
  if (s.spawnIn < 0 && live < s.target) {
    spawn(ctx);
    s.spawnIn = [1.6, 0.55, 3][s.daypart];
  } else if (live > s.target + 2 && s.spawnIn < 0) {
    const c = s.customers.find((c) => c.st === "look");
    if (c) gone(ctx, c);
    s.spawnIn = 0.5;
  }
  for (const c of [...s.customers]) {
    const at = !c.p.path.length;
    c.t -= dt;
    if (c.st === "q") {
      if (at && c.qi >= 0) {
        const q = DEPT.cash.spots[Math.min(6, c.qi)];
        if (Math.hypot(q[0] - (c.qi > 6 ? (c.qi - 6) * 0.7 : 0) - c.p.x, q[1] - c.p.z) < 1.2) c.inq = true;
      }
    } else if (c.st !== "pay") c.inq = false;
    c.nw = c.st === "need" && at ? c.nw + dt : 0;
    // с потерянным заказом до окна выдачи остаётся «идёт»: цифры, метки и обращения её ещё не видят
    if (c.st === "go" && at && !(c.lost && c.d === "out" && c.w == null)) {
      c.st = c.d !== "out" ? "look" : c.lost ? "pick0" : "pick";
      c.t = 3 + ctx.rnd() * 7;
    } else if (c.st === "look" && c.t < 0) {
      const r = ctx.rnd();
      if (r < 0.5) { c.st = "need"; c.t = 30; }
      else if (r < 0.68) { s.stats[c.d].buy++; toCash(ctx, c); }
      else if (r < 0.85) gone(ctx, c);
      else {
        const d = pick(ctx, SELL), n = spot(ctx, d);
        if (n >= 0) { c.d = d; c.i = n; c.st = "go"; ctx.scene.walk(c.p, ...DEPT[d].spots[n], DEPT[d].look); }
        else c.t = 4;
      }
    } else if (c.st === "need" && c.t < 0) {
      s.stats[c.d].left++;
      gone(ctx, c);
    } else if (c.st === "bye" && at) {
      ctx.scene.kill(c.p);
      s.customers.splice(s.customers.indexOf(c), 1);
    }
  }
}
