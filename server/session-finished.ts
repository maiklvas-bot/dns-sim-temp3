/**
 * Окончена ли смена для участника: завершена или закрыта за превышение лимита пауз.
 * Паузы сообщает клиент в итоге смены; после этого участник их уже не переписывает.
 */
import { violatesPauseLimits } from "@shared/pause-limits";
import type { SimulationSession } from "@shared/schema";
import { parseScoringSnapshot } from "./session-scoring";
import { sessionStorage } from "./session-storage";

export function isClosedForPauses(session: SimulationSession): boolean {
  const flag = parseScoringSnapshot(session.scoringSnapshotJson)?.closedForPauses;
  if (flag !== undefined) return flag;
  // У смен без снимка или без отметки признак выводится из сохранённых пауз.
  if (session.technicalStatus === "in_progress") return false;
  const stored = sessionStorage.getSessionResult(session.id)?.pausesJson;
  return violatesPauseLimits(JSON.parse(stored || "[]"));
}

export function isShiftFinished(session: SimulationSession): boolean {
  return session.technicalStatus === "completed" || isClosedForPauses(session);
}
