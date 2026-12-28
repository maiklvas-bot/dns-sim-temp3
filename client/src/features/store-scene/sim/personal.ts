/** Личные обращения: жизнь зала. На балл и расписание движка не влияют. */
import { DEPT, type DeptId } from "../scene/dept";
import { SELL, byName, lostOrder, tell, type Customer, type HallCtx, type Staff } from "./context";
import { backToDept, gone, spawnLost } from "./customers";
import { assign, backText, free, home } from "./staff";

export type PersonalKind = "artem" | "client" | "nastya";
export type CardKey = PersonalKind | "artem2";
export type PersonalCard = {
  key: CardKey; who: string; role: string; said: string; options: [label: string, id: string][];
  voice: "angry" | "v-artem" | "v-artem2" | "v-nastya";
  duration: number; till: number; clock: string;
};
export type PersonalEntry = { time: string; who: string; said: string; answer: string; result: string };
export type Promise_ = { key: "artem2" | "note"; text: string; at: number; note?: string; done?: boolean };

export const FIRST_AFTER = 60, GAP_MIN = 300, GAP_SPREAD = 60, MAX_EACH = 2;
const PREPARE = 20, ANSWER = 15, ORDER: PersonalKind[] = ["artem", "client", "nastya"];

const CARDS: Record<CardKey, Pick<PersonalCard, "who" | "role" | "said" | "options" | "voice">> = {
  artem: { who: "Артём", role: "старший продавец, прибежал с выдачи", voice: "v-artem", said: "Заказ не могу найти, женщина ждёт. Пойдёшь?", options: [["Иду", "go"], ["Через пять минут", "later"], ["Реши сам", "self"]] },
  artem2: { who: "Артём", role: "старший продавец, прибежал с выдачи", voice: "v-artem2", said: "Ты говорил пять минут. Она уходит.", options: [["Иду сейчас", "go"], ["Извинись, перезвоним", "call"]] },
  client: { who: "Покупатель", role: "подошёл к тебе в зале", voice: "angry", said: "Вы старший? Я двадцать минут жду консультанта.", options: [["Давайте помогу сам", "me"], ["Настя, подойди", "nastya"], ["Сейчас подойдут", "wait"]] },
  nastya: { who: "Настя", role: "продавец, подошла сама", voice: "v-nastya", said: "Можно на обед? Я с девяти на ногах.", options: [["Иди", "go"], ["Через час, как схлынет", "later"], ["Спроси у Светы", "ask"]] },
};

export function meGo(ctx: HallCtx, k: DeptId) {
  const me = ctx.s.me;
  me.at = k;
  me.busy = null;
  me.sl = null;
  ctx.scene.walk(me.p, ...DEPT[k].staff, [-1, 0]);
}
/** Сотрудник подходит к игроку и ждёт ответа. */
export function approach(ctx: HallCtx, s: Staff, offset = 0) {
  s.hold = true;
  ctx.scene.walk(s.p, ctx.s.me.p.x + 0.9 + offset, ctx.s.me.p.z + 0.35, [-1, -0.3]);
}

export class Personal {
  card: PersonalCard | null = null;
  log: PersonalEntry[] = [];
  promises: Promise_[] = [];
  /** секунда смены, не раньше которой придёт следующее обращение */
  nextAt: number | null = null;
  private shown: Record<PersonalKind, number> = { artem: 0, client: 0, nastya: 0 };
  private order: number;
  private prepared = false;
  private customer: Customer | null = null;
  private artemAgain = false;

  /** shownBefore: сколько раз каждое уже показывали в этой смене (после перезагрузки страницы). */
  constructor(private ctx: HallCtx, shownBefore: Record<string, number> = {}) {
    for (const k of ORDER) this.shown[k] = Math.max(0, Math.min(MAX_EACH, Math.floor(Number(shownBefore[k]) || 0)));
    // продолжаем круг с того, кого показывали меньше
    this.order = ORDER.findIndex((k) => this.shown[k] === Math.min(...ORDER.map((q) => this.shown[q])));
  }
  get counts(): Record<PersonalKind, number> { return { ...this.shown }; }

  private kind(): PersonalKind | null {
    for (let n = 0; n < ORDER.length; n++) {
      const k = ORDER[(this.order + n) % ORDER.length];
      if (this.shown[k] < MAX_EACH) return k;
    }
    return null;
  }

  /** ringing: идёт звонок. waiting: кто-то из движка ждёт игрока в зале. */
  step(dt: number, elapsed: number, clock: string, ringing: boolean, waiting: boolean): PersonalCard | null {
    const t = this.ctx.s.t;
    if (this.card) {
      if (ringing) this.card.till += dt; // пока идёт звонок, карточка не сгорает
      else if (t > this.card.till) this.answer(-1);
      return null;
    }
    const busy = ringing || waiting;
    this.nextAt ??= elapsed + FIRST_AFTER + this.ctx.rnd() * GAP_SPREAD;
    for (const p of this.promises)
      if (p.key === "artem2" && !p.done && t >= p.at && !busy) {
        p.done = true;
        return lostOrder(this.ctx.s) ? this.come("artem2", clock) : null;
      }
    const kind = this.kind();
    if (!kind) return null;
    if (kind === "artem" && !this.prepared && elapsed >= this.nextAt - PREPARE && !this.ctx.s.customers.some((c) => c.lost && c.st !== "bye")) {
      this.prepared = true;
      spawnLost(this.ctx);
    }
    if (elapsed < this.nextAt || busy) return null;
    if (kind === "artem" && !lostOrder(this.ctx.s)) {
      // заказ уже нашли без игрока: это обращение пропускаем
      if (!this.ctx.s.customers.some((c) => c.lost && c.st !== "bye")) this.advance("artem", elapsed);
      return null;
    }
    if (kind === "nastya" && byName(this.ctx.s, "Настя")?.off) return null;
    this.advance(kind, elapsed);
    return this.come(kind, clock);
  }

