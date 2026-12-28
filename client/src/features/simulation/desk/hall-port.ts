/**
 * Стык стола и зала магазина. Настоящий зал (features/store-scene, класс StoreHall)
 * подключается одной строкой вместо createStubHall.
 */
export type HallZone = "sales" | "wh" | "out" | null;

export interface HallInput {
  elapsed: number;
  running: boolean;
  clock: string;
  day: "morning" | "peak" | "evening";
  customersTarget: number;
  sound: boolean;
  theme: "dark" | "light";
  scale: number;
  /** монитор магазина стоит позади дашборда */
  back: boolean;
}

export interface HallVisitor {
  id: string;
  name: string;
  role: string;
  text: string;
  zone: HallZone;
}

/** Метка отдела уровня 2 или ждущий человек. */
export interface HallHot {
  id: string;
  label: string;
  /** ждёт ответа: монитор мигает, пока не решено */
  waiting?: boolean;
}

export interface HallEvents {
  hot(items: HallHot[]): void;
  openVisitor(id: string): void;
  progress(share: number): void;
  personal(count: number): void;
}

export interface HallPort {
  update(input: HallInput): void;
  surge(people: number): void;
  sendToCash(): void;
  visitor(visitor: HallVisitor): void;
  visitorDone(id: string): void;
  dispose(): void;
}

export type HallFactory = (container: HTMLElement, events: HallEvents, seed: number) => HallPort;

export function hallDay(clock: string): HallInput["day"] {
  const hour = Number(clock.split(":")[0]);
  return hour < 12 ? "morning" : hour < 17 ? "peak" : "evening";
}

export function hallCustomers(customersInStore: number) {
  return Math.max(7, Math.min(30, Math.round(customersInStore)));
}

export function hallZone(zones: string[] | undefined): HallZone {
  const zone = zones?.[0];
  return zone === "склад" ? "wh" : zone === "выдача" ? "out" : zone === "торговый_зал" ? "sales" : null;
}
