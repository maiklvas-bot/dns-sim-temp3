export interface CycleMeta {
  id: string;
  active: boolean;
  isFinal: boolean;
}

export function toCycleMeta(cycle: { id: string; status?: string; isFinal?: boolean }): CycleMeta {
  return { id: cycle.id, active: (cycle.status || "active") === "active", isFinal: Boolean(cycle.isFinal) };
}

/** Индекс следующего этапа кейса после решения; null — кейс закончен. Номер этапа считается с 1. */
export function resolveNextCaseCycleIndex(
  cycles: CycleMeta[],
  cycleNumber: number,
  nextCycleId: string | null | undefined,
): number | null {
  if (nextCycleId === "__complete") {
    return null;
  }

  if (nextCycleId) {
    const linkedIndex = cycles.findIndex((cycle) => cycle.id === nextCycleId && cycle.active);
    if (linkedIndex >= 0) {
      return linkedIndex;
    }
  }

  if (cycles[cycleNumber - 1]?.isFinal) {
    return null;
  }

  const nextLinearIndex = cycles.findIndex((cycle, index) => index >= cycleNumber && cycle.active);
  return nextLinearIndex >= 0 ? nextLinearIndex : null;
}
