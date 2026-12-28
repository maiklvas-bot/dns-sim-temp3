/** Списки и сводки результатов с учётом правила оценки: новые и прежние не смешиваются. */
import { SCORING_RULE } from "@shared/skipped-tasks";

export interface ListedResult {
  averageScore?: number;
  scoringRule?: number | null;
  ignoredCount?: number;
  competencyAverages?: Record<string, number>;
  report?: { overallAvg?: number } | null;
}

/** Есть ли у прохождения оценка: у правила 2 ноль за пропуски — оценка. */
export function hasResultScore(item: ListedResult) {
  if (Number(item.averageScore) > 0 || Object.keys(item.competencyAverages || {}).length > 0) return true;
  return item.scoringRule === SCORING_RULE && Number(item.ignoredCount) > 0;
}

/** Средний на главной: только в пределах одного правила, новое — если такие прохождения есть. */
export function homeAverage(items: ListedResult[]) {
  const rule = items.some((item) => item.scoringRule === SCORING_RULE && hasResultScore(item)) ? SCORING_RULE : 1;
  const scores = items
    .filter((item) => (item.scoringRule ?? 1) === rule)
    .filter((item) => (rule === SCORING_RULE ? hasResultScore(item) : Number(item.averageScore) > 0))
    .map((item) => Number(item.averageScore ?? 0));
  return {
    rule,
    count: scores.length,
    avg: scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 0,
  };
}

export function mixedRulesWarning(rules: Array<number | null | undefined>) {
  return new Set(rules.map((rule) => rule ?? 1)).size > 1
    ? "В сравнении прохождения по разным правилам оценки. По правилу 2 пропущенные задачи снижают балл, по правилу 1 — нет: напрямую эти результаты не сопоставимы."
    : null;
}
