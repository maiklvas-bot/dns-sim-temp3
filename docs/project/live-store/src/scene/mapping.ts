/** Показатели движка смены → состояние зала. Только чтение: обратно в движок зал ничего не пишет. */
export type EngineMetrics = { customersInStore: number; pickupSpeed: number; warehouseLoad: number; teamMorale: number; conversion: number; nps: number };
export type HallState = { people: number; pickupQueue: number; cashQueue: number; warehouse: "calm" | "busy" | "overload"; team: "good" | "tired" | "low"; daypart: 0 | 1 | 2 };
export const MAX_PEOPLE = 40;
const num = (v: unknown, d: number, a: number, b: number) => { const n = typeof v === "number" && Number.isFinite(v) ? v : d; return Math.max(a, Math.min(b, n)); };

/** Пороги выдачи и склада те же, что в computeZones движка. */
export function hallState(m: Partial<EngineMetrics> | null | undefined, storeMinutes: number): HallState {
  const people = Math.round(num(m?.customersInStore, 0, 0, MAX_PEOPLE)), speed = num(m?.pickupSpeed, 10, 0, 240), load = num(m?.warehouseLoad, 50, 0, 100), mood = num(m?.teamMorale, 7, 0, 10), t = num(storeMinutes, 540, 0, 1440);
  const pq = speed <= 10 ? 1 : speed <= 18 ? 2 : speed <= 28 ? 3 : 4;
  const pickupQueue = Math.min(people, pq), cashQueue = Math.min(people - pickupQueue, Math.round(people * 0.12));
  return { people, pickupQueue, cashQueue, warehouse: load <= 55 ? "calm" : load <= 86 ? "busy" : "overload", team: mood >= 7 ? "good" : mood >= 5 ? "tired" : "low", daypart: t >= 1200 ? 2 : t >= 990 ? 1 : 0 };
}
