/** Что случилось в зале за смену: хранится рядом с черновиком и переживает перезагрузку. */
import type { PersonalEntry, PersonalSummary } from "@/features/store-scene";

const KEY = "dns-desk-hall";
export type HallReport = PersonalSummary;
export const emptyReport = (): HallReport => ({ log: [] as PersonalEntry[], bought: 0, left: 0, shown: {} });

type Store = Pick<Storage, "getItem" | "setItem">;

/** Записанное для этой смены; чужая смена и мусор дают пустой отчёт. */
export function loadReport(run: string, store: Store = window.sessionStorage): HallReport {
  try {
    const saved = JSON.parse(store.getItem(KEY) || "null");
    if (saved?.run !== run) return emptyReport();
    return { ...emptyReport(), ...saved.report };
  } catch {
    return emptyReport();
  }
}

/** base — записанное до загрузки страницы, now — то, что насчитал зал после неё. */
export function mergeReport(base: HallReport, now: HallReport): HallReport {
  return {
    log: [...base.log, ...now.log],
    bought: base.bought + now.bought,
    left: base.left + now.left,
    shown: { ...base.shown, ...now.shown },
  };
}

export function saveReport(run: string, report: HallReport, store: Store = window.sessionStorage) {
  try {
    store.setItem(KEY, JSON.stringify({ run, report }));
  } catch {
    // нет места или хранилище закрыто: итог зала на оценку не влияет
  }
}
