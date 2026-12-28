/** Правила честности зала: каждая проверка сверяется с координатами и падает, если правило нарушить. */
import { strict as assert } from "node:assert";
import { DEPT, type DeptId } from "./scene/dept";
import { makeHeadless } from "./scene/headless";
import { CXS, lostOrder, queue, type Customer } from "./sim/context";
import { addCustomer, spawnLost } from "./sim/customers";
import { HallSim } from "./sim/hall-sim";
import { counters, problem } from "./sim/report";
import { atQueue, atWindow } from "./hall-checks";

let count = 0;
const test = (name: string, f: () => void) => { f(); count++; console.log("ок:", name); };

function make(seed: string, target = 10) {
  const scene = makeHeadless(seed);
  const sim = new HallSim(scene, seed, { toast: () => {}, tell: () => {} });
  let sec = 0;
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds; i++) {
      sim.set({ elapsed: sec++, running: true, clock: "09:00", day: 0, customersTarget: target, busy: false });
      for (let q = 0; q < 10; q++) { sim.advance(0.1); each?.(); }
    }
  };
  /** крутить, пока не выполнится; false, если так и не выполнилось */
  const until = (done: () => boolean, seconds: number) => {
    for (let i = 0; i < seconds && !done(); i++) run(1);
    return done();
  };
  return { scene, sim, run, until };
}
const [NASTYA, OLEG, SVETA] = [0, 1, 2];
const dist = (p: { x: number; z: number }, x: number, z: number) => Math.hypot(p.x - x, p.z - z);

test("очередь: в счёте только те, кто стоит у кассы", () => {
  const { sim, run } = make("очередь-места");
  run(1);
  sim.surge(8);
  run(30, () => {
    for (const c of queue(sim.s)) assert.ok(atQueue(sim.s, c), `в очереди, но стоит не там: ${c.p.x.toFixed(1)};${c.p.z.toFixed(1)}`);
  });
  assert.ok(queue(sim.s).length >= 3, "очередь всё-таки собралась");
});

test("потерянный заказ виден только с прихода покупательницы к окну", () => {
  const { sim, run } = make("потерянный");
  run(1);
  spawnLost(sim.ctx);
  const lady = sim.s.customers.find((c) => c.lost)!;
  let before = 0;
  for (let i = 0; i < 600 && lady.st !== "pick0"; i++) {
    assert.equal(lostOrder(sim.s), undefined, "заказ «потерян» раньше прихода");
    assert.notEqual(problem(sim.s, "out")[1], "Не могут найти заказ");
    assert.notEqual(counters(sim.s)[3].level, 2);
    before++;
    sim.set({ elapsed: 1 + i / 10, running: true });
    sim.advance(0.1);
  }
  assert.ok(before > 30, `от двери до окна она идёт (${before} шагов)`);
  assert.equal(lady.st, "pick0");
  assert.ok(lady.w != null && atWindow(lady), "pick0 только у окна");
});

test("обращение Артёма ждёт, пока покупательница дойдёт до окна", () => {
  const { sim, run, until } = make("артём");
  const lady = () => sim.s.customers.find((c) => c.lost);
  assert.ok(until(() => !!lady(), 200), "покупательница вышла");
  const walker = lady()!.p as unknown as { sp: number }, speed = walker.sp;
  walker.sp = 0.02; // задерживается в пути дольше, чем до срока обращения
  run(120);
  assert.ok(sim.s.t > sim.personal.nextAt!, "срок обращения уже прошёл");
  assert.equal(lady()!.st, "go");
  assert.equal(sim.card, null, "карточка есть, а женщина ещё идёт");
  walker.sp = speed;
  assert.ok(until(() => !!sim.card, 60), "обращение пришло");
  assert.equal(sim.card!.key, "artem");
  assert.ok(atWindow(lostOrder(sim.s)!), "женщина у окна");
});

test("ушедший кассир освобождает аппарат, двое новых получают оба", () => {
  const { sim, run } = make("аппараты");
  run(1);
  const s = sim.s.staff;
  assert.equal(s[SVETA].cx, 0);
  sim.put(SVETA, "tv");
  assert.equal(s[SVETA].cx, null, "аппарат не освобождён");
  sim.put(NASTYA, "cash");
  sim.put(OLEG, "cash");
  assert.deepEqual([s[NASTYA].cx, s[OLEG].cx].sort(), [0, 1]);
  run(30);
  for (const n of [NASTYA, OLEG]) assert.ok(dist(s[n].p, CXS[s[n].cx!], 0) < 0.8, `${s[n].n} не у своего аппарата`);
});

