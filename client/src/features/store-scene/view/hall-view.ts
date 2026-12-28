/** Разметка зала поверх canvas: метки, имена, облака, цифры, листы и карточки. */
import { DEPT, type DeptId } from "../scene/dept";
import type { HallScene } from "../scene/types";
import { DEPT_IDS } from "../sim/context";
import type { HallSim } from "../sim/hall-sim";
import { counters, problem } from "../sim/report";
import { h, icon, named, nameClass, patch } from "./dom";
import { puff, puffSheet } from "./puff";
import { personalCard, visitorCard } from "./cards";
import { sheet, sheetKey } from "./sheets";
import { placeCloud, placeName, placeTag, type Rect } from "./tags";

export type ViewModel = {
  sim: HallSim; scene: HallScene;
  clock: string; left: number | null; total: number | null;
  worker: number | null; hovered: DeptId | null;
  portraits: Map<string, string>; clientPortrait: string; directorPortrait: string;
  minutesPerSecond: number; disabled: boolean;
};
export type ViewHandlers = { act(action: string): void; point(x: number, y: number): void; hover(x: number, y: number, tag: DeptId | null): void; leave(): void };
export interface HallViewLike {
  readonly canvas: HTMLCanvasElement;
  setTheme(theme: "dark" | "light"): void;
  setFallback(image: string | null): void;
  update(m: ViewModel): void;
  frame(m: ViewModel): void;
  toast(text: string): void;
  tell(name: string, text: string): void;
  dispose(): void;
}

type Keyed<T extends HTMLElement = HTMLElement> = T & { _key?: string };
const div = (cls: string, attrs: Record<string, string> = {}) => h("div", { class: cls, ...attrs }) as Keyed<HTMLDivElement>;
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const flash = (e: HTMLElement) => { e.classList.remove("s"); void e.offsetWidth; e.classList.add("s"); };

