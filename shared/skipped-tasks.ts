/**
 * Правило оценки 2: пропущенные задачи (решение владельца 28.12.2026,
 * docs/project/scoring-rule-2.md). Здесь только чистые функции: состояние задачи,
 * «нулевое решение» за игнорирование и сколько баллов такие задачи могли добавить.
 * Формулы итога — прежние, из simulation-scoring.
 */
import {
  getCaseWeightRatio,
  getTimeEvaluationCoefficient,
  type SimulationDifficulty,
  type SimulationScoringSettings,
} from "./simulation-scoring";

export const SCORING_RULE = 2;

export type TaskState = "answered" | "ignored" | "not_shown" | "error" | "not_enough_time";

/**
 * link_lost — «Завершить», пока ответ не уходил из-за связи: считается по сроку, как конец по времени.
 * null — причина не прислана (вкладка прежней версии). Сам обрыв связи причину не меняет:
 * срок задачи считается без отрезков, когда ответ ждал подтверждения.
 */
export type ShiftEndReason = "manual" | "time_up" | "pause_limit" | "auto" | "link_lost" | null;

export interface ShiftEnd {
  reason: ShiftEndReason;
  /** время сервера, мс */
  finishedAt: number;
  /** секунды смены на момент конца, по часам участника; null — не прислано */
  elapsed: number | null;
  speed: number;
  /** отрезки смены, когда ответ висел без связи; присылает участник, в старых записях поля нет */
  blocked?: Array<[number, number]>;
}

export interface TaskFacts {
  answered: boolean;
  hasOptions: boolean;
  /** время сервера, мс; null — о показе не сообщали */
  shownAt: number | null;
  /** секунда смены, когда задача показана */
  shownElapsed: number | null;
  /** срок решения в секундах смены; null — своего срока у задачи нет */
  deadlineSeconds: number | null;
}

/** Сколько секунд из [from, to] покрыто отрезками; пересечения считаются один раз. */
function blockedSeconds(spans: Array<[number, number]>, from: number, to: number) {
  let total = 0;
  let covered = from;
  for (const [start, end] of [...spans].sort((left, right) => left[0] - right[0])) {
    const until = Math.min(end, to);
    total += Math.max(0, until - Math.max(start, covered));
    covered = Math.max(covered, until);
  }
  return total;
}

export function classifyTask(task: TaskFacts, end: ShiftEnd): TaskState {
  if (task.answered) return "answered";
  if (task.shownAt == null) return "not_shown";
  if (!task.hasOptions) return "error";
  if (end.reason === "manual") return "ignored";
  if (end.reason !== "time_up" && end.reason !== "auto" && end.reason !== "link_lost") return "not_enough_time";
  // Задача без своего срока: истёк он или нет, сказать нельзя — в пользу участника.
  if (task.deadlineSeconds == null) return "not_enough_time";
  // Сколько секунд смены задача ждала: не больше, чем прошло по часам сервера,
  // и не больше, чем прошло в самой смене (паузы и закрытая вкладка не считаются).
  // Время, когда решать было нельзя (ответ на другую задачу не уходил), вычитается из времени смены.
  const blocked = blockedSeconds(end.blocked ?? [], task.shownElapsed ?? 0, end.elapsed ?? Infinity);
  const byServer = Math.max(0, (end.finishedAt - task.shownAt) / 1000) * Math.max(1, end.speed);
  const byShift = end.elapsed == null || task.shownElapsed == null ? byServer : Math.max(0, end.elapsed - task.shownElapsed);
  return Math.min(byServer, byShift - blocked) > task.deadlineSeconds ? "ignored" : "not_enough_time";
}

export interface SkippableTask {
  contentId: string;
  sourceType: string;
  /** у основных кейсов — первичные компетенции, у сигналов — их компетенция */
  primaryCompetencies?: string[];
  options: Array<{ score: number; competencyScores?: Record<string, number> }>;
}

/** Ноль с весом кейса. Компетенции — только первичные, которые измеряет хотя бы один вариант. */
export function ignoredDecision(task: SkippableTask) {
  const measurable = (task.primaryCompetencies ?? []).filter((id) =>
    task.options.some((option) => Object.hasOwn(option.competencyScores ?? {}, id)));
  return {
    caseId: task.contentId,
    sourceType: task.sourceType,
    score: 0,
    competencyScores: Object.fromEntries(measurable.map((id) => [id, 0])),
  };
}

