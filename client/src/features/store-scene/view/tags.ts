/** Где на кадре стоят метки отделов, имена, реплики и мысли. */
import type { DeptId } from "../scene/dept";
import type { HallScene, Actor } from "../scene/types";

export const TAGP: Record<DeptId, [x: number, y: number, z: number, side: number]> = {
  tv: [-8.6, 3.64, -8.7, 1.75], pc: [0.2, 3.64, -8.7, 1.75], big: [8.4, 3.64, -8.7, 1.75], ph: [-8.35, 2.97, 1.15, 1.55],
  acc: [0.25, 2.97, 1.45, 1.55], cash: [8.6, 2.92, 1.05, 1.35], out: [9.4, 2.92, 6.95, 1.55], wh: [16, 3.6, -8.9, 1.55],
};
/* прямоугольник отдела на полу в метрах и высота мебели: нажать можно в любую точку зала */
const ZONES: Record<DeptId, [number, number, number, number, number]> = {
  tv: [-12, -4.6, -8.7, -4.4, 3.4], pc: [-3.6, 3.6, -8.7, -3.2, 3.4], big: [4.8, 12, -8.7, -4.6, 3.4], ph: [-12, -4.6, -0.6, 3, 1.3],
  acc: [-1.7, 2.3, -0.9, 3.9, 1.9], cash: [5, 11.5, -0.2, 2.6, 1.3], out: [6.2, 11.8, 4.4, 8, 1.5], wh: [13.4, 18, -8.7, 7.5, 2],
};
/** Отдел, чья мебель на экране ближе всего к точке (в пикселях кадра 1920×1080). */
export function zoneAt(scene: HallScene, x: number, y: number): DeptId {
  let best = Infinity, zone: DeptId = "acc";
  for (const k of Object.keys(ZONES) as DeptId[]) {
    const [a, b, c, d, height] = ZONES[k];
    for (let n = 0; n <= 4; n++)
      for (let q = 0; q <= 4; q++)
        for (const t of [0, height]) {
          const [u, v] = scene.proj(a + ((b - a) * n) / 4, t, c + ((d - c) * q) / 4), l = Math.hypot(u * 1920 - x, v * 1080 - y);
          if (l < best) { best = l; zone = k; }
        }
  }
  return zone;
}

export type Rect = [x: number, y: number, w: number, h: number];
const move = (e: HTMLElement, x: number, y: number) => { e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; };

/** Имя над головой. */
export function placeName(scene: HallScene, e: HTMLElement, p: Actor) {
  const [u, v] = scene.proj(p.x, 2.02 - 0.4 * p.sw, p.z);
  e.style.transform = `translate(${(u * 1920).toFixed(1)}px,${(v * 1080).toFixed(1)}px) translate(-50%,-100%)`;
}
/* облачка не ложатся друг на друга и на метки: лишнее уходит выше */
export function placeCloud(scene: HallScene, e: HTMLElement, p: Actor, height: number, gap: number, taken: Rect[], area: { right: number; top: number; notes: number }): boolean {
  const [u, v] = scene.proj(p.x, height, p.z);
  if (u < -0.02 || u > 1.02 || v < 0 || v > 1.05) return false;
  const W = e.offsetWidth, H = e.offsetHeight;
  let x = Math.max(28, Math.min(area.right - W, u * 1920 - W / 2)), y = v * 1080 - H - gap;
  if (y < area.notes) x = Math.max(404, x);
  for (let n = 0; n < 7; n++) {
    const hit = taken.find((r) => x < r[0] + r[2] + 6 && x + W + 6 > r[0] && y < r[1] + r[3] + 6 && y + H + 6 > r[1]);
    if (!hit) break;
    y = hit[1] - H - 9;
  }
  y = Math.max(area.top, y);
  if (y < area.notes) x = Math.max(404, x); // подъём не должен увести облачко под часы
  taken.push([x, y, W, H]);
  move(e, x, y);
  return true;
}
/* метка отдела всегда на виду: не уезжает за край и не прячется под часами и заметками */
export function placeTag(scene: HallScene, e: HTMLElement, k: DeptId, area: { right: number; bottom: number; notes: number }): { rect: Rect; pushed: boolean } {
  const c = TAGP[k], wide = e.classList.contains("w"), up = c[2] > -8;
  const [u, v] = scene.proj(wide ? c[0] : c[0] - c[3], c[1] + (wide ? (up ? 0.3 : -0.36) : 0), c[2]);
  const W = e.offsetWidth, H = 46;
  let x = u * 1920 - (wide ? W / 2 : W), y = v * 1080 - (wide ? (up ? H : 0) : H / 2);
  const x0 = x;
  x = Math.max(28, Math.min(area.right - W, x));
  y = Math.max(26, Math.min(area.bottom, y));
  if (x < 404 && y < area.notes) y = area.notes;
  move(e, x, y);
  return { rect: [x, y, W, H], pushed: Math.abs(x - x0) > 60 };
}
