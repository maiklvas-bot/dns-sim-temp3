/** StoreHall целиком на подставных окне и сцене: события, пауза и то, что dispose снимает всё. */
import { strict as assert } from "node:assert";
import type { HallAssets } from "./assets";
import { StoreHall, type HallEnv, type HallUpdate } from "./hall";
import { makeHeadless } from "./scene/headless";
import type { HallViewLike, ViewHandlers } from "./view/hall-view";

const assets: HallAssets = {
  people: "", fallback: "fallback.jpg", portraits: { client: "", director: "" },
  bg: { all: "", tv: "", pc: "", big: "", ph: "", acc: "", cash: "", out: "", wh: "" },
  sounds: { angry: "angry", hall: "hall", "v-artem": "v-artem", "v-artem2": "v-artem2", "v-nastya": "v-nastya" },
};

function fakeTarget() {
  const set = new Set<string>();
  return {
    set,
    addEventListener: (name: string, f: unknown) => { set.add(`${name}:${String((f as { name?: string }).name)}`); },
    removeEventListener: (name: string, f: unknown) => { set.delete(`${name}:${String((f as { name?: string }).name)}`); },
  };
}

function fake() {
  let now = 0, id = 0;
  const frames = new Map<number, (now: number) => void>(), timers = new Map<number, () => void>();
  const keys = fakeTarget(), canvas = fakeTarget(), playing = new Set<string>();
  const state = { watching: 0, viewDisposed: 0, sceneDisposed: 0, toasts: [] as string[], handlers: null as ViewHandlers | null };
  const env: Partial<HallEnv> = {
    createView(_container, handlers) {
      state.handlers = handlers;
      const view: HallViewLike = {
        canvas: canvas as unknown as HTMLCanvasElement,
        setTheme() {}, setFallback() {}, update() {}, frame() {}, tell() {},
        toast: (t) => state.toasts.push(t),
        dispose: () => { state.viewDisposed++; },
      };
      return view;
    },
    createScene(_canvas, _assets, seed) {
      const scene = makeHeadless(seed);
      const dispose = scene.dispose;
      scene.dispose = () => { state.sceneDisposed++; dispose(); };
      return scene;
    },
    keys: keys as unknown as HallEnv["keys"],
    raf: (f) => { frames.set(++id, f); return id; },
    caf: (n) => { frames.delete(n); },
    setTimeout: (f) => { timers.set(++id, f); return id; },
    clearTimeout: (n) => { timers.delete(n); },
    now: () => now,
    createAudio: (url) => ({
      loop: false, volume: 1, currentTime: 0, onended: null,
      get paused() { return !playing.has(url); },
      play: () => { playing.add(url); return Promise.resolve(); },
      pause: () => { playing.delete(url); },
    }),
    watch: () => { state.watching++; return () => { state.watching--; }; },
    pixelRatio: () => 1,
  };
  /** прокрутить секунды настоящего времени кадрами по 50 мс */
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 20; i++) {
      now += 50;
      const due = Array.from(frames.entries());
      frames.clear();
      for (const [, f] of due) f(now);
    }
  };
  return { env, run, frames, timers, keys, canvas, playing, state };
}

const input = (elapsed: number, more: Partial<HallUpdate> = {}): Partial<HallUpdate> =>
  ({ elapsed, running: true, clock: "09:00", day: 0, customersTarget: 18, sound: true, theme: "dark", scale: 1, back: false, ...more });

function open(readOnly = false) {
  const f = fake();
  const hall = new StoreHall({} as HTMLElement, { seed: "тест", readOnly, assets, env: f.env });
  const seen = { ready: 0, progress: 0, hot: 0, personal: 0, visitors: [] as string[] };
  hall.on("ready", () => seen.ready++);
  hall.on("progress", () => seen.progress++);
  hall.on("hot", () => seen.hot++);
  hall.on("personal", () => seen.personal++);
  hall.on("openVisitor", (v) => seen.visitors.push(v));
  return { ...f, hall, seen };
}

/* обычная смена: события, карточка, пауза, посетитель */
const a = open();
a.hall.update(input(0));
a.run(5);
assert.equal(a.seen.ready, 1);
assert.ok(a.playing.has("hall"), "гул зала играет");
a.hall.visitor({ id: "v1", name: "Мария Петрова", role: "покупатель", text: "…" });
a.state.handlers!.act("listen");
assert.deepEqual(a.seen.visitors, ["v1"]);
a.hall.visitorDone("v1");
a.hall.mark("z", "склад", "Приёмка");
a.state.handlers!.act("tag:wh");
assert.deepEqual(a.seen.visitors, ["v1", "z"]);
a.hall.unmark("z");
assert.ok(a.seen.hot >= 1);

a.hall.update(input(200));
for (let s = 0; s < 60 && !a.seen.personal; s++) { a.hall.update(input(200 + s)); a.run(1); }
assert.equal(a.seen.personal, 1, "о показанном обращении сообщено сразу");
assert.deepEqual(Object.values(a.hall.summary().shown), [1, 0, 0]);
a.run(20);
assert.equal(a.seen.personal, 2, "без ответа карточка закрылась, и об этом сообщено");
assert.ok(a.hall.summary().log.length === 1);

a.hall.update(input(300, { running: false }));
assert.equal(a.playing.size, 0, "на паузе тихо");
const before = JSON.stringify(a.hall.summary());
a.run(30);
assert.equal(JSON.stringify(a.hall.summary()), before, "на паузе зал стоит");

/* dispose из обработчика события: звук после него не заводится */
const d = open();
d.hall.on("hot", () => d.hall.dispose());
d.hall.update(input(0));
d.run(5);
assert.deepEqual([d.state.viewDisposed, d.playing.size, d.frames.size], [1, 0, 0]);

/* dispose: ничего не остаётся */
a.hall.update(input(301));
assert.ok(a.frames.size && a.keys.set.size && a.canvas.set.size);
a.hall.dispose();
a.hall.dispose();
assert.deepEqual([a.frames.size, a.timers.size, a.keys.set.size, a.canvas.set.size, a.state.watching, a.playing.size], [0, 0, 0, 0, 0, 0]);
assert.deepEqual([a.state.viewDisposed, a.state.sceneDisposed], [1, 1]);
a.hall.update(input(400));
a.hall.surge(8);
a.hall.visitor({ id: "после", name: "Кто-то", role: "", text: "" });
a.run(2);
assert.equal(a.frames.size, 0);

/* таймер голоса, не успевший сработать, тоже снимается */
const b = open();
b.hall.update(input(0));
for (let s = 0; s < 400 && !b.timers.size; s++) { b.hall.update(input(s)); b.run(1 / 4); }
assert.equal(b.timers.size, 1, "голос ждёт своего таймера");
b.hall.dispose();
assert.equal(b.timers.size, 0);

/* оценщик: тихо и без обращений */
const c = open(true);
for (let s = 0; s < 600; s++) { c.hall.update(input(s)); c.run(1 / 2); }
assert.equal(c.playing.size, 0);
assert.equal(c.hall.summary().log.length, 0);
c.hall.dispose();

console.log("ок: StoreHall — события, пауза, dispose, режим просмотра");
