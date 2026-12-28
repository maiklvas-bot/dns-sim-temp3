/** Посетители из движка смены: подходят к игроку и ждут, пока их выслушают. */
import { DOOR } from "../scene/dept";
import type { Actor } from "../scene/types";
import { byName, tell, type HallCtx, type Staff } from "./context";
import { approach } from "./personal";
import { backText, free, home } from "./staff";

export type VisitorInput = { id: string; name: string; role: string; text: string; zone?: string | null };
export type Visitor = VisitorInput & { p: Actor; staff: Staff | null; heard: boolean; /** дошёл до игрока */ arrived: boolean };

const GUESTS = ["Male_Adult_10", "Female_Adult_07", "Male_Adult_13", "Female_Adult_14"];

export class Visitors {
  list: Visitor[] = [];
  private leaving: Actor[] = [];
  private count = 0;

  constructor(private ctx: HallCtx) {}

  /** Тот, чью карточку показывать: первый, кого ещё не выслушали. */
  get current() { return this.list.find((v) => !v.heard) ?? null; }

  add(v: VisitorInput) {
    if (this.list.some((q) => q.id === v.id)) return;
    const ctx = this.ctx, st = ctx.s, offset = this.list.length * 0.8;
    const own = byName(st, v.name.split(" ")[0]);
    if (own && !own.hold && !own.off) {
      free(ctx, own);
      approach(ctx, own, offset);
      tell(ctx, own, "Иду к тебе, есть вопрос");
      this.list.push({ ...v, p: own.p, staff: own, heard: false, arrived: false });
      return;
    }
    const p = ctx.scene.person(false, false, GUESTS[this.count++ % GUESTS.length]);
    ctx.scene.place(p, DOOR[0], DOOR[1]);
    ctx.scene.walk(p, st.me.p.x - 0.9 - offset, st.me.p.z + 0.3, [1, -0.3]);
    this.list.push({ ...v, p, staff: null, heard: false, arrived: false });
  }

  done(id: string) {
    const i = this.list.findIndex((v) => v.id === id);
    if (i < 0) return;
    const [v] = this.list.splice(i, 1);
    if (v.staff) {
      v.staff.hold = false;
      home(this.ctx, v.staff);
      tell(this.ctx, v.staff, backText(this.ctx, v.staff));
    } else {
      this.ctx.scene.walk(v.p, DOOR[0], DOOR[1]);
      this.leaving.push(v.p);
    }
  }

  step() {
    for (const v of this.list) if (!v.p.path.length) v.arrived = true;
    for (const p of [...this.leaving])
      if (!p.path.length) {
        this.ctx.scene.kill(p);
        this.leaving.splice(this.leaving.indexOf(p), 1);
      }
  }
}
