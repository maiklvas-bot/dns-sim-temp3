/** Сцена без картинки: те же люди, пути и камеры, но без three.js. Нужна, когда WebGL2 нет, и в тестах. */
import { NavGrid, seeded, type Box, type Pt } from "./crowd";
import DATA from "./scene.json";
import type { DeptId } from "./dept";
import { stepWalk, type Walker } from "./walk";
import type { Actor, HallScene, Prop } from "./types";

type Cam = { p: number[]; f: number[]; u: number[]; fov: number; sh: number };
type Person = Actor & Walker & { sit: boolean; props: Set<string> };

const CAMS = DATA.cams as unknown as Record<string, Cam>;
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: number[]) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function makeHeadless(seed: string) {
  const rnd = seeded(seed), grid = new NavGrid(DATA.occ as unknown as Box[]), people = new Set<Person>();
  let cur: DeptId | "all" = "all", shift = 0, staff = 0, guest = 0;
  const has = (p: Actor) => p as Person;

  const scene: HallScene & { people: Set<Person>; grid: NavGrid } = {
    gl: false, people, grid,
    person(isStaff, _me, who) {
      const p: Person = {
        name: who ?? (isStaff ? `staff${staff++}` : `guest${guest++}`), x: 0, z: 0, path: [], face: null, ry: 0, want: null,
        sp: isStaff ? 1.75 : 1.2 + rnd() * 0.3, talk: 0, sw: 0, sit: false, props: new Set(),
      };
      people.add(p);
      return p;
    },
    place(p, x, z) { [p.x, p.z] = grid.nearest(x, z); p.path = []; },
    walk(p, x, z, face) { p.path = grid.route(p.x, p.z, x, z); p.face = face ?? null; },
    hold(p, k: Prop | null, side = "R") {
      const key = k === "box" ? "both" : side;
      for (const q of k ? [key] : ["R", "L", "both"]) has(p).props.delete(q);
      if (k) has(p).props.add(key);
    },
    hand() {},
    holding: (p) => has(p).props.size > 0,
    sit(p, on) { has(p).sit = on; },
    lean() {},
    hidden: () => false,
    kill(p) { people.delete(has(p)); },
    move(dt) {
      const all = Array.from(people);
      for (const p of all) {
        stepWalk(p, all, grid, dt);
        p.sw += ((p.sit && !p.path.length ? 1 : 0) - p.sw) * Math.min(1, dt * 5);
      }
    },
    view(dept, s) { cur = dept; shift = Math.max(-1 / 6, Math.min(1 / 6, s)); },
    aim() {},
    proj(x, y, z): Pt {
      const c = CAMS["v_" + cur];
      const f = unit(c.f), right = unit(cross(f, c.u)), up = cross(right, f), v = [x - c.p[0], y - c.p[1], z - c.p[2]];
      const depth = dot(v, f);
      if (depth <= 0) return [-9, -9];
      const k = depth * Math.tan((c.fov * Math.PI) / 360), off = cur === "all" ? shift : c.sh;
      return [(dot(v, right) / (k * (16 / 9)) + 1) / 2 - off, (1 - dot(v, up) / k) / 2];
    },
    day() {},
    size() {},
    render() {},
    ready: () => true,
    progress: () => 1,
    preload() {},
    portrait: () => null,
    dispose() { people.clear(); },
  };
  return scene;
}
