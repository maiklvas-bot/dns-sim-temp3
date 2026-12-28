/** Сборка разметки зала без строк HTML: тексты кейсов попадают только в textContent. */
export type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined>;

const apply = (e: Element, attrs: Attrs) => {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    e.setAttribute(k, v === true ? "" : String(v));
  }
};
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  apply(e, attrs);
  for (const c of children) if (c) e.append(c);
  return e;
}
export function svg(tag: string, attrs: Attrs = {}, ...children: Node[]): SVGElement {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  apply(e, attrs);
  e.append(...children);
  return e;
}

/* те же значки lucide, что в проекте */
const ICONS = {
  x: ["M18 6 6 18", "m6 6 12 12"],
  volume: ["M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z", "M16 9a5 5 0 0 1 0 6", "M19.364 18.364a9 9 0 0 0 0-12.728"],
  bookmark: ["M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"],
};
export const icon = (name: keyof typeof ICONS) =>
  svg("svg", { class: "i", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
    ...ICONS[name].map((d) => svg("path", { d })));

const NAME_CLASS: Record<string, string> = { Н: "nm-nastya", О: "nm-oleg", С: "nm-sveta", А: "nm-artem", Д: "nm-dima" };
const NAMES = /(^|[^А-Яа-яЁё])(Наст[яеию]|Олег[ау]?|Свет[аеыу]|Артём[ау]?|Дим[аеыу])(?![А-Яа-яЁё])/g;
export const nameClass = (n: string) => NAME_CLASS[n[0]] ?? "";
/** Имена сотрудников своим цветом. */
export function named(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  let at = 0;
  for (const m of Array.from(text.matchAll(NAMES))) {
    const start = m.index! + m[1].length;
    out.append(text.slice(at, start), h("em", { class: `nm ${nameClass(m[2])}` }, m[2]));
    at = start + m[2].length;
  }
  out.append(text.slice(at));
  return out;
}

/** Перерисовать блок, только когда изменились данные; фокус с клавиатуры не теряется. */
export function patch(box: HTMLElement & { _key?: string }, key: string, build: () => Child[]): boolean {
  if (box._key === key) return false;
  const act = box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.act : undefined;
  box._key = key;
  box.replaceChildren(...(build().filter(Boolean) as (Node | string)[]));
  if (act) box.querySelector<HTMLElement>(`[data-act="${act}"]`)?.focus({ preventScroll: true });
  return true;
}