/** Сколько игнорированные задачи могли добавить к сумме баллов. */
export function possibleGain(
  tasks: SkippableTask[],
  input: { difficulty: SimulationDifficulty; settings?: SimulationScoringSettings | null },
) {
  const coefficient = getTimeEvaluationCoefficient(input.difficulty, Boolean(input.settings?.timeInfluenceEnabled));
  const total = tasks.reduce((sum, task) =>
    sum + Math.max(0, ...task.options.map((option) => option.score))
      * getCaseWeightRatio(task.contentId, task.sourceType, input.settings), 0);
  return Math.round(total * coefficient);
}

export interface SkippedTaskEntry {
  taskKey: string;
  sourceType: string;
  contentId: string;
  cycle: number;
  title: string;
  state: "ignored" | "error" | "not_enough_time" | "no_weight";
  /** время показа по часам смены, например «10:24»; пусто, если не показывалась */
  shownSimTime: string;
  shownAt: string;
}

export interface TaskReport {
  ignoredCount: number;
  possibleGain: number;
  /** игнорированные, с ошибкой и те, где не хватило времени */
  tasks: SkippedTaskEntry[];
}

export const taskKey = (sourceType: string, contentId: string, cycle: number) => `${sourceType}:${contentId}:${cycle}`;

export const ruleLabel = (rule: number | null | undefined) => `Правило оценки ${rule === SCORING_RULE ? 2 : 1}`;

export const TASK_STATE_TITLES: Record<SkippedTaskEntry["state"], string> = {
  ignored: "Пропущено, учтено нулём",
  error: "Ошибка кейса, не учтено",
  not_enough_time: "Не хватило времени, не учтено",
  no_weight: "Пропущено, вес кейса 0: на итог не влияет",
};

/** Строка участнику: только число и баллы, без названий. */
export function skippedNotice(skipped: { count: number; possibleGain: number } | null | undefined) {
  if (!skipped?.count) return null;
  const gain = skipped.possibleGain;
  const word = gain % 10 === 1 && gain % 100 !== 11 ? "балла" : "баллов";
  return `Не пройдено задач: ${skipped.count}. Они могли добавить к итогу до ${gain} ${word}.`;
}

export const SKIPPED_EXPLANATION = "Непройденное снижает средний балл.";

/** Очистка результатов не трогает: у правила 2 пропуски или ноль при ответах — настоящий итог. */
export function isHonestZero(
  result: { scoringRule?: number | null; averageScore?: number | string | null; taskReportJson?: string | null } | null | undefined,
  answers: number,
) {
  if (result?.scoringRule !== SCORING_RULE) return false;
  if (Number((JSON.parse(result.taskReportJson || "{}") as Partial<TaskReport>).ignoredCount || 0) > 0) return true;
  return answers > 0 && Number(result.averageScore) === 0;
}

/** Звонки, на которые участник не ответил сразу: наблюдение оценщику, не оценка. */
export function unansweredCalls(calls: Array<{ key?: string; kind: string; outcome: string; message?: string; simTime: string; title?: string }>) {
  return calls.filter((call) => call.outcome !== "answered").map((call) => ({
    key: String(call.key ?? `${call.simTime}:${call.title}`),
    time: call.simTime,
    title: `${call.kind === "video" ? "Видеозвонок" : "Звонок"}: ${call.title || "без названия"}`,
    outcome: call.outcome === "message" ? `Ответил сообщением: «${call.message ?? ""}»` : "Пропущен",
  }));
}

/** Разделы списка оценщика: порядок тот же на экране, в PDF и Excel. */
export function skippedSections(report: TaskReport | null | undefined) {
  return (["ignored", "no_weight", "error", "not_enough_time"] as const)
    .map((state) => ({ state, title: TASK_STATE_TITLES[state], tasks: (report?.tasks ?? []).filter((task) => task.state === state) }))
    .filter((section) => section.tasks.length > 0);
}

/**
 * Сильные стороны и зоны развития по правилу 2 из измеренных компетенций.
 * Зоны развития — самые низкие среди тех, что ниже ожидаемого уровня. Сильные — самые высокие,
 * строго выше зон развития и нуля: одна компетенция не стоит в обоих списках.
 */
export function pickHighlights<T extends { avg: number }>(measured: T[], count: number, expected: number) {
  const ascending = [...measured].sort((left, right) => left.avg - right.avg);
  const weaknesses = ascending.filter((item) => item.avg < expected).slice(0, count);
  // Равный балл не делится на «сильный» и «слабый»: сильная сторона строго выше всех зон развития.
  const ceiling = Math.max(0, ...weaknesses.map((item) => item.avg));
  const strengths = ascending.reverse().filter((item) => item.avg > ceiling).slice(0, count);
  return { strengths, weaknesses };
}
/** Подпись пустого списка сильных сторон или зон развития. */
export const NOTHING_FOUND_YET = "Пока не выявлены";
