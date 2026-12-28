/** Прогон зала без WebGL и без DOM, время идёт по команде теста. */
import { strict as assert } from "node:assert";
import { NavGrid, type Box } from "./scene/crowd";
import DATA from "./scene/scene.json";
import { DEPT } from "./scene/dept";
import { makeHeadless } from "./scene/headless";
import type { Actor } from "./scene/types";
import { crew, need, queue } from "./sim/context";
import { atQueue, atWindow } from "./hall-checks";
import { HallSim, STEP, crowdTarget, daypartOf } from "./sim/hall-sim";

const grid = new NavGrid(DATA.occ as unknown as Box[]);
const clockAt = (s: number) => {
  const m = 540 + Math.floor((s * 720) / 2400);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
let count = 0;
const test = (name: string, f: () => void) => { f(); count++; console.log("ок:", name); };

function make(seed: string, readOnly = false) {
  const scene = makeHeadless(seed), messages: string[] = [];
  const sim = new HallSim(scene, seed, { toast: (t) => messages.push(t), tell: (n, t) => messages.push(`${n}: ${t}`) }, readOnly);
  return { scene, sim, messages };
}
/** Одна смена: раз в секунду вход «от движка», внутри секунды зал идёт мелкими шагами. */
function shift(seed: string, seconds: number, each?: (sim: HallSim, second: number) => void, readOnly = false) {
  const hall = make(seed, readOnly), { sim } = hall;
  for (let sec = 0; sec < seconds; sec++) {
    const clock = clockAt(sec);
    sim.set({ elapsed: sec, running: true, clock, day: daypartOf(clock), customersTarget: 8 + ((sec / 120) | 0) % 23, busy: false });
    sim.advance(1);
    each?.(sim, sec);
  }
  return hall;
}
const snapshot = (sim: HallSim) => JSON.stringify([
  sim.s.customers.map((c) => [c.st, c.d, c.p.x.toFixed(3), c.p.z.toFixed(3)]),
  sim.s.staff.map((s) => [s.n, s.at, s.p.x.toFixed(3), s.p.z.toFixed(3)]),
  sim.s.stats, sim.personal.log,
]);

for (const seed of ["смена 1", "смена 2", "смена 3", "DNS-4817"]) {
  test(`40 минут смены, ${seed}: правила зала держатся`, () => {
    const inFurniture: string[] = [];
    const still = new Map<Actor, { x: number; z: number; for: number }>();
    let worstStill = 0, most = 0, longestWait = 0, cards = 0, lastCard = "";
    const waits = new Map<object, number>();
    const { sim } = shift(seed, 2400, (sim, sec) => {
      const { s } = sim;
      for (const c of queue(s)) assert.ok(atQueue(s, c), `в очереди только те, кто у кассы (${seed}, ${sec} с: ${c.p.x.toFixed(1)};${c.p.z.toFixed(1)})`);
      for (const c of need(s))
        assert.ok(DEPT[c.d].spots.some(([x, z]) => Math.hypot(c.p.x - x, c.p.z - z) < 1), `ждущий продавца стоит в своём отделе (${seed}, ${sec} с)`);
      for (const c of s.customers)
        if (c.st === "pick0" || (c.st === "pick" && c.w != null && !c.p.path.length)) assert.ok(atWindow(c), `ждущий заказ у окна выдачи (${seed}, ${sec} с)`);
      const all = [...s.customers.map((c) => c.p), ...s.staff.map((q) => q.p), s.me.p];
      for (const p of all) {
        if (!grid.isFree(p.x, p.z)) inFurniture.push(`${sec} с: ${p.name} ${p.x.toFixed(2)};${p.z.toFixed(2)}`);
        const was = still.get(p);
        // идёт по пути, но с места не сходит: застрял
        if (p.path.length && was && Math.hypot(was.x - p.x, was.z - p.z) < 0.05) worstStill = Math.max(worstStill, ++was.for);
        else still.set(p, { x: p.x, z: p.z, for: 0 });
      }
      for (const c of s.customers) {
        if (c.st !== "need") { waits.delete(c); continue; }
        waits.set(c, (waits.get(c) ?? 0) + 1);
        longestWait = Math.max(longestWait, waits.get(c)!);
      }
      most = Math.max(most, s.customers.length);
      const key = sim.card ? `${sim.card.key} ${sim.card.clock}` : "";
      if (key && key !== lastCard) { cards++; assert.ok(sec >= 60, "обращения не раньше 60-й секунды"); }
      lastCard = key;
    });
    assert.deepEqual(inFurniture.slice(0, 5), [], "никто не стоит в мебели");
    assert.ok(worstStill <= 5, `никто не застрял (стоял с путём ${worstStill} с)`);
    assert.ok(most <= 60, `толпа не растёт без предела (${most})`);
    assert.ok(longestWait <= 45, `ждущий не висит вечно (${longestWait} с)`);
    assert.ok(cards >= 4 && cards <= 8, `личные обращения раз в 5–6 минут (${cards} за 40 минут)`);
    assert.ok(Object.values(sim.s.stats).reduce((n, d) => n + d.buy, 0) > 20, "в отделах покупают");
  });
}

test("то же семя даёт тот же зал, другое семя другой", () => {
  const a = shift("повтор", 600).sim, b = shift("повтор", 600).sim, c = shift("другое", 600).sim;
  assert.equal(snapshot(a), snapshot(b));
  assert.notEqual(snapshot(a), snapshot(c));
});

test("назначенный игроком остаётся за отделом", () => {
  const n = 1; // Олег
  const { sim } = shift("назначение", 900, (sim, sec) => {
    if (sec === 30) sim.put(n, "big");
    if (sec > 30) assert.equal(sim.s.staff[n].at, "big", `Олег ушёл из отдела на ${sec} с`);
  });
  assert.equal(sim.s.staff[n].mine, true);
});

test("на паузе всё стоит", () => {
  const { sim } = shift("пауза", 120);
  const before = snapshot(sim), t = sim.s.t;
  sim.set({ running: false, elapsed: 120 });
  for (let i = 0; i < 600; i++) sim.advance(STEP);
  assert.equal(snapshot(sim), before);
  assert.equal(sim.s.t, t);
});

test("обращения не приходят во время звонка и пока ждёт посетитель", () => {
  const { sim } = make("занят");
  for (let sec = 0; sec < 900; sec++) {
    sim.set({ elapsed: sec, running: true, clock: clockAt(sec), customersTarget: 18, busy: sec < 450 });
    if (sec === 450) sim.visitors.add({ id: "v", name: "Мария Петрова", role: "покупатель", text: "Здравствуйте" });
    sim.advance(1);
    assert.equal(sim.card, null, `обращение на ${sec} с`);
  }
  sim.visitors.done("v");
  let came = false;
  for (let sec = 900; sec < 1000 && !came; sec++) {
    sim.set({ elapsed: sec });
    sim.advance(1);
    came = !!sim.card;
  }
  assert.ok(came, "после ожидания обращение приходит");
});

test("каждое обращение не чаще двух раз; без ответа карточка уходит сама", () => {
  const { sim } = shift("долгая", 3000);
  const who = sim.personal.log.map((e) => e.who);
  for (const name of ["Артём", "Покупатель", "Настя"]) {
    const firsts = sim.personal.log.filter((e) => e.who === name && !e.said.startsWith("Ты говорил")).length;
    assert.ok(firsts >= 1 && firsts <= 2, `${name}: ${firsts}`);
  }
  assert.ok(who.length >= 3);
  assert.ok(sim.personal.log.every((e) => e.answer === "не ответил"));
});

test("на все варианты ответа зал отвечает без ошибок", () => {
  for (let option = 0; option < 3; option++) {
    let answered = 0;
    const { sim } = shift(`ответы ${option}`, 1800, (sim) => {
      if (sim.card && sim.personal.answer(Math.min(option, sim.card.options.length - 1))) answered++;
    });
    assert.ok(answered >= 3, `вариант ${option}: ${answered}`);
    assert.ok(sim.personal.log.every((e) => e.result));
    assert.ok(sim.s.staff.every((s) => !s.hold), "никто не остался стоять возле игрока");
  }
});

test("посетитель подходит, ждёт и уходит", () => {
  const { sim, scene } = make("посетитель");
  sim.set({ running: true, customersTarget: 10, elapsed: 0 });
  const before = scene.people.size;
  sim.visitors.add({ id: "v1", name: "Мария Петрова", role: "покупатель", text: "…" });
  sim.visitors.add({ id: "v1", name: "Мария Петрова", role: "покупатель", text: "…" });
  assert.equal(sim.visitors.list.length, 1);
  assert.equal(scene.people.size, before + 1);
  const v = sim.visitors.list[0];
  for (let i = 0; i < 30; i++) sim.advance(1);
  assert.ok(Math.hypot(v.p.x - sim.s.me.p.x, v.p.z - sim.s.me.p.z) < 2.5, "подошёл к игроку");
  sim.visitors.add({ id: "v2", name: "Настя Логинова", role: "продавец", text: "…" });
  assert.equal(sim.visitors.list[1].staff?.n, "Настя");
  sim.visitors.done("v1");
  sim.visitors.done("v2");
  for (let i = 0; i < 60; i++) sim.advance(1);
  assert.equal(sim.visitors.list.length, 0);
  assert.ok(!scene.people.has(v.p as never), "гость вышел из магазина");
  assert.equal(sim.s.staff.find((s) => s.n === "Настя")!.hold, false);
});

test("очередь, второй на кассе, метки зон", () => {
  const { sim } = make("очередь");
  sim.set({ running: true, customersTarget: 18, elapsed: 0 });
  sim.surge(8);
  for (let i = 0; i < 12; i++) sim.advance(1);
  assert.ok(sim.s.customers.filter((c) => c.st === "q" || c.st === "pay").length >= 4);
  assert.equal(sim.sendToCash(), true);
  assert.ok(crew(sim.s, "cash").length >= 2);
  assert.equal(sim.zoneFor("склад"), "wh");
  assert.equal(sim.zoneFor("выдача"), "out");
  assert.equal(sim.zoneFor("начальство"), null);
  assert.ok(["tv", "pc", "big", "ph", "acc"].includes(sim.zoneFor("торговый_зал")!));
  sim.mark("m", "начальство", "отчёт");
  sim.mark("m2", "склад", "приёмка");
  assert.deepEqual(sim.marks.map((m) => [m.id, m.dept]), [["m2", "wh"]]);
  sim.unmark("m2");
  assert.equal(sim.marks.length, 0);
});

test("оценщику личные обращения не приходят", () => {
  const { sim } = shift("просмотр", 900, (sim) => assert.equal(sim.card, null), true);
  assert.equal(sim.personal.log.length, 0);
});

test("число людей и время суток", () => {
  assert.deepEqual([2, 7, 18, 30, 60, NaN].map(crowdTarget), [7, 7, 18, 30, 30, 17]);
  assert.deepEqual(["09:00", "11:59", "12:00", "16:59", "17:00"].map(daypartOf), [0, 0, 1, 1, 2]);
});

console.log("тестов зала:", count);
