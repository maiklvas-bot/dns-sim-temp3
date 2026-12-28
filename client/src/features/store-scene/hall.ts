/**
 * Зал живого магазина на первом мониторе. Свой DOM внутри контейнера (1920×1080, масштаб задаёт хозяин),
 * вход: update() из движка смены, выход: события. На балл, сроки и расписание не влияет.
 */
import type { HallAssets } from "./assets";
import { createHallAudio, type Sound } from "./audio";
import { DEPT, type DeptId } from "./scene/dept";
import { makeHeadless } from "./scene/headless";
import type { HallScene } from "./scene/types";
import { DEPT_IDS, queue, type JobKind } from "./sim/context";
import { HallSim, type SimInput } from "./sim/hall-sim";
import type { PersonalEntry } from "./sim/personal";
import { problem } from "./sim/report";
import type { VisitorInput } from "./sim/visitors";
import { createHallView, type HallViewLike, type ViewHandlers, type ViewModel } from "./view/hall-view";
import { zoneAt } from "./view/tags";

export type HallTheme = "dark" | "light";
export type HallUpdate = SimInput & {
  sound: boolean;
  theme: HallTheme;
  /** масштаб блока 1920×1080 на экране: по нему выбирается чёткость canvas */
  scale: number;
  /** монитор на заднем плане: тише, грубее, клавиши не слушаем */
  back: boolean;
  /** секунд смены осталось и всего; без них у часов нет полосы */
  left: number | null;
  total: number | null;
};
export type HotState = {
  zones: { dept: DeptId; name: string; text: string }[];
  /** карточка посетителя появляется сразу; arrived говорит, дошёл ли он */
  waiting: { id: string; name: string; arrived: boolean }[];
  /** до трёх меток зала словами: для журнала звонков */
  labels: string[];
};
export type PersonalSummary = {
  log: PersonalEntry[]; bought: number; left: number;
  /** сколько раз показано каждое обращение: хранит хозяин и отдаёт в shownPersonal */
  shown: Record<string, number>;
};
export type HallEvents = { hot: HotState; openVisitor: string; progress: number; ready: void; personal: PersonalSummary };

export type HallEnv = {
  createView(container: HTMLElement, handlers: ViewHandlers): HallViewLike;
  createScene(canvas: HTMLCanvasElement, assets: HallAssets, seed: string): HallScene | Promise<HallScene>;
  /** где слушать клавиши */
  keys: Pick<Window, "addEventListener" | "removeEventListener">;
  raf(f: (now: number) => void): number;
  caf(id: number): void;
  setTimeout(f: () => void, ms: number): number;
  clearTimeout(id: number): void;
  now(): number;
  createAudio(url: string): Sound;
  /** сообщает, виден ли элемент; возвращает отписку */
  watch(e: Element, f: (visible: boolean) => void): () => void;
  pixelRatio(): number;
};
export type StoreHallOptions = {
  /** номер или код смены: от него случайность зала */
  seed: string;
  /** материалы зала; index.ts подставляет свои */
  assets: HallAssets;
  /** что уже показывали в этой смене, из события personal */
  shownPersonal?: Record<string, number>;
  /** оценщик: только смотреть, без звуков и личных обращений */
  readOnly?: boolean;
  env?: Partial<HallEnv>;
};