  private advance(kind: PersonalKind, elapsed: number) {
    this.shown[kind]++;
    this.order = ORDER.indexOf(kind) + 1;
    this.prepared = false;
    this.nextAt = elapsed + GAP_MIN + this.ctx.rnd() * GAP_SPREAD;
  }

  private come(key: CardKey, clock: string): PersonalCard {
    const ctx = this.ctx, st = ctx.s;
    this.card = { key, ...CARDS[key], duration: ANSWER, till: st.t + ANSWER, clock };
    if (key === "artem" || key === "artem2") {
      const q = byName(st, "Артём")!;
      free(ctx, q);
      approach(ctx, q);
      tell(ctx, q, key === "artem2" ? "Иду к тебе: клиентка уходит" : "Иду к тебе: не могу найти заказ");
    } else if (key === "nastya") {
      const q = byName(st, "Настя")!;
      free(ctx, q);
      approach(ctx, q);
      tell(ctx, q, "Иду к тебе, есть вопрос");
    } else {
      this.customer = st.customers.filter((c) => c.st === "need" || c.st === "look").sort((a, b) => a.t - b.t)[0] ?? null;
      const c = this.customer;
      if (c) {
        c.st = "need"; c.me = true; c.t = 40; c.i = -1;
        ctx.scene.walk(c.p, st.me.p.x - 0.9, st.me.p.z + 0.3, [1, -0.3]);
      }
    }
    return this.card;
  }

  private lady() {
    const w = lostOrder(this.ctx.s);
    if (w) gone(this.ctx, w);
    this.ctx.s.foundAt = this.ctx.s.t;
  }

  /** n < 0: не ответил. */
  answer(n: number): boolean {
    const card = this.card;
    if (!card) return false;
    const ctx = this.ctx, st = ctx.s, o = n >= 0 ? card.options[n] : null;
    if (n >= 0 && !o) return false;
    const artem = card.key === "artem" || card.key === "artem2";
    let result: string;
    if (artem && !lostOrder(st)) {
      const who = st.foundBy;
      result = `Заказ уже ${who === "Настя" || who === "Света" ? "нашла" : "нашёл"} ${who || "коллега"}. Женщина забрала.`;
    } else if (!o) {
      result = card.who + (card.key === "nastya" ? " подождала и ушла." : " подождал и ушёл.");
      if (card.key === "client" && this.customer) gone(ctx, this.customer);
      if (artem) this.lady();
    } else result = this.apply(card.key, o[1]);
    this.log.push({ time: card.clock, who: card.who, said: card.said, answer: o ? o[0] : "не ответил", result });
    this.card = null;
    for (const s of st.staff)
      if (s.hold && (s.n === card.who)) {
        s.hold = false;
        if (!s.off) { home(ctx, s); tell(ctx, s, backText(ctx, s)); }
      }
    ctx.fx.toast(result);
    return true;
  }

  private apply(key: CardKey, id: string): string {
    const ctx = this.ctx, st = ctx.s;
    const note = (text: string, when: string) => this.promises.push({ key: "note", text, at: Infinity, note: when });
    switch (`${key}.${id}`) {
      case "artem.go": meGo(ctx, "out"); this.lady(); return "Заказ лежал в соседней ячейке: при раскладке отсканировали не тот номер. Женщина забрала.";
      case "artem.later":
        if (!this.artemAgain) { this.artemAgain = true; this.promises.push({ key: "artem2", text: "Артёму: подойти на выдачу", at: st.t + 18 }); }
        return "Артём кивнул и ушёл. Он вернётся.";
      case "artem.self": this.lady(); return "Артём нашёл заказ сам, но клиентка уже ушла.";
      case "artem2.go": meGo(ctx, "out"); this.lady(); return "Успел. Заказ в соседней ячейке, женщина забрала молча.";
      case "artem2.call": this.lady(); note("Клиентке: позвонить про заказ", "сегодня"); return "Она оставила телефон и ушла. Перезвонить нужно сегодня.";
      case "client.me": {
        const c = this.customer;
        if (c && SELL.includes(c.d) && c.st !== "bye") { backToDept(ctx, c); meGo(ctx, c.d); }
        return "Ты пошёл с ним в отдел.";
      }
      case "client.nastya": {
        const c = this.customer, q = byName(st, "Настя")!;
        if (c && c.st !== "bye" && SELL.includes(c.d) && !q.off) { backToDept(ctx, c); if (q.at !== c.d) assign(ctx, q, c.d); }
        return "Настя бросила витрину со смартфонами и подошла.";
      }
      case "client.wait": if (this.customer && this.customer.st !== "bye") gone(ctx, this.customer); return "Он постоял ещё и ушёл.";
      case "nastya.go": {
        const q = byName(st, "Настя")!;
        free(ctx, q);
        q.hold = false;
        q.off = true;
        q.offUntil = st.t + 200;
        ctx.scene.walk(q.p, 14, 4);
        tell(ctx, q, "Ушла на обед, вернусь через час");
        return "Настя ушла. В зале на одного меньше.";
      }
      case "nastya.later": note("Насте: отпустить на обед", "через час"); return "«Ладно». Устала, но услышала время.";
      default: return "«То есть мне ещё и договариваться?»";
    }
  }
}
