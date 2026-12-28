/** Выдача: покупатель подходит к окну с сотрудником, двое обслуживают по очереди, потерянный заказ ищут вдвоём. */
import { NA, OW, fem, say, tell, type Customer, type HallCtx, type Staff } from "./context";
import { gone } from "./customers";
import { free, stand } from "./staff";

type Go = (s: Staff) => void;

export function pickupStep(ctx: HallCtx, dt: number) {
  const st = ctx.s, sc = ctx.scene;
  const C = st.customers.filter((c) => c.d === "out" && ["go", "pick", "pick0"].includes(c.st));
  for (const c of C) c.o ??= st.seq++;
  C.sort((a, b) => Number(!!b.lost) - Number(!!a.lost) || a.o! - b.o!);
  const lost = C.find((c) => c.st === "pick0");
  if (st.me.at !== "out" && st.me.sl != null) free(ctx, st.me);
  const W = st.staff.filter((s) => s.at === "out" && !s.off && !s.hold && !s.job);
  if (st.me.at === "out") W.push(st.me);
  const go: Go = (s) => sc.walk(s.p, s.sl! < 0 ? 9.5 : 8.35, s.sl! < 0 ? 6.2 : OW[s.sl!], [-1, 0]);
  for (const s of W)
    if (s.sl == null) {
      const open = [0, 1, 2].filter((n) => !W.some((q) => q.sl === n));
      const v = open.find((n) => C.some((c) => c.w === n && (!c.lost || s.n === "Артём")));
      s.sl = v ?? open[0] ?? -1;
      go(s);
    }
  const taken = (w: number) => C.some((c) => c.w === w);
  const near = W.filter((s) => !(s.f && s.f.k >= 20));
  const windows = near.length ? near.map((s) => s.sl!).filter((n) => n >= 0) : [0];
  if (lost && windows.length < 2 && W.length) windows.push([0, 1].find((n) => n !== lost.w)!);
  let q = 0;
  for (const c of C) {
    if (c.w != null) continue;
    // ей окно достаётся и тогда, когда на выдаче некому освободить очередь: иначе она не дойдёт никогда
    const w = windows.find((w) => !taken(w)) ?? (c.lost ? [0, 1, 2].find((n) => !taken(n)) : undefined);
    if (w != null) {
      c.w = w;
      c.qw = null;
      sc.walk(c.p, 6.5, OW[w], [1, 0]);
      if (c.st === "pick") c.st = "go";
    } else {
      if (c.qw !== q) {
        c.qw = q;
        sc.walk(c.p, 5.3 - Math.floor(q / 3) * 0.8, 7.3 - (q % 3) * 0.95, [1, 0]);
      }
      q++;
    }
  }
  for (const s of [...W].sort((a, b) => a.ls - b.ls)) {
    if (s.busy && !C.includes(s.busy)) {
      s.busy = null;
      s.ph = 0;
      sc.hold(s.p, null);
      sc.hand(s.p);
      go(s);
    }
    if (s.f) { search(ctx, s, dt, lost, W, go); continue; }
    if (!s.busy) {
      const h = W.find((q) => q !== s);
      if (lost && !lost.p.path.length && s.n !== "Артём" && !W.some((q) => q.f && q.f.k < 10)) {
        if (s.p.path.length && Math.abs(s.p.x - 8.35) > 1.6) continue;
        stand(ctx, s);
        s.f = { k: 0, t: 0 };
        const came = fem(s) ? "пришла" : s.me ? "здесь, помогу" : "пришёл помочь";
        say(ctx, s, h ? `Я ${came}${fem(s) ? " помочь" : ""} ${NA[h.n] ?? ""} найти заказ` : "Сейчас найду ваш заказ", 9);
        continue;
      }
      const c = C
        .filter((c) => c.st === "pick" && c.w != null && !c.p.path.length && !W.some((q) => q.busy === c) && (c.w === s.sl || !W.some((q) => q !== s && q.sl === c.w && !q.busy && !q.f)))
        .sort((a, b) => Number(b.w === s.sl) - Number(a.w === s.sl))[0];
      if (c) {
        s.busy = c;
        s.ph = 0;
        s.pt = 0;
        stand(ctx, s);
        if (c.w !== s.sl) {
          const o = W.find((q) => q !== s && q.sl === c.w);
          if (o) {
            o.sl = s.sl;
            if (!o.f && !o.busy) go(o);
          }
          s.sl = c.w!;
          go(s);
        }
      } else if (h && !s.me && !s.p.path.length && W.some((q) => q !== s && (q.busy || (q.f && q.f.k < 10))) && !W.some((q) => q.f && q.f.k >= 20) && (s.rn += dt) > 1) {
        s.rn = 0;
        stand(ctx, s);
        s.f = { k: 20, t: 0 };
        tell(ctx, s, "Сбегаю на склад за следующим заказом");
        sc.walk(s.p, 14.7, 3.7, [1, 0]);
      } else if (lost && s.n === "Артём") {
        if (lost.w !== s.sl && lost.w != null && !W.some((q) => q !== s && q.sl === lost.w)) {
          s.sl = lost.w;
          go(s);
        } else if (!s.p.path.length && (s.lt += dt) > 6 && !W.some((q) => q.f)) {
          s.lt = 0;
          s.f = { k: 10, t: 0 };
          say(ctx, s, "Не вижу ваш заказ. Проверю ещё раз", 3);
          sc.walk(s.p, 11.5, 5.2 + ctx.rnd() * 2.4, [1, 0]);
        }
      }
    }
    if (s.busy) serve(ctx, s, s.busy, dt, go);
  }
}
function serve(ctx: HallCtx, s: Staff, c: Customer, dt: number, go: Go) {
  if (s.p.path.length) return;
  const sc = ctx.scene;
  s.pt += dt;
  if (!s.ph) {
    if (!s.gr) {
      s.gr = true;
      s.p.face = [-1, 0];
      s.p.talk = 1;
      say(ctx, s, "Здравствуйте! Сейчас принесу ваш заказ", 1.8);
    }
    if (s.pt > 1.6) {
      s.gr = false;
      s.p.talk = 0;
      s.sz = 5 + ctx.rnd() * 2.7;
      s.ph = 1;
      s.pt = 0;
      sc.walk(s.p, 11.5, s.sz, [1, 0]);
    }
  } else if (s.ph === 1) {
    sc.hand(s.p, "R", [12.1, 1.35, s.sz]);
    if (s.pt > 0.8) {
      sc.hand(s.p);
      sc.hold(s.p, "box");
      s.ph = 2;
      s.pt = 0;
      go(s);
    }
  } else {
    if (!s.gr) {
      s.gr = true;
      s.p.talk = 1;
      say(ctx, s, "Вот ваш заказ, проверьте", 2);
    }
    if (s.pt > 1.4) {
      s.gr = false;
      s.p.talk = 0;
      sc.hold(s.p, null);
      sc.hold(c.p, "box");
      gone(ctx, c);
      s.busy = null;
      s.ph = 0;
      s.ls = ctx.s.t;
    }
  }
}
/* поиск потерянного заказа: помощник проверяет соседние ячейки и находит. Один Артём не находит */
function search(ctx: HallCtx, s: Staff, dt: number, lost: Customer | undefined, W: Staff[], go: Go) {
  const f = s.f!, sc = ctx.scene;
  if (f.k >= 20) {
    if (s.p.path.length) return;
    f.t += dt;
    if (f.k === 20) {
      sc.hand(s.p, "R", [s.p.x + 0.55, 1, s.p.z]);
      if (f.t > 0.9) {
        f.k = 21;
        f.t = 0;
        sc.hand(s.p);
        sc.hold(s.p, "box");
        say(ctx, s, "Несу заказ на выдачу", 4);
        sc.walk(s.p, 11.5, 5.6 + ctx.rnd() * 2, [1, 0]);
      }
    } else if (f.t > 0.9) {
      sc.hold(s.p, null);
      say(ctx, s, "Заказ в ячейке, можно выдавать", 2.6);
      s.f = null;
      go(s);
    }
    return;
  }
  if (f.k >= 10) {
    if (s.p.path.length) return;
    f.t += dt;
    sc.hand(s.p, "R", [12.1, 1.6, s.p.z]);
    if (f.t > 1.3) {
      sc.hand(s.p);
      s.f = null;
      go(s);
    }
    return;
  }
  if (!lost) {
    s.f = null;
    sc.hand(s.p);
    sc.hold(s.p, null);
    go(s);
    return;
  }
  if (s.p.path.length) return;
  f.t += dt;
  const next = (k: number) => { f.k = k; f.t = 0; };
  if (f.k === 0 && f.t > 1.6) {
    next(1);
    sc.walk(s.p, 11.5, 5.2, [1, 0]);
    say(ctx, s, "Проверю соседние ячейки", 3);
  } else if (f.k === 1) {
    sc.hand(s.p, "R", [12.1, 1.65, 5]);
    if (f.t > 1.2) {
      next(2);
      sc.hand(s.p);
      sc.walk(s.p, 11.5, 7.4, [1, 0]);
    }
  } else if (f.k === 2) {
    sc.hand(s.p, "R", [12.1, 1.2, 7.5]);
    if (f.t > 1.2) {
      next(3);
      sc.hand(s.p);
      sc.hold(s.p, "box");
      say(ctx, s, `${fem(s) ? "Нашла" : "Нашёл"}! Лежал не в той ячейке`, 3.4);
      const o = W.find((q) => q !== s && q.sl === lost.w);
      if (o) {
        o.sl = s.sl;
        go(o);
      }
      s.sl = lost.w ?? s.sl;
      go(s);
    }
  } else if (f.k === 3) {
    if (!f.g) {
      f.g = true;
      s.p.talk = 1;
      say(ctx, s, "Извините за ожидание. Вот ваш заказ", 2.4);
    }
    if (f.t > 1.6) {
      s.p.talk = 0;
      sc.hold(s.p, null);
      sc.hold(lost.p, "box");
      s.f = null;
      ctx.s.foundBy = s.n;
      ctx.s.foundAt = ctx.s.t;
      gone(ctx, lost);
    }
  }
}
