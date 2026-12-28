/** Касса: очередь и расчёт (пробить, принять карту или купюру, отдать чек). */
import { DEPT } from "../scene/dept";
import { CXS, crew, say, type Customer, type HallCtx, type Staff } from "./context";
import { gone } from "./customers";
import { home } from "./staff";

export function cashStep(ctx: HallCtx, dt: number) {
  const st = ctx.s, sc = ctx.scene;
  const Q = st.customers.filter((c) => c.st === "q").sort((a, b) => a.o! - b.o!);
  Q.forEach((c, n) => {
    if (c.qi !== n) {
      const s = DEPT.cash.spots[Math.min(6, n)];
      c.qi = n;
      sc.walk(c.p, s[0] - (n > 6 ? (n - 6) * 0.7 : 0), s[1], [0, -1]);
    }
  });
  for (const s of crew(st, "cash")) {
    if (s.cx == null) {
      if (!s.p.path.length && [0, 1].some((n) => !st.staff.some((q) => q.cx === n))) home(ctx, s);
      continue;
    }
    const X = CXS[s.cx];
    if (!s.p.path.length && !s.pay) {
      const c = Q.find((c) => c.st === "q" && c.qi <= 1 && !c.p.path.length && !c.by);
      if (c) {
        c.by = s; s.pay = c; s.w = 0; s.ps = -1; c.st = "pay";
        sc.walk(c.p, X, 2.05, [0, -1]);
        sc.lean(c.p, 0, -0.3);
        c.t = 9;
      }
    } else if (s.pay && s.pay.st !== "pay") {
      s.pay = null;
      sc.hand(s.p);
      sc.hold(s.p, null);
    }
    const c = s.pay;
    if (c && !c.p.path.length) {
      s.w += dt;
      pay(ctx, s, c, X);
      if (s.w > 4.4) {
        s.w = 0;
        sc.hand(s.p); sc.hold(s.p, null); sc.lean(s.p, 0, 0);
        sc.hand(c.p); sc.lean(c.p, 0, 0);
        gone(ctx, c);
        c.by = null;
        s.pay = null;
      }
    }
  }
}
function pay(ctx: HallCtx, s: Staff, c: Customer, X: number) {
  const sc = ctx.scene, w = s.w, stage = w < 0.9 ? 0 : w < 1.9 ? 1 : w < 3 ? 2 : w < 3.8 ? 3 : 4;
  const card = (c.kd ??= ctx.rnd() < 0.6 ? "card" : "note") === "card";
  const R = (x: number, y: number, z: number) => sc.hand(s.p, "R", [X + x, y, z]);
  const L = (x: number, y: number, z: number) => sc.hand(s.p, "L", [X + x, y, z]);
  const P = (x: number, y: number, z: number) => sc.hand(c.p, "R", [X + x, y, z]);
  if (s.ps !== stage) {
    s.ps = stage;
    if (stage === 0) {
      sc.lean(s.p, 0, 0.24);
      say(ctx, s, card ? "Картой? Прикладывайте" : "Наличными? Давайте", 2, true);
    }
    if (stage === 1) {
      sc.hold(c.p, card ? "card" : "note");
      if (card) sc.hold(s.p, "pos", "L");
    }
    if (stage === 2 && !card) { sc.hold(c.p, null); sc.hold(s.p, "note", "L"); }
    if (stage === 3) { sc.hold(s.p, null); sc.hold(c.p, null); sc.hold(s.p, "slip", "L"); }
    if (stage === 4) { sc.hold(s.p, null); sc.hold(c.p, "slip"); say(ctx, s, "Спасибо за покупку", 1.4, true); }
  }
  if (stage === 0) {
    R(-0.3, 1.1 + 0.03 * Math.sin(w * 22), 0.62);
    L(0.22, 1.1, 0.72);
  } else if (card && stage < 3) {
    sc.hand(s.p, "R");
    L(0.2, 1.18, 0.74);
    const t = w > 1.7 && w < 2.5;
    P(0.2, t ? 1.24 : 1.32, t ? 0.98 : 1.2);
  } else if (stage === 1) {
    sc.hand(s.p, "R");
    P(0.2, 1.16, 1.1);
    if (w > 1.3) L(0.2, 1.16, 0.86);
  } else if (stage === 2) {
    sc.hand(c.p);
    L(-0.05, w > 2.3 ? 1.05 : 1.16, w > 2.3 ? 0.55 : 0.7);
    if (w > 2.75) sc.hold(s.p, null, "L");
  } else if (stage === 3) {
    L(0.2, 1.16, 0.86);
    if (w > 3.2) P(0.2, 1.16, 1.1);
  } else {
    sc.hand(s.p);
    sc.hand(c.p);
  }
}