test("на кассу не больше двух", () => {
  const { sim, run } = make("двое на кассе");
  run(1);
  assert.equal(sim.sendToCash(), true);
  assert.equal(sim.sendToCash(), false);
  assert.equal(sim.s.staff.filter((q) => q.at === "cash").length, 2);
});

test("тому, кто ждёт ответа игрока, дел не дают", () => {
  const { sim, run } = make("занят разговором");
  run(1);
  sim.visitors.add({ id: "n", name: "Настя", role: "продавец", text: "…" });
  const q = sim.s.staff[NASTYA];
  sim.put(NASTYA, "tv");
  sim.job(NASTYA, "stock");
  assert.deepEqual([q.at, q.job, q.hold], ["ph", null, true]);
});

test("свободные сотрудники ходят по другим отделам, а не стоят", () => {
  const { sim, run } = make("простой", 7);
  run(1);
  const q = sim.s.staff[OLEG], depts = new Set<string>();
  let far = 0;
  const [x, z] = DEPT.tv.staff;
  run(600, () => { depts.add(q.rv ?? q.at!); far = Math.max(far, dist(q.p, x, z)); });
  assert.ok(depts.size >= 2, `Олег побывал только в ${Array.from(depts).join()}`);
  assert.ok(far > 5, `Олег не отходил дальше ${far.toFixed(1)} м`);
});

test("назначенный возвращается, когда в его отделе ждут, и отдел за ним", () => {
  const { sim, run } = make("возврат", 7);
  run(1);
  const q = sim.s.staff[OLEG], k: DeptId = "big";
  sim.put(OLEG, k);
  const [x, z] = DEPT[k].staff;
  const away = () => !!q.rv && !q.p.path.length && dist(q.p, x, z) > 5;
  let waiter: Customer | null = null, asked = 0, taken = -1;
  run(900, () => {
    assert.equal(q.at, k, "отдел назначенного сменился");
    if (waiter) {
      if (taken < 0 && q.busy === waiter) taken = sim.s.t - asked;
      return;
    }
    if (!away()) return;
    // пока он гуляет, в его отделе кто-то встал и ждёт
    waiter = addCustomer(sim.ctx, k);
    waiter.i = 0;
    sim.ctx.scene.place(waiter.p, ...DEPT[k].spots[0]);
    waiter.st = "need";
    waiter.t = 90;
    asked = sim.s.t;
  });
  assert.ok(waiter, "назначенный уходил прогуляться");
  assert.ok(taken >= 0 && taken < 20, `не взял ждущего после прогулки (${taken} с)`);
});

test("счётчик личных обращений переживает перезагрузку", () => {
  const first = make("перезагрузка");
  assert.ok(first.until(() => !!first.sim.card, 200));
  const shown = first.sim.personal.counts;
  assert.deepEqual(Object.values(shown), [1, 0, 0]);
  const scene = makeHeadless("после");
  const again = new HallSim(scene, "после", { toast: () => {}, tell: () => {} }, false, { artem: 2, client: 2, nastya: 1, лишнее: 9 } as Record<string, number>);
  const keys: string[] = [];
  for (let sec = 0; sec < 2000; sec++) {
    again.set({ elapsed: sec, running: true, clock: "09:00", customersTarget: 12 });
    again.advance(1);
    if (again.card && !keys.includes(`${again.card.key}${sec >> 6}`)) keys.push(`${again.card.key}${sec >> 6}`);
  }
  assert.ok(keys.length && keys.every((key) => key.startsWith("nastya")), `показаны снова: ${keys.join()}`);
  assert.deepEqual(again.personal.counts, { artem: 2, client: 2, nastya: 2 });
});

test("посетитель отмечен дошедшим только по приходу", () => {
  const { sim, run } = make("дошёл");
  run(1);
  sim.visitors.add({ id: "v", name: "Мария Петрова", role: "покупатель", text: "…" });
  const v = sim.visitors.list[0];
  sim.advance(0.1);
  assert.equal(v.arrived, false);
  run(30);
  assert.equal(v.arrived, true);
  assert.ok(dist(v.p, sim.s.me.p.x, sim.s.me.p.z) < 2);
});

console.log("тестов правил:", count);
