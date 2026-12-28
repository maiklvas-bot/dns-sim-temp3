/** Сотрудники: своё место, назначения, дела, простой и помощь покупателям в отделах. */
import { DEPT, type DeptId } from "../scene/dept";
import { CXS, NA, SEAT, SELL, TO, crew, fem, need, pick, say, tell, type HallCtx, type JobKind, type Staff } from "./context";
import { gone, toCash } from "./customers";

export function stand(ctx: HallCtx, s: Staff) {
  s.idl = 0;
  if (!s.idle && !s.st) return;
  s.idle = s.st = false;
  ctx.scene.sit(s.p, false);
  if (!s.busy && !s.f && !s.job && s.at !== "wh" && !s.hold) {
    if (s.at === "out") s.sl = null;
    else home(ctx, s);
  }
}
const standOnly = (ctx: HallCtx, s: Staff) => {
  s.idl = 0;
  if (s.idle || s.st) { s.idle = s.st = false; ctx.scene.sit(s.p, false); }
};
/** Бросить всё, чем занят. */
export function free(ctx: HallCtx, s: Staff) {
  const sc = ctx.scene;
  s.rv = null;
  if (s.busy) {
    if (s.busy.st === "help") { s.busy.st = "need"; s.busy.t = 20; }
    s.busy = null;
  }
  const c = s.pay;
  if (c) {
    c.st = "q"; c.qi = -1; c.by = null;
    sc.hand(c.p); sc.hold(c.p, null); sc.lean(c.p, 0, 0);
    s.pay = null;
  }
  s.job = s.f = s.wk = null;
  s.ph = s.pt = s.w = 0;
  s.sl = s.cx = null;
  s.p.talk = 0;
  stand(ctx, s);
  sc.hand(s.p); sc.hold(s.p, null); sc.lean(s.p, 0, 0);
}
/** Своё место: касса у свободного аппарата, выдача у своего окна, в отделе рядом с коллегой, а не в нём. */
export function home(ctx: HallCtx, s: Staff) {
  const all = ctx.s.staff, k = s.at;
  if (!k) return;
  if (k === "cash") {
    if (s.cx == null) s.cx = ([0, 1] as const).find((n) => !all.some((q) => q !== s && q.cx === n)) ?? null;
    ctx.scene.walk(s.p, s.cx == null ? 8.98 : CXS[s.cx], s.cx == null ? -0.5 : 0, [0, 1]);
  } else if (k === "out") s.sl = null;
  else {
    const n = all.filter((q) => q !== s && q.at === k && !q.off && all.indexOf(q) < all.indexOf(s)).length;
    const [x, z] = DEPT[k].staff;
    ctx.scene.walk(s.p, x + n * 0.95, z, [0, 1]);
  }
}
const goingText = (ctx: HallCtx, s: Staff, k: DeptId) => {
  const o = crew(ctx.s, k).filter((q) => q !== s)[0];
  if (k === "out") {
    if (!ctx.s.customers.some((c) => c.st === "pick0")) return "Иду на выдачу, отдам заказы";
    return o ? `Иду помочь ${NA[o.n]} найти заказ` : "Иду искать потерянный заказ";
  }
  if (k === "cash") return o ? "Иду второй кассой, разгружу очередь" : "Иду на кассу";
  if (k === "wh") return "Иду на приёмку";
  return `Иду ${TO[k]}${need(ctx.s, k).length ? ", там ждут" : ""}`;
};
export const backText = (ctx: HallCtx, s: Staff) => {
  if (!s.at) return "Возвращаюсь";
  const tail = s.at !== "out" ? "" : ctx.s.customers.some((c) => c.st === "pick0") ? ", ищу заказ дальше"
    : ctx.s.customers.some((c) => c.d === "out" && c.st !== "bye") ? ", там ждут" : "";
  return `Возвращаюсь ${TO[s.at]}${tail}`;
};
/** Назначение игрока: сотрудник остаётся за отделом. */
export function assign(ctx: HallCtx, s: Staff, k: DeptId) {
  free(ctx, s);
  s.cx = s.sl = null;
  s.at = k;
  s.mine = true;
  const t = goingText(ctx, s, k);
  home(ctx, s);
  tell(ctx, s, t);
}
export function setJob(ctx: HallCtx, s: Staff, k: JobKind) {
  free(ctx, s);
  s.job = { k, n: 0, t: 0 };
  tell(ctx, s, { price: "Иду сверять ценники", stock: "Иду на склад за товаром для витрины", cells: "Иду раскладывать заказы по ячейкам" }[k]);
}
export function jobStep(ctx: HallCtx, s: Staff, dt: number) {
  const j = s.job, p = s.p, sc = ctx.scene;
  if (!j || p.path.length) return;
  const D = DEPT[s.at && SELL.includes(s.at) ? s.at : "acc"];
  if (!j.go) {
    j.go = true;
    j.t = 0;
    if (j.k === "price") sc.walk(p, ...D.spots[j.n % D.spots.length], D.look);
    else if (j.n % 2) {
      if (j.k === "cells") sc.walk(p, 11.5, 5.4 + j.n * 0.5, [1, 0]);
      else sc.walk(p, ...D.spots[(j.n + 1) % D.spots.length], D.look);
    } else sc.walk(p, 14.7, 3.7, [1, 0]);
    return;
  }
  j.t += dt;
  const f = p.face ?? [0, 1];
  if (!sc.holding(p)) sc.hand(p, "R", [p.x + f[0] * 0.55, 1.2, p.z + f[1] * 0.55]);
  if (j.t <= (j.k === "price" ? 2 : 1)) return;
  sc.hand(p);
  if (j.k !== "price") sc.hold(p, j.n % 2 ? null : "box");
  j.n++;
  j.go = false;
  if (j.n >= 4) {
    const e = fem(s) ? "а" : "";
    s.job = null;
    tell(ctx, s, { price: `Ценники сверил${e}, всё сходится`, stock: `Товар выставил${e}`, cells: `Заказы разложил${e} по ячейкам` }[j.k]);
    home(ctx, s);
  }
}
/** Приёмка: носит коробки от поставки к стеллажам. */
export function warehouseStep(ctx: HallCtx, s: Staff, dt: number) {
  const route = [[14.7, 3.7], [15.4, -1.6], [15.9, 3.2], [15.2, -4]] as const;
  const w = (s.wk ??= { n: 0, t: 0 });
  if (s.p.path.length) return;
  w.t += dt;
  if (w.t > 1.1) {
    w.t = 0;
    ctx.scene.hold(s.p, w.n % 2 ? null : "box");
    w.n++;
    ctx.scene.walk(s.p, route[w.n % 4][0], route[w.n % 4][1], w.n % 2 ? [1, 0] : [0, 1]);
  }
}
const RV: Partial<Record<DeptId, string>> = { tv: "к телевизорам", pc: "к ноутбукам", big: "к бытовой технике", ph: "к смартфонам", acc: "к аксессуарам" };
/**
 * Свободный идёт в другой отдел, где никого из своих нет.
 * Назначенный игроком (mine), кассир и выдача тоже прохаживаются: так задумано владельцем. Их отдел (at)
 * при этом не меняется, прогулка помечается в rv, и как только в своём отделе ждут, они возвращаются.
 */
