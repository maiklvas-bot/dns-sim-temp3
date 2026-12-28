/* Стенд зала для разработки: вместо движка смены простой счётчик секунд. В сборку приложения не входит. */
import "../../client/src/styles/base.css";
import { StoreHall, daypartOf, type HallUpdate } from "../../client/src/features/store-scene";

const q = new URLSearchParams(location.search);
const theme = q.get("theme") === "light" ? "light" : "dark";
const box = document.getElementById("box")!, shell = document.getElementById("shell")!;
shell.className = `dns-product-shell dns-theme-${theme}`;
document.body.style.cssText = "margin:0;overflow:hidden;background:hsl(var(--background))";
box.style.cssText = "position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0";
const scale = () => Math.min(innerWidth / 1920, innerHeight / 1080);
box.style.transform = `scale(${scale()})`;

const hall = new StoreHall(box, { seed: q.get("seed") ?? "стенд", readOnly: q.has("readonly") });
const state: HallUpdate = { elapsed: 0, running: true, clock: "09:00", day: 0, customersTarget: 18, sound: q.has("sound"), theme, scale: scale(), back: false, busy: false, left: 2700, total: 2700 };
const clock = (s: number) => { const m = 540 + Math.floor((s * 720) / 2700); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const push = () => {
  state.clock = clock(state.elapsed);
  state.day = daypartOf(state.clock);
  state.left = state.total! - state.elapsed;
  hall.update(state);
};
push();
const timer = window.setInterval(() => { if (state.running) { state.elapsed++; push(); } }, 1000);
const events: [string, unknown][] = [];
for (const name of ["hot", "openVisitor", "ready", "personal"] as const) hall.on(name, (v) => events.push([name, v]));
Object.assign(window, {
  stand: { hall, state, events, set: (v: Partial<HallUpdate>) => { Object.assign(state, v); push(); }, dispose: () => { window.clearInterval(timer); hall.dispose(); } },
});
