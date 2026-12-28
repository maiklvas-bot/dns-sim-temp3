/** Жизнь зала целиком: шаг времени, вход от движка смены и действия игрока в зале. */
import { DEPT, type DeptId } from "../scene/dept";
import { seeded } from "../scene/crowd";
import type { HallScene } from "../scene/types";
import { HallState, SELL, byName, crew, newStaff, pick, tell, TO, type Customer, type HallCtx, type HallEffects, type JobKind, type Staff, type StaffName } from "./context";
import { customersStep, spawn, surge } from "./customers";
import { cashStep } from "./cash";
import { pickupStep } from "./pickup";
import { assign, home, idleStep, jobStep, sellStep, setJob, warehouseStep } from "./staff";
import { Personal, meGo, type PersonalCard } from "./personal";
import { Visitors } from "./visitors";

export const STEP = 0.08, MIN_PEOPLE = 7, MAX_TARGET = 30;
/** Число людей из движка, сжатое до того, что зал показывает. */
export const crowdTarget = (n: number) => (Number.isFinite(n) ? Math.round(Math.max(MIN_PEOPLE, Math.min(MAX_TARGET, n))) : 17);
/** Утро до 12, пик 12–17, вечер после. */
export const daypartOf = (clock: string): 0 | 1 | 2 => { const h = Number.parseInt(clock, 10); return h >= 17 ? 2 : h >= 12 ? 1 : 0; };

export type SimInput = { elapsed: number; running: boolean; clock: string; day: 0 | 1 | 2; customersTarget: number; busy: boolean };
export type Bubble = { c: Customer; text: string; till: number };

const SAY = ["А белый есть?", "Где зарядки?", "Дорого…", "Подскажете?", "Это по акции?", "Мам, смотри!", "А рассрочка?", "С гарантией?"];
const ROSTER: [StaffName, DeptId][] = [["Настя", "ph"], ["Олег", "tv"], ["Света", "cash"], ["Артём", "out"], ["Дима", "wh"]];
/** Зона сигнала движка → отделы зала. Для начальства метки нет. */
const ZONES: Record<string, DeptId[]> = { торговый_зал: SELL, склад: ["wh"], выдача: ["out"], начальство: [] };

export class HallSim {
  readonly ctx: HallCtx;
  readonly s = new HallState();
  readonly personal: Personal;
  readonly visitors: Visitors;
  marks: { id: string; dept: DeptId; text: string }[] = [];
  bubble: Bubble | null = null;
  input: SimInput = { elapsed: 0, running: false, clock: "09:00", day: 0, customersTarget: 17, busy: false };
  private filled = false;

  constructor(scene: HallScene, seed: string, fx: HallEffects, readonly readOnly = false, shownPersonal?: Record<string, number>) {
    this.ctx = { scene, rnd: seeded(`${seed}:зал`), s: this.s, fx };
    for (const [n, at] of ROSTER) {
      const p = scene.person(true);
      scene.place(p, ...DEPT[at].staff);
      p.face = at === "out" ? [-1, 0] : [0, 1];
      this.s.staff.push(newStaff(n, p, at));
    }
    const me = scene.person(true, true);
    scene.place(me, -2.6, 5.2);
    me.face = [0, 1];
    this.s.me = { ...newStaff("Ты", me, null), me: true };
    this.personal = new Personal(this.ctx, shownPersonal);
    this.visitors = new Visitors(this.ctx);
  }

  set(input: Partial<SimInput>) {
    Object.assign(this.input, input);
    this.s.running = this.input.running;
    this.s.daypart = this.input.day;
    this.s.target = crowdTarget(this.input.customersTarget);
    if (!this.filled && input.customersTarget != null) {
      // первый вход: магазин уже с людьми, а не пустой
      this.filled = true;
      for (let n = this.s.customers.length; n < this.s.target - 3; n++) spawn(this.ctx, true);
    }
  }

  /** Продвинуть зал на dt секунд мелкими шагами. На паузе всё стоит. */
  advance(dt: number) {
    if (!this.s.running) return;
    for (let left = dt; left > 1e-9; left -= STEP) this.step(Math.min(STEP, left));
  }

  private step(dt: number) {
    const s = this.s, ctx = this.ctx;
    s.t += dt;
    customersStep(ctx, dt);
    cashStep(ctx, dt);
    pickupStep(ctx, dt);
    for (const q of s.staff) {
      if (q.off) {
        if (q.offUntil != null && s.t > q.offUntil) { q.off = false; q.offUntil = undefined; home(ctx, q); tell(ctx, q, "Вернулась с обеда"); }
        continue;
      }
      if (q.hold) continue;
      if (q.at === "wh" && !q.job) warehouseStep(ctx, q, dt);
      if (q.job && !q.busy) jobStep(ctx, q, dt);
      idleStep(ctx, q, dt);
    }
    sellStep(ctx, dt);
    ctx.scene.move(dt);
    this.visitors.step();
    if (!this.readOnly) this.personal.step(dt, this.input.elapsed, this.input.clock, this.input.busy, this.visitors.list.length > 0);
    if (!this.bubble && ctx.rnd() < dt * 0.35) {
      const c = s.customers.filter((c) => c.st === "look" || c.st === "need");
      if (c.length) this.bubble = { c: pick(ctx, c), text: pick(ctx, SAY), till: s.t + 3 };
    } else if (this.bubble && (s.t > this.bubble.till || !s.customers.includes(this.bubble.c))) this.bubble = null;
  }

  get card(): PersonalCard | null { return this.personal.card; }

  zoneFor(zone: string | null | undefined): DeptId | null {
    const list = zone ? ZONES[zone] : undefined;
    if (!list?.length) return null;
    const load = (k: DeptId) => this.s.customers.filter((c) => c.d === k && c.st !== "bye").length;
    return [...list].sort((a, b) => load(a) - load(b))[0];
  }
  mark(id: string, zone: string, text: string) {
    if (this.marks.some((m) => m.id === id)) return;
    const dept = this.zoneFor(zone);
    if (dept) this.marks.push({ id, dept, text });
  }
  unmark(id: string) { this.marks = this.marks.filter((m) => m.id !== id); }

  surge(n: number) { surge(this.ctx, n); }
  /** Второй на кассу: первый свободный из тех, кого не жалко снять. */
  sendToCash(): boolean {
    if (this.s.staff.filter((q) => q.at === "cash" && !q.off).length >= 2) return false; // аппаратов два
    const s = ["Олег", "Настя", "Дима", "Артём"].map((n) => byName(this.s, n)!).find((q) => q.at !== "cash" && !q.off && !q.hold);
    if (!s) return false;
    assign(this.ctx, s, "cash");
    return true;
  }

  /** Поставить в отдел сотрудника (номер в списке) или пойти самому. */
  put(who: number | "me", k: DeptId) {
    if (who === "me") {
      if (k === "cash" || k === "wh") return;
      meGo(this.ctx, k);
      this.ctx.fx.toast(`Иду ${TO[k]}`);
      return;
    }
    const s: Staff | undefined = this.s.staff[who];
    if (!s || s.off || s.hold) return; // hold: стоит возле игрока и ждёт ответа
    const from = s.at;
    assign(this.ctx, s, k);
    if (from && !crew(this.s, from).length) this.ctx.fx.toast(`${DEPT[from].n}: теперь никого`);
  }
  job(who: number, k: JobKind) {
    const s = this.s.staff[who];
    if (s && !s.off && !s.hold) setJob(this.ctx, s, k);
  }
}