function roam(ctx: HallCtx, s: Staff) {
  const own = s.at === "cash" || s.at === "out" || s.mine;
  const free = SELL.filter((k) => k !== (s.rv ?? s.at) && !ctx.s.staff.some((q) => q !== s && (q.rv ?? q.at) === k));
  if (!free.length) return;
  const k = pick(ctx, free);
  standOnly(ctx, s);
  if (!own) { s.at = k; s.rv = null; }
  else s.rv = k;
  const D = DEPT[k], toStaff = ctx.rnd() < 0.5, q = toStaff ? D.staff : pick(ctx, D.spots);
  ctx.scene.walk(s.p, q[0], q[1], toStaff ? [0, 1] : D.look);
  say(ctx, s, pick(ctx, ["Пройдусь ", "Загляну ", "Схожу "]) + RV[k], 2.4);
}
/** Простой: без покупателей и дела человек прохаживается или садится. */
export function idleStep(ctx: HallCtx, s: Staff, dt: number) {
  const k = s.at, C = ctx.s.customers;
  const wanted = k && SELL.includes(k) ? C.some((c) => c.d === k && c.st === "need" && !c.me)
    : k === "cash" ? C.some((c) => c.st === "q" || c.st === "pay")
    : k === "out" ? C.some((c) => c.d === "out" && c.st !== "bye")
    : true;
  if (s.busy || s.pay || s.f || s.job || wanted) {
    if (s.rv) {
      s.rv = null;
      standOnly(ctx, s);
      s.sl = null;
      if (k && k !== "out" && !(SELL.includes(k) && (s.busy || s.f || s.job))) home(ctx, s);
      return;
    }
    stand(ctx, s);
    return;
  }
  if (s.p.path.length) return;
  if (s.st && !s.idle) {
    s.st = false; s.idle = true; s.idl = 0; s.nx = 6;
    ctx.scene.sit(s.p, true);
    return;
  }
  s.idl += dt;
  if (s.idle) {
    if (s.idl > s.nx) roam(ctx, s);
    return;
  }
  if (s.idl < (s.nx || 4)) return;
  s.nx = 4 + ctx.rnd() * 5;
  if (s.rv && ctx.rnd() < 0.45) {
    s.rv = null;
    s.idl = 0;
    if (k === "out") s.sl = null;
    else home(ctx, s);
    return;
  }
  const seat = k ? SEAT[k] : undefined;
  if (!s.rv && ctx.rnd() < 0.2 && seat && !ctx.s.staff.some((o) => o !== s && o.at === k && (o.idle || o.st))) {
    s.st = true;
    s.idl = 0;
    ctx.scene.walk(s.p, ...seat, k === "out" ? [-1, 0] : [0, 1]);
    return;
  }
  roam(ctx, s);
}
/** Продавец отдела (или игрок) подходит к ждущему и помогает. */
export function sellStep(ctx: HallCtx, dt: number) {
  const st = ctx.s, sc = ctx.scene;
  for (const s of [...st.staff, st.me]) {
    if (s.off || s.hold || s.at === "out" || (s.job && s.job.k !== "price")) continue;
    const b = s.busy;
    if (b) {
      if (!st.customers.includes(b) || b.st === "bye") { s.busy = null; s.p.talk = 0; continue; }
      if (!s.p.path.length) {
        s.p.talk = 1;
        b.h += dt;
        if (b.h > 7) {
          s.p.talk = 0;
          s.busy = null;
          st.stats[b.d].help++;
          if (ctx.rnd() < 0.65) { st.stats[b.d].buy++; toCash(ctx, b); }
          else gone(ctx, b);
          b.h = 0;
          if (!s.me) home(ctx, s);
        }
      }
    } else if (s.at && SELL.includes(s.at)) {
      const c = st.customers
        .filter((c) => c.d === s.at && c.st === "need" && !c.me && !c.p.path.length && !st.staff.some((q) => q.busy === c) && st.me.busy !== c)
        .sort((a, b) => a.t - b.t)[0];
      if (c) {
        s.busy = c;
        if (!s.me) {
          stand(ctx, s);
          sc.hand(s.p);
          say(ctx, s, "Здравствуйте! Помогу выбрать", 2.2, true);
        }
        c.st = "help";
        sc.walk(s.p, c.p.x + 0.75, c.p.z + 0.25, [-1, -0.2]);
      }
    }
  }
}
