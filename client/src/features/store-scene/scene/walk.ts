/** Шаг идущих людей: путь, поворот и расхождение встречных. Общий для объёмной сцены и сцены без картинки. */
import type { NavGrid, Pt } from "./crowd";

export type Walker = { x: number; z: number; path: Pt[]; face: Pt | null; ry: number; want: number | null; sp: number };

/** Возвращает 1, если на этом шаге человек шёл. */
export function stepWalk(p: Walker, all: readonly Walker[], grid: NavGrid, dt: number): number {
  let v = 0;
  if (p.path.length) {
    let left = p.sp * dt;
    while (left > 0 && p.path.length) {
      const [u, w] = p.path[0], dx = u - p.x, dz = w - p.z, d = Math.hypot(dx, dz);
      if (d <= left) { p.x = u; p.z = w; left -= d; p.path.shift(); }
      else { p.x += (dx / d) * left; p.z += (dz / d) * left; left = 0; p.want = Math.atan2(dx, dz); }
    }
    v = 1;
  } else if (p.face) p.want = Math.atan2(p.face[0], p.face[1]);
  if (p.want != null) {
    const d = ((((p.want - p.ry + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
    p.ry += d * Math.min(1, dt * 7);
  }
  /* не проходим друг сквозь друга: расходимся на полплеча */
  if (v && p.path.length) {
    const [u, w] = p.path[0], l = Math.hypot(u - p.x, w - p.z) || 1, fx = (u - p.x) / l, fz = (w - p.z) / l;
    let moved = false;
    if (p.path.length === 1 && l < 0.7) {
      // у самой цели место занято: встаём рядом, не толкаемся
      for (const q of all) if (q !== p && !q.path.length && Math.hypot(q.x - u, q.z - w) < 0.6) { p.path = []; break; }
    } else {
      for (const q of all) {
        if (q === p) continue;
        const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz);
        if (d > 0.6 || d < 0.001) continue;
        // только вбок: назад не толкаем, иначе двое встречных встанут
        const side = Math.sign(dx * -fz + dz * fx) || 1, k = (0.6 - d) * dt * 2.2, nx = p.x - fz * side * k, nz = p.z + fx * side * k;
        if (grid.isFree(nx, nz)) { p.x = nx; p.z = nz; moved = true; }
      }
    }
    if (moved && p.path.length && !grid.clear(p.x, p.z, u, w)) {
      const e = p.path[p.path.length - 1];
      p.path = grid.route(p.x, p.z, e[0], e[1]);
    }
  }
  return v;
}