export function createHallView(container: HTMLElement, handlers: ViewHandlers): HallViewLike {
  const canvas = h("canvas", { class: "hall-canvas", role: "img", "aria-label": "Магазин: отделы, покупатели и сотрудники" });
  const tags = div("hall-tags"), names = div("hall-names"), notes = div("hall-notes"), cardBox = div("hall-card");
  const clock = div("lg hall-clock"), dock = div("lg hall-dock");
  const toast = div("lg hall-toast", { role: "status" }), say = div("lg hall-say", { role: "status" });
  const panel = h("section", { class: "lg hall-sheet", hidden: true }) as Keyed;
  const root = h("div", { class: "store-hall" }, canvas, tags, names, clock, notes, toast, say, panel, dock, cardBox);
  const time = h("div", { class: "time n" }), leftText = h("b", { class: "n" }), leftRow = h("small", {}, leftText, " до конца"), bar = h("i"), line = h("div", { class: "ln" }, bar);
  clock.append(time, h("div", { class: "sp" }, leftRow, line));

  const tagEls = new Map<DeptId, Keyed<HTMLButtonElement>>();
  const nameEls: HTMLSpanElement[] = [], sayEls: Keyed<HTMLSpanElement>[] = [], thinkEls: Keyed<HTMLButtonElement>[] = [];
  for (const k of DEPT_IDS) {
    const e = h("button", { type: "button", class: "tg", "data-act": `tag:${k}`, "data-dept": k });
    tagEls.set(k, e);
    tags.append(e);
  }
  const bubble = h("span", { class: "bb" }) as Keyed<HTMLSpanElement>;
  const waitEls = new Map<string, HTMLSpanElement>();
  const people = (m: ViewModel) => [...m.sim.s.staff, m.sim.s.me];
  const build = (m: ViewModel) => {
    if (nameEls.length) return;
    people(m).forEach((q, n) => {
      const name = h("span", { class: q.me ? "me" : `nm ${nameClass(q.n)}` }, q.n);
      const speech = h("span", { class: "bb" }) as Keyed<HTMLSpanElement>;
      nameEls.push(name); sayEls.push(speech);
      names.append(name);
      if (!q.me) {
        const think = h("button", { type: "button", class: "th", "data-act": `worker:${n}`, hidden: true }) as Keyed<HTMLButtonElement>;
        thinkEls.push(think);
        tags.append(think);
      }
    });
    names.append(...sayEls, bubble);
  };

  /* пока кнопка зажата, лист не перерисовываем: иначе нажатие терялось, когда менялись цифры */
  let pressed = false, release: number | undefined;
  const at = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 1920, ((e.clientY - r.top) / r.height) * 1080] as const;
  };
  const onDown = () => { pressed = true; };
  const onUp = () => { window.clearTimeout(release); release = window.setTimeout(() => { pressed = false; }, 60); };
  const onClick = (e: MouseEvent) => {
    const b = (e.target as Element).closest<HTMLButtonElement>("[data-act]");
    if (b) { pressed = false; if (!b.disabled) handlers.act(b.dataset.act!); return; }
    if (e.target === canvas || e.target === tags) handlers.point(...at(e));
  };
  const onMove = (e: PointerEvent) => {
    const tag = (e.target as Element).closest<HTMLElement>(".tg");
    const hall = (e.target === canvas || e.target === tags) && e.pointerType !== "touch";
    canvas.style.cursor = hall ? "pointer" : "";
    handlers.hover(...(hall ? at(e) : ([-1, -1] as const)), (tag?.dataset.dept as DeptId) ?? null);
  };
  const onLeave = () => handlers.leave();
  root.addEventListener("pointerdown", onDown, true);
  root.addEventListener("click", onClick);
  root.addEventListener("pointermove", onMove);
  root.addEventListener("pointerleave", onLeave);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onUp, true);
  container.append(root);

  let pn = 0;
  const update = (m: ViewModel) => {
    build(m);
    const { sim } = m, s = sim.s, card = sim.card, visitor = sim.visitors.current;
    time.textContent = m.clock;
    leftRow.hidden = line.hidden = m.left == null;
    if (m.left != null) {
      leftText.textContent = mmss(Math.max(0, m.left));
      bar.style.width = `${m.total ? Math.max(0, Math.min(100, 100 - (m.left / m.total) * 100)) : 0}%`;
    }
    for (const [k, e] of Array.from(tagEls)) {
      const [level, text] = problem(s, k), mark = sim.marks.find((q) => q.dept === k), hot = level === 2 || !!mark;
      const wide = hot || m.hovered === k || s.dep === k || !!e.dataset.pushed;
      const label = mark ? mark.text : e.dataset.pushed && level === 2 ? `${DEPT[k].n}: ${text[0].toLowerCase()}${text.slice(1)}` : level === 2 ? text : DEPT[k].n;
      if (mark) e.dataset.mark = mark.id;
      else delete e.dataset.mark;
      const cls = `tg${hot ? " hot" : ""}${s.dep === k ? " cur" : ""}${wide ? " w" : ""}`;
      if (patch(e, `${cls}|${level}|${label}`, () => [h("i", { class: `d${hot ? 2 : level}` }), wide && h("span", {}, label)])) {
        e.className = cls;
        e.setAttribute("aria-label", `${DEPT[k].n}: ${mark ? mark.text : text}`);
      }
    }
    patch(dock, JSON.stringify(counters(s)), () => counters(s).map((c) =>
      h("span", {}, h("b", { class: `n${c.level === 2 ? " bad" : c.level ? " warn" : ""}` }, String(c.value)), h("small", {}, c.label))));

    const todo = sim.personal.promises.filter((p) => !p.done).map((p) => {
      const d = p.at - s.t;
      return { text: p.text, soon: !p.note && d < 4, when: p.note ?? (d > 0 ? `осталось ${Math.ceil(d * m.minutesPerSecond)} мин` : "время вышло") };
    });
    if (patch(notes, JSON.stringify(todo), () => todo.map((p) =>
      h("div", { class: `lg nt${p.soon ? " lt1" : ""}` }, h("span", { class: "ic" }, icon("bookmark")), h("span", {}, h("b", {}, named(p.text)), h("small", {}, `Ты обещал, ${p.when}`)))))) {
      notes.classList.toggle("still", todo.length <= pn);
      pn = todo.length;
    }

    const url = card ? (card.key === "client" ? m.clientPortrait : m.portraits.get(card.who))
      : visitor ? (visitor.staff ? m.portraits.get(visitor.staff.n) : /директор/i.test(visitor.role) ? m.directorPortrait : visitor.name === "Покупатель" ? m.clientPortrait : undefined)
      : undefined;
    patch(cardBox, JSON.stringify(card ? ["p", card.key, card.clock, url, m.disabled] : visitor ? ["v", visitor.id, url, m.disabled] : null), () =>
      card ? [personalCard(card, url, m.disabled)] : visitor ? [visitorCard(visitor, url, m.disabled)] : []);

    root.classList.toggle("pulled", !!card);
    root.classList.toggle("carded", !!(card || visitor));
    root.classList.toggle("shs", !!s.dep);
    root.classList.toggle("zd", !!s.dep);
    tags.classList.toggle("zin", !!s.dep);
    panel.hidden = !s.dep;
    if (s.dep && !pressed) {
      const data = { sim, dep: s.dep, worker: m.worker, minutesPerSecond: m.minutesPerSecond, portraits: m.portraits, disabled: m.disabled };
      if (patch(panel, sheetKey(data), () => sheet(data))) {
        const c = panel.querySelector<HTMLElement>(".cloud > div");
        if (c) puffSheet(c);
      }
    } else if (!s.dep) panel._key = undefined;
  };

  const frame = (m: ViewModel) => {
    build(m);
    const { sim, scene } = m, s = sim.s, card = !!(sim.card || sim.visitors.current), dep = s.dep;
    // полоса времени на ответ идёт по часам зала: на паузе и во время звонка стоит вместе с ними
    const left = sim.card && cardBox.querySelector<HTMLElement>(".ln i");
    if (left) left.style.width = `${Math.max(0, Math.min(100, ((sim.card!.till - s.t) / sim.card!.duration) * 100))}%`;
    const notesHeight = 130 + Array.from(notes.children).reduce((n, e) => n + (e as HTMLElement).offsetHeight + 12, 8);
    const area = { right: dep ? 1256 : 1892, bottom: card ? 700 : 890, notes: notesHeight, top: dep ? (card ? 156 : 110) : 26 };
    const taken: Rect[] = [];
    for (const [k, e] of Array.from(tagEls)) {
      const { rect, pushed } = placeTag(scene, e, k, area);
      if (pushed) e.dataset.pushed = "1"; else delete e.dataset.pushed;
      if (!dep) taken.push(rect);
    }
    people(m).forEach((q, n) => {
      const hidden = !!dep && scene.hidden(q.p); // человека закрыла стена или стеллаж: имя и облачко не просвечивают
      placeName(scene, nameEls[n], q.p);
      nameEls[n].style.opacity = q.off || hidden ? "0" : "1";
      const bb = sayEls[n], said = q.sy, on = !!said && s.t < said.e && !q.idle && !hidden && (!said.q || !!dep);
      if (on && bb._key !== said!.t) { bb._key = said!.t; puff(bb, [named(said!.t)], "say"); }
      bb.classList.toggle("s", on && placeCloud(scene, bb, q.p, 2.02, 40, taken, area));
      const think = thinkEls[n];
      if (!think) return;
      const idle = !!q.idle && !q.off && !hidden && (!dep || dep === q.at) && m.worker !== n;
      think.hidden = !idle;
      if (idle) {
        if (!think._key) { think._key = "1"; puff(think, [h("span", {}, "Не знаю, чем заняться"), h("b", {}, "Дать дело")], "think"); }
        think.style.visibility = placeCloud(scene, think, q.p, 1.62, 56, taken, area) ? "" : "hidden";
      }
    });
    // «ждёт» только над тем, кто уже дошёл
    const here = sim.visitors.list.filter((v) => v.arrived);
    for (const [id, e] of Array.from(waitEls))
      if (!here.some((v) => v.id === id)) { e.remove(); waitEls.delete(id); }
    // карточка внизу закрывает того, кто подошёл: метка не уходит под неё, а встаёт над её краем
    const cover = here.length ? cardBox.firstElementChild?.getBoundingClientRect() : undefined, frameBox = cover && canvas.getBoundingClientRect();
    const floor = cover && frameBox ? ((cover.top - frameBox.top) / frameBox.height) * 1080 - 8 : 1080;
    for (const v of here) {
      let e = waitEls.get(v.id);
      if (!e) { e = h("span", { class: "wait" }, "ждёт"); waitEls.set(v.id, e); names.append(e); }
      const [u, w] = scene.proj(v.p.x, 2.02 - 0.4 * v.p.sw, v.p.z);
      e.style.transform = `translate(${(u * 1920).toFixed(1)}px,${Math.min(w * 1080 - 22, floor).toFixed(1)}px) translate(-50%,-100%)`;
      e.style.opacity = dep && scene.hidden(v.p) ? "0" : "1";
    }
    const b = sim.bubble;
    if (b) {
      if (bubble._key !== b.text) { bubble._key = b.text; puff(bubble, [b.text], "say"); }
      bubble.classList.toggle("s", (!dep || !scene.hidden(b.c.p)) && placeCloud(scene, bubble, b.c.p, 2.1, 18, taken, area));
    } else bubble.classList.remove("s");
  };

  return {
    canvas,
    setTheme(theme) {
      root.classList.toggle("dns-glass-light", theme === "light");
      root.classList.toggle("dns-glass-dark", theme === "dark");
    },
    setFallback(image) {
      root.classList.toggle("nogl", !!image);
      canvas.style.background = image ? `url("${image}") center / cover` : "";
    },
    update,
    frame,
    toast(text) { toast.replaceChildren(named(text)); flash(toast); },
    tell(name, text) { say.replaceChildren(h("b", {}, named(name), ":"), " ", named(text)); flash(say); },
    dispose() {
      window.clearTimeout(release);
      root.removeEventListener("pointerdown", onDown, true);
      root.removeEventListener("click", onClick);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      root.remove();
    },
  };
}