export function hasWebGL2(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

const browserEnv = (): HallEnv => ({
  createView: createHallView,
  async createScene(canvas, assets, seed) {
    if (hasWebGL2()) {
      try {
        const { makeScene } = await import("./scene/scene"); // three грузится только здесь
        return makeScene(canvas, assets, seed);
      } catch (e) {
        console.warn("Зал без 3D:", e);
      }
    }
    return makeHeadless(seed);
  },
  keys: typeof window === "undefined" ? (undefined as never) : window,
  raf: (f) => window.requestAnimationFrame(f),
  caf: (id) => window.cancelAnimationFrame(id),
  setTimeout: (f, ms) => window.setTimeout(f, ms),
  clearTimeout: (id) => window.clearTimeout(id),
  now: () => performance.now(),
  createAudio: (url) => new Audio(url),
  watch(e, f) {
    if (!window.IntersectionObserver) return () => {};
    const io = new IntersectionObserver((list) => f(list[list.length - 1].isIntersecting));
    io.observe(e);
    return () => io.disconnect();
  },
  pixelRatio: () => window.devicePixelRatio || 1,
});

const READY_TIMEOUT = 25_000;
const minutesOf = (clock: string) => { const [h, m] = clock.split(":").map(Number); return h * 60 + m; };

export class StoreHall {
  private env: HallEnv;
  private view: HallViewLike;
  private audio: ReturnType<typeof createHallAudio>;
  private scene: HallScene | null = null;
  private sim: HallSim | null = null;
  private pending: (() => void)[] = [];
  private listeners: { [K in keyof HallEvents]?: Set<(v: HallEvents[K]) => void> } = {};
  private input: HallUpdate = { elapsed: 0, running: false, clock: "09:00", day: 0, customersTarget: 17, busy: false, sound: false, theme: "dark", scale: 1, back: false, left: null, total: null };
  private got: Partial<HallUpdate> = {};
  private portraits = new Map<string, string>();
  private worker: number | null = null;
  private hovered: DeptId | null = null;
  private frameId = 0;
  private voiceTimer: number | undefined;
  private unwatch: () => void;
  private visible = true;
  private dead = false;
  private last: number;
  private idle = 0;
  private uiAge = 1;
  private lowQuality = 0;
  private frameMs = 30;
  private frames = 0;
  private started: number;
  private progress = -1;
  private isReady = false;
  private cardKey = "";
  private personalKey = "";
  private hotKey = "";
  private clockStart: { elapsed: number; minutes: number } | null = null;
  private minutesPerSecond = 0.3;
  readonly readOnly: boolean;

  constructor(container: HTMLElement, private options: StoreHallOptions) {
    this.env = { ...browserEnv(), ...options.env };
    this.readOnly = !!options.readOnly;
    this.audio = createHallAudio(options.assets.sounds, this.env.createAudio);
    this.view = this.env.createView(container, {
      act: (a) => this.act(a),
      point: (x, y) => { if (this.sim && this.scene && !this.sim.s.dep) this.act(`tag:${zoneAt(this.scene, x, y)}`); },
      hover: (x, y, tag) => {
        const k = tag ?? (x >= 0 && this.scene && !this.sim?.s.dep ? zoneAt(this.scene, x, y) : null);
        if (k !== this.hovered) { this.hovered = k; this.render(); }
      },
      leave: () => { if (this.hovered) { this.hovered = null; this.render(); } },
    });
    this.view.setTheme(this.input.theme);
    this.unwatch = this.env.watch(this.view.canvas, (v) => { this.visible = v; this.sounds(); });
    this.env.keys.addEventListener("keydown", this.onKey as EventListener);
    this.view.canvas.addEventListener("webglcontextlost", this.onLost);
    this.last = this.started = this.env.now();
    const made = this.env.createScene(this.view.canvas, options.assets, options.seed);
    if (made instanceof Promise) made.then((s) => this.start(s), (e) => { console.warn("Зал:", e); this.start(makeHeadless(options.seed)); });
    else this.start(made);
    this.frameId = this.env.raf(this.loop);
  }

  private start(scene: HallScene) {
    if (this.dead) { scene.dispose(); return; }
    this.scene = scene;
    this.view.setFallback(scene.gl ? null : this.options.assets.fallback);
    scene.day(this.input.day);
    this.sim = new HallSim(scene, this.options.seed, {
      toast: (t) => this.view.toast(t),
      tell: (n, t) => this.view.tell(n, t),
    }, this.readOnly, this.options.shownPersonal);
    this.sim.set(this.got);
    this.resize();
    this.pending.splice(0).forEach((f) => f());
    this.camera();
    scene.aim(0.0001);
    this.render();
  }
  private whenStarted(f: () => void) {
    if (this.dead) return;
    if (this.sim) f();
    else this.pending.push(f);
  }

  on<K extends keyof HallEvents>(name: K, f: (v: HallEvents[K]) => void): () => void {
    const set = (this.listeners[name] ??= new Set() as never) as Set<(v: HallEvents[K]) => void>;
    set.add(f);
    return () => { set.delete(f); };
  }
  private emit<K extends keyof HallEvents>(name: K, v: HallEvents[K]) {
    (this.listeners[name] as Set<(v: HallEvents[K]) => void> | undefined)?.forEach((f) => f(v));
  }

  update(input: Partial<HallUpdate>) {
    if (this.dead) return;
    const was = this.input;
    this.input = { ...was, ...input };
    Object.assign(this.got, input);
    if (input.clock && input.elapsed != null) this.rate(input.elapsed, minutesOf(input.clock));
    this.sim?.set(input);
    if (this.input.theme !== was.theme) this.view.setTheme(this.input.theme);
    if (this.input.scale !== was.scale || this.input.back !== was.back) this.resize();
    if (this.input.day !== was.day) this.scene?.day(this.input.day);
    this.sounds();
    this.render();
  }
  private rate(elapsed: number, minutes: number) {
    this.clockStart ??= { elapsed, minutes };
    const d = elapsed - this.clockStart.elapsed;
    if (d >= 30 && minutes > this.clockStart.minutes) this.minutesPerSecond = (minutes - this.clockStart.minutes) / d;
  }

  /** Шаги: кто-то подошёл. Когда звучать, решает хозяин (не поверх звонка и речи). */
  steps() { if (!this.dead && !this.readOnly) this.audio.steps(); }
  /** В тексте сигнала сказано про очередь: она появляется у кассы. */
  surge(n: number) { this.whenStarted(() => this.sim!.surge(n)); }
  sendToCash() { this.whenStarted(() => { this.sim!.sendToCash(); this.render(); }); }
  visitor(v: VisitorInput) { this.whenStarted(() => { this.sim!.visitors.add(v); this.render(); }); }
  visitorDone(id: string) { this.whenStarted(() => { this.sim!.visitors.done(id); this.render(); }); }
  /** Метка сигнала движка у отдела его зоны; для начальства метки нет. */
  mark(id: string, zone: string, text: string) { this.whenStarted(() => { this.sim!.mark(id, zone, text); this.render(); }); }
  unmark(id: string) { this.whenStarted(() => { this.sim!.unmark(id); this.render(); }); }

  hot(): HotState {
    const sim = this.sim;
    if (!sim) return { zones: [], waiting: [], labels: [] };
    const zones = DEPT_IDS.flatMap((dept) => {
      const [level, text] = problem(sim.s, dept);
      return level === 2 ? [{ dept, name: DEPT[dept].n, text }] : [];
    });
    const waiting = sim.visitors.list.map((v) => ({ id: v.id, name: v.name, arrived: v.arrived }));
    return { zones, waiting, labels: zones.slice(0, 3).map((z) => `${z.name}: ${z.text[0].toLowerCase()}${z.text.slice(1)}`) };
  }
  summary(): PersonalSummary {
    const sim = this.sim;
    if (!sim) return { log: [], bought: 0, left: 0, shown: { ...this.options.shownPersonal } };
    const all = Object.values(sim.s.stats);
    return { log: [...sim.personal.log], bought: all.reduce((n, d) => n + d.buy, 0), left: all.reduce((n, d) => n + d.left, 0), shown: sim.personal.counts };
  }

  private act(action: string) {
    const sim = this.sim;
    if (!sim || this.dead) return;
    const [kind, arg] = action.split(":"), s = sim.s;
    const paused = () => { if (!s.running) this.view.toast("Смена на паузе. Пойдёт, когда продолжишь"); };
    if (kind === "tag") {
      const mark = sim.marks.find((m) => m.dept === arg);
      if (mark) this.emit("openVisitor", mark.id);
      else { this.worker = null; s.dep = arg as DeptId; }
    } else if (kind === "worker") {
      this.worker = Number(arg);
      s.dep = s.staff[this.worker].at;
    } else if (kind === "close") {
      this.worker = null;
      s.dep = null;
    } else if (kind === "voice") {
      if (sim.card) this.voice(sim.card.voice, 0);
    } else if (this.readOnly) return;
    else if (kind === "send" && this.worker != null) {
      sim.put(this.worker, arg as DeptId);
      this.worker = null;
      s.dep = arg as DeptId;
      paused();
    } else if (kind === "job" && this.worker != null) {
      sim.job(this.worker, arg as JobKind);
      paused();
    } else if (kind === "put" && s.dep) {
      sim.put(arg === "me" ? "me" : Number(arg), s.dep);
      paused();
    } else if (kind === "answer") {
      if (s.running) sim.personal.answer(Number(arg));
      else paused();
    } else if (kind === "listen") {
      const v = sim.visitors.current;
      if (v) { v.heard = true; this.emit("openVisitor", v.id); }
    }
    if (this.dead) return;
    this.camera();
    this.render();
  }

  private onKey = (e: KeyboardEvent) => {
    const sim = this.sim, t = e.target as HTMLElement | null;
    if (!sim || this.input.back || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || t?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? "")) return;
    if (e.key === "Escape" && sim.s.dep) { e.preventDefault(); this.act("close"); }
    else if (sim.card && /^[1-9]$/.test(e.key) && Number(e.key) <= sim.card.options.length) { e.preventDefault(); this.act(`answer:${Number(e.key) - 1}`); }
  };
  private onLost = () => { this.view.setFallback(this.options.assets.fallback); };

  private camera() {
    const dep = this.sim?.s.dep;
    this.scene?.view(dep ?? "all", dep ? 0.165 : -0.02);
  }
  private resize() {
    const base = Math.min(1.5, Math.max(this.input.back ? 0.3 : 0.6, this.input.scale * this.env.pixelRatio()));
    this.scene?.size(1920, 1080, base * [1, 0.7, 0.5][this.lowQuality]);
  }
  private model(): ViewModel | null {
    if (!this.sim || !this.scene) return null;
    return {
      sim: this.sim, scene: this.scene, clock: this.input.clock, left: this.input.left, total: this.input.total,
      worker: this.worker, hovered: this.hovered, portraits: this.portraits,
      clientPortrait: this.options.assets.portraits.client, directorPortrait: this.options.assets.portraits.director,
      minutesPerSecond: this.minutesPerSecond, disabled: this.readOnly,
    };
  }
  private render() {
    const m = this.model();
    if (m) { this.view.update(m); this.view.frame(m); }
  }

  private voice(key: string, delay: number) {
    if (this.dead || !this.input.sound || this.readOnly) return;
    this.env.clearTimeout(this.voiceTimer!);
    this.voiceTimer = this.env.setTimeout(() => {
      this.voiceTimer = undefined;
      if (this.input.running && this.input.sound && !this.input.busy && this.sim?.card?.voice === key) this.audio.once(key);
    }, delay);
  }
  private sounds() {
    if (this.dead) return; // обработчик события мог вызвать dispose
    const sim = this.sim, on = this.input.sound && this.input.running && this.visible && !this.readOnly;
    if (!on) { this.audio.hush(); return; }
    const speaking = this.input.busy || (!!sim?.card && this.audio.playing(sim.card.voice));
    if (this.input.busy) for (const k of Object.keys(this.options.assets.sounds)) if (k !== "hall") this.audio.hush(k);
    const loud = sim ? Math.min(0.95, 0.14 + sim.s.customers.length * 0.021 + queue(sim.s).length * 0.03) : 0.3;
    this.audio.loop("hall", (this.input.back ? 0.45 : 1) * (speaking ? 0.08 : loud));
  }

  /** Раз в четверть секунды: карточки, цифры, события, портреты. */
  private tick() {
    const sim = this.sim!, scene = this.scene!;
    const card = sim.card, key = card ? `${card.key}|${card.clock}` : "";
    if (key !== this.cardKey) {
      this.cardKey = key;
      this.audio.hush("angry"); this.audio.hush("v-artem"); this.audio.hush("v-artem2"); this.audio.hush("v-nastya");
      if (card && this.input.sound) { this.audio.steps(); this.voice(card.voice, 450); }
    }
    // и при показе, и при ответе: перезагрузка с открытой карточкой не должна показать её снова
    const personalKey = `${sim.personal.log.length}|${JSON.stringify(sim.personal.counts)}`;
    if (personalKey !== this.personalKey) {
      const first = !this.personalKey;
      this.personalKey = personalKey;
      if (!first) this.emit("personal", this.summary());
    }
    const hot = this.hot(), hotKey = JSON.stringify(hot);
    if (hotKey !== this.hotKey) { this.hotKey = hotKey; this.emit("hot", hot); }
    if (this.dead) return;
    const who = sim.s.staff.find((q) => !this.portraits.has(q.n) && !q.p.path.length);
    const shot = who && scene.portrait(who.p);
    if (who && shot) {
      this.portraits.set(who.n, "");
      shot.then((b) => { if (b && !this.dead) this.portraits.set(who.n, URL.createObjectURL(b)); }, () => {});
    }
    this.sounds();
  }

  private loop = (now: number) => {
    if (this.dead) return;
    this.frameId = this.env.raf(this.loop);
    const sim = this.sim, scene = this.scene;
    if (!sim || !scene) { this.last = now; return; }
    if (!this.isReady) {
      const p = Math.round(scene.progress() * 100);
      if (p !== this.progress) { this.progress = p; this.emit("progress", p / 100); }
      if (scene.ready() || now - this.started > READY_TIMEOUT) {
        this.isReady = true;
        scene.preload();
        this.emit("ready", undefined);
      }
      if (this.dead) return;
    }
    if (!this.visible) { this.last = now; return; }
    const running = sim.s.running;
    if (!running) {
      // на паузе рисуем редко, чтобы не греть видеокарту
      if (++this.idle > 40 && now - this.last < 250) return;
    } else this.idle = 0;
    const raw = Math.max(0, now - this.last);
    this.last = now;
    const dt = Math.min(0.6, raw / 1000);
    if (running) sim.advance(dt);
    else scene.move(sim.s.t ? 0 : dt * 0.0001);
    this.camera();
    scene.aim(Math.max(dt, 0.0001));
    scene.render();
    const m = this.model()!;
    this.view.frame(m);
    this.uiAge += dt;
    if (this.uiAge > 0.25) {
      this.uiAge = 0;
      this.tick();
      if (this.dead) return;
      this.view.update(m);
    }
    if (running && raw < 600 && scene.gl) {
      this.frameMs = this.frameMs * 0.94 + raw * 0.06;
      if (++this.frames > 45 && this.frameMs > 42 && this.lowQuality < 2) {
        this.lowQuality++;
        this.frames = 0;
        this.resize();
      }
    }
  };

  dispose() {
    if (this.dead) return;
    this.dead = true;
    this.env.caf(this.frameId);
    if (this.voiceTimer !== undefined) this.env.clearTimeout(this.voiceTimer);
    this.unwatch();
    this.env.keys.removeEventListener("keydown", this.onKey as EventListener);
    this.view.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.pending = [];
    this.listeners = {};
    this.audio.dispose();
    this.scene?.dispose();
    this.view.dispose();
    for (const url of Array.from(this.portraits.values())) if (url) URL.revokeObjectURL(url);
    this.portraits.clear();
  }
}
