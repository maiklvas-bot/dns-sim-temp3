/** Что зал просит у сцены. Две реализации: объёмная (scene.ts, three.js) и без картинки (headless.ts). */
import type { Pt } from "./crowd";
import type { DeptId } from "./dept";

export type Vec3 = [number, number, number];
export type HandSide = "R" | "L";
export type Prop = "box" | "card" | "note" | "slip" | "pos";

export interface Actor {
  readonly name: string;
  x: number;
  z: number;
  path: Pt[];
  face: Pt | null;
  talk: number;
  /** Насколько человек уже сел: 0 стоит, 1 сидит. */
  sw: number;
}

export interface HallScene {
  /** true, когда люди и фон рисуются на canvas. */
  readonly gl: boolean;
  person(staff?: boolean, me?: boolean, who?: string): Actor;
  place(p: Actor, x: number, z: number): void;
  walk(p: Actor, x: number, z: number, face?: Pt | null): void;
  hold(p: Actor, k: Prop | null, side?: HandSide): void;
  hand(p: Actor, side?: HandSide, to?: Vec3 | null): void;
  holding(p: Actor): boolean;
  sit(p: Actor, on: boolean): void;
  lean(p: Actor, x: number, z: number): void;
  hidden(p: Actor): boolean;
  kill(p: Actor): void;
  move(dt: number): void;
  view(dept: DeptId | "all", shift: number): void;
  aim(dt: number): void;
  /** Точка зала в долях кадра. */
  proj(x: number, y: number, z: number): Pt;
  day(n: number): void;
  size(w: number, h: number, ratio: number): void;
  render(): void;
  ready(): boolean;
  progress(): number;
  preload(): void;
  /** Крупный портрет сотрудника без фона; null, пока снять нечего. */
  portrait(p: Actor): Promise<Blob | null> | null;
  dispose(): void;
}
