/** Чистая логика зала: сетка проходов, поиск пути, случайность от номера смены. Без three.js, чтобы проверять тестами. */
export type Box = [x: number, y: number, z: number, w: number, h: number, d: number, q: [number, number, number, number]];
export type Pt = [number, number];
export const BOUNDS = { x0: -13, x1: 19, z0: -9, z1: 9, cell: 0.25 };

/** Повторяемая случайность: один и тот же ключ даёт один и тот же зал. */
export function seeded(key: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  let s = (h >>> 0) % 2147483646 + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export class NavGrid {
  readonly nx = Math.round((BOUNDS.x1 - BOUNDS.x0) / BOUNDS.cell);
  readonly nz = Math.round((BOUNDS.z1 - BOUNDS.z0) / BOUNDS.cell);
  readonly block = new Uint8Array(this.nx * this.nz);

  constructor(boxes: Box[], margin = 0.27) {
    const { x0, z0, cell } = BOUNDS;
    for (const [x, y, z, w, h, d, q] of boxes) {
      if (y - h / 2 > 1.7 || y + h / 2 < 0.2) continue;
      // поворот вокруг вертикали
      const a = Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[2] * q[2]));
      const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
      const hw = (w * c + d * s) / 2 + margin, hd = (w * s + d * c) / 2 + margin;
      for (let i = Math.max(0, Math.floor((x - hw - x0) / cell)); i <= Math.min(this.nx - 1, Math.floor((x + hw - x0) / cell)); i++)
        for (let k = Math.max(0, Math.floor((z - hd - z0) / cell)); k <= Math.min(this.nz - 1, Math.floor((z + hd - z0) / cell)); k++) {
          const cx = x0 + (i + 0.5) * cell, cz = z0 + (k + 0.5) * cell;
          if (Math.abs(cx - x) < hw && Math.abs(cz - z) < hd) this.block[k * this.nx + i] = 1;
        }
    }
    for (let i = 0; i < this.nx; i++) for (let k = 0; k < this.nz; k++)
      if (!i || !k || i === this.nx - 1 || k === this.nz - 1) this.block[k * this.nx + i] = 1;
  }

  cellOf(x: number, z: number): Pt {
    const { x0, z0, cell } = BOUNDS;
    return [Math.max(0, Math.min(this.nx - 1, Math.floor((x - x0) / cell))), Math.max(0, Math.min(this.nz - 1, Math.floor((z - z0) / cell)))];
  }
  isFree(x: number, z: number) { const [a, b] = this.cellOf(x, z); return !this.block[b * this.nx + a]; }
  /** Ближайшая свободная точка к желаемой. */
  nearest(x: number, z: number): Pt {
    if (this.isFree(x, z)) return [x, z];
    const [a, b] = this.free(...this.cellOf(x, z));
    return [BOUNDS.x0 + (a + 0.5) * BOUNDS.cell, BOUNDS.z0 + (b + 0.5) * BOUNDS.cell];
  }
  private free(a: number, b: number): Pt {
    if (!this.block[b * this.nx + a]) return [a, b];
    let best: Pt = [a, b], bd = Infinity;
    for (let r = 1; r < 40 && bd === Infinity; r++)
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        const c = a + i, d = b + j;
        if (c < 0 || d < 0 || c >= this.nx || d >= this.nz || this.block[d * this.nx + c]) continue;
        const q = i * i + j * j;
        if (q < bd) { bd = q; best = [c, d]; }
      }
    return best;
  }
  /** Обход всех клеток, которые задевает отрезок: угол мебели не проскочит. */
  clear(x: number, z: number, u: number, w: number) {
    const { x0, z0, cell } = BOUNDS, ax = (x - x0) / cell, az = (z - z0) / cell, bx = (u - x0) / cell, bz = (w - z0) / cell;
    let i = Math.floor(ax), k = Math.floor(az);
    const ei = Math.floor(bx), ek = Math.floor(bz), dx = bx - ax, dz = bz - az, si = Math.sign(dx), sk = Math.sign(dz);
    const tdx = dx ? Math.abs(1 / dx) : Infinity, tdz = dz ? Math.abs(1 / dz) : Infinity;
    let tx = dx ? ((si > 0 ? i + 1 - ax : ax - i)) * tdx : Infinity, tz = dz ? ((sk > 0 ? k + 1 - az : az - k)) * tdz : Infinity;
    const hit = (a: number, b: number) => a < 0 || b < 0 || a >= this.nx || b >= this.nz || !!this.block[b * this.nx + a];
    for (let n = 0; n < this.nx + this.nz + 4; n++) {
      if (hit(i, k)) return false;
      if (i === ei && k === ek) return true;
      if (Math.abs(tx - tz) < 1e-6) { if (hit(i + si, k) || hit(i, k + sk)) return false; i += si; k += sk; tx += tdx; tz += tdz; }
      else if (tx < tz) { i += si; tx += tdx; } else { k += sk; tz += tdz; }
    }
    return true;
  }

  route(x: number, z: number, u: number, w: number): Pt[] {
    const N = this.nx * this.nz, [sa, sb] = this.free(...this.cellOf(x, z)), goal = this.nearest(u, w), [ea, eb] = this.cellOf(...goal);
    const st = sb * this.nx + sa, en = eb * this.nx + ea, g = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1);
    const heap: [number, number][] = [[0, st]]; g[st] = 0;
    const push = (e: [number, number]) => { heap.push(e); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const t = heap[0], l = heap.pop()!; if (heap.length) { heap[0] = l; let i = 0; for (;;) { let m = i; const a = 2 * i + 1, b = a + 1; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
    const DIR = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.42], [1, -1, 1.42], [-1, 1, 1.42], [-1, -1, 1.42]];
    while (heap.length) {
      const c = pop()[1]; if (c === en) break;
      const a = c % this.nx, b = (c / this.nx) | 0;
      for (const [i, j, d] of DIR) {
        const e = a + i, f = b + j;
        if (e < 0 || f < 0 || e >= this.nx || f >= this.nz) continue;
        const m = f * this.nx + e;
        if (this.block[m] || (i && j && (this.block[b * this.nx + e] || this.block[f * this.nx + a]))) continue;
        const h = g[c] + d;
        if (h < g[m] - 1e-4) { g[m] = h; from[m] = c; push([h + Math.hypot(e - ea, f - eb), m]); }
      }
    }
    const P: Pt[] = [];
    for (let c = en; c !== -1 && c !== st; c = from[c]) P.unshift([BOUNDS.x0 + ((c % this.nx) + 0.5) * BOUNDS.cell, BOUNDS.z0 + (((c / this.nx) | 0) + 0.5) * BOUNDS.cell]);
    if (from[en] === -1 && en !== st) return []; // дороги нет: остаёмся на месте
    P.push(goal);
    const o: Pt[] = []; let cx = x, cz = z, i = 0;
    while (i < P.length) { let j = P.length - 1; while (j > i && !this.clear(cx, cz, ...P[j])) j--; o.push(P[j]); [cx, cz] = P[j]; i = j + 1; }
    return o;
  }
}
