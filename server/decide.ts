/**
 * Решение участника. Всё о варианте берётся из снимка смены, клиент сообщает только,
 * что выбрано, где и с каким таймером. Функция синхронна: между проверкой повтора
 * и вставкой нет await, поэтому два одинаковых запроса дают одну запись.
 */
import { resolveNextCaseCycleIndex } from "@shared/case-flow";
import { getTimerPenalty, resolveDecisionScore } from "@shared/simulation-scoring";
import type { DecideRequest, DecideResponse, MetricEffects, SessionSourceType } from "@shared/simulation-content";
import type { SessionAnswer, SimulationSession } from "@shared/schema";
import { contentStorage } from "./content-storage";
import { publicOptionId } from "./option-id";
import { isShiftFinished } from "./session-finished";
import { sessionStorage } from "./session-storage";
import {
  buildScoringSnapshot,
  parseScoringSnapshot,
  type ScoringSnapshot,
  type SnapshotItem,
} from "./session-scoring";
import { MAX_SESSION_DECISIONS } from "./middleware/validation";

const NO_EFFECTS: MetricEffects = { queue: 0, conversion: 0, morale: 0, revenue_impact: 0, delivery_status: 0 };

export type DecideResult =
  | { status: 200; body: DecideResponse; answer?: SessionAnswer }
  | { status: 404 | 409; body: { message: string; code: string; decision?: DecideResponse } };

function fail(status: 404 | 409, code: string, message: string, decision?: DecideResponse): DecideResult {
  return { status, body: { message, code, decision } };
}

/**
 * Варианты и этапы элемента. У снимка без эффектов и переходов (сделан раньше или
 * отсутствует) они берутся из текущего контента, балл — из снимка.
 */
function findItem(snapshot: ScoringSnapshot | null, session: SimulationSession, sourceType: SessionSourceType, contentId: string) {
  const key = `${sourceType}:${contentId}`;
  const stored = snapshot && Object.hasOwn(snapshot.items, key) ? snapshot.items[key] : null;
  if (snapshot && !stored) return null;
  if (stored?.cycleMeta || (stored && sourceType !== "main_case" && stored.cycles[0]?.[0]?.effects)) return stored;

  const selected = sourceType === "main_case"
    ? (JSON.parse(session.selectedCaseIdsJson || "[]") as string[])
    : [];
  const current: SnapshotItem | undefined = buildScoringSnapshot(
    contentStorage.getPublicContent(true),
    session.difficulty as ScoringSnapshot["difficulty"],
    stored ? [contentId] : selected,
  ).items[key];
  if (!stored) return current || null;

  const currentOptions = new Map(current?.cycles.flat().map((option) => [option.id, option]));
  return {
    ...stored,
    cycleMeta: current?.cycleMeta || [],
    cycles: stored.cycles.map((cycle) => cycle.map((option) => {
      const now = currentOptions.get(option.id);
      return { ...option, effects: now?.effects, nextCycleId: now?.nextCycleId, nextDelaySeconds: now?.nextDelaySeconds };
    })),
  };
}

function toResponse(answer: SessionAnswer): DecideResponse {
  const details = JSON.parse(answer.detailsJson || "{}");
  return {
    optionId: publicOptionId(answer.sourceType as SessionSourceType, answer.contentId, details.optionId),
    optionText: answer.optionText,
    level: answer.optionLevel,
    baseScore: details.baseScore,
    score: answer.score,
    timerPenalty: details.timerPenalty,
    effects: JSON.parse(answer.rawEffectsJson || "{}"),
    competencyScores: JSON.parse(answer.competencyScoresJson || "{}"),
    nextCycleIndex: details.nextCycleIndex,
    nextDelaySeconds: details.nextDelaySeconds,
    timer: details.timer,
    timestamp: answer.timestamp,
    simTime: answer.simTime,
  };
}

export function decide(session: SimulationSession, request: DecideRequest): DecideResult {
  const { sourceType, contentId, cycle, visit, optionId } = request;
  const decisionKey = `${sourceType}:${contentId}:${cycle}:${visit}`;
  const snapshot = parseScoringSnapshot(session.scoringSnapshotJson);
  const item = findItem(snapshot, session, sourceType, contentId);
  // Настоящий id угадывается по id этапа и уровню: в новых сменах годится только публичный.
  const option = item?.cycles[cycle - 1]?.find((candidate) =>
    candidate.publicId === optionId
    || publicOptionId(sourceType, contentId, candidate.id) === optionId
    || (snapshot?.version !== 2 && candidate.id === optionId));

  const existing = sessionStorage.findDecision(session.id, decisionKey);
  if (existing) {
    const saved = toResponse(existing);
    return option && JSON.parse(existing.detailsJson).optionId === option.id
      ? { status: 200, body: { ...saved, replayed: true } }
      : fail(409, "DECISION_ALREADY_MADE", "Решение по этой ситуации уже принято", saved);
  }

  // Смену могли завершить после того, как её прочитала проверка доступа.
  const current = sessionStorage.getSimulationSession(session.id);
  if (current && isShiftFinished(current)) {
    return fail(409, "SESSION_COMPLETED", "Смена уже завершена");
  }
  if (sessionStorage.countSessionAnswers(session.id) >= MAX_SESSION_DECISIONS) {
    return fail(409, "SESSION_ANSWER_LIMIT", "Достигнут предел ответов на смену");
  }
  if (!item || !option) {
    return fail(404, "OPTION_NOT_IN_SESSION", "Такого варианта нет в этой смене");
  }

  // В старых сменах ответы через /answers не сохраняли переход, проверить по ним нечего.
  const checkOrder = snapshot?.version === 2 && !snapshot.openCycles;
  const isFirstCycle = sourceType !== "main_case"
    || cycle - 1 === (item.cycleMeta || []).findIndex((meta) => meta.active);
  if (visit > 0 || (checkOrder && !isFirstCycle)) {
    // Дальше первого этапа и на повторный заход ведут только уже принятые решения.
    const leading = sourceType === "main_case"
      ? sessionStorage.getSessionAnswers(session.id).filter((answer) =>
          answer.sourceType === sourceType
          && answer.contentId === contentId
          && JSON.parse(answer.detailsJson || "{}").nextCycleIndex === cycle - 1).length
      : 0;
    if (leading === 0 || visit > (item.repeatable ? leading : 0)) {
      return fail(409, "CYCLE_NOT_REACHED", "Этот этап ещё не открыт");
    }
  }

  // У писем штрафа за просрочку нет.
  const timer = sourceType === "email" ? null : request.details.timer;
  const effects = option.effects || NO_EFFECTS;
  const answer = sessionStorage.addSessionAnswer({
    sessionId: session.id,
    sourceType,
    contentId,
    caseTitle: request.caseTitle,
    cycle,
    optionLevel: option.level,
    optionText: option.text,
    score: resolveDecisionScore(option.score, timer),
    rawEffectsJson: JSON.stringify(effects),
    competencyScoresJson: JSON.stringify(option.competencyScores),
    detailsJson: JSON.stringify({
      ...request.details,
      timer,
      optionId: option.id,
      baseScore: option.score,
      timerPenalty: getTimerPenalty(timer),
      overdue: Boolean(timer?.wasOverdue),
      nextCycleIndex: sourceType === "main_case"
        ? resolveNextCaseCycleIndex(item.cycleMeta || [], cycle, option.nextCycleId)
        : null,
      nextDelaySeconds: option.nextDelaySeconds ?? null,
    }),
    timestamp: new Date().toISOString(),
    simTime: request.simTime,
    decisionKey,
  });
  return { status: 200, body: toResponse(answer), answer };
}
