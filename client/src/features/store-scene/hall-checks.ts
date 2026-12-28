/** Где по правилам должен стоять тот, кого зал показывает в очереди или у окна. Для тестов. */
import { DEPT } from "./scene/dept";
import { CXS, OW, type Customer, type HallState } from "./sim/context";

const near = (c: Customer, x: number, z: number, r: number) => Math.hypot(c.p.x - x, c.p.z - z) < r;

/** Расчёт идёт у прилавка; очередь стоит на своих местах и между ними, когда подвигается. */
export function atQueue(s: HallState, c: Customer): boolean {
  if (c.st === "pay") return CXS.some((x) => near(c, x, 2.05, 4.5));
  const places = Array.from({ length: s.customers.length }, (_, n) => {
    const [x, z] = DEPT.cash.spots[Math.min(6, n)];
    return [x - (n > 6 ? (n - 6) * 0.7 : 0), z] as const;
  });
  return places.some(([x, z]) => near(c, x, z, 1.2));
}
export const atWindow = (c: Customer) => c.w != null && near(c, 6.5, OW[c.w], 0.9);
