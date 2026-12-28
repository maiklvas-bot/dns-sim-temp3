/**
 * Балл считает сервер.
 *
 * При создании смены сохраняется снимок всего, от чего зависит балл: варианты
 * выбранных кейсов и каналов, веса, влияние времени, сложность. Клиент присылает
 * только, какой вариант выбран и с каким таймером; баллы берутся из снимка,
 * формулы — из shared, те же, что у клиента. Правка контента или настроек после
 * старта на идущую смену не влияет.
 *
 * Решения новых смен принимает /decide. Таймер по-прежнему приходит от клиента.
 */
import {
  calculateSimulationScoreSummary,
  getTimerPenalty,
  resolveDecisionScore,
  type SimulationDifficulty,
  type SimulationScoringDecision,
  type SimulationScoringSettings,
} from "@shared/simulation-scoring";
import { SCORING_RULE } from "@shared/skipped-tasks";
import { decisionDeadlineSeconds } from "@shared/simulation-timing";
import type { CaseOption, MetricEffects, PublicSimulationContent, SessionSourceType } from "@shared/simulation-content";
import { toCycleMeta, type CycleMeta } from "@shared/case-flow";
import { publicOptionId } from "./option-id";

export interface SnapshotOption {
  id: string;
  level: number;
  text: string;
  score: number;
  competencyScores: Record<string, number>;
  /** Ниже — то, что нужно для ответа участнику. Нет у снимков, сделанных раньше. */
  publicId?: string;
  effects?: MetricEffects;
  nextCycleId?: string | null;
  nextDelaySeconds?: number | null;
}

export interface ChannelSelection {
  email: string[];
  messenger: string[];
  video: string[];
}

export interface ChannelSetup {
  enabledChannels?: { email?: boolean; messenger?: boolean; video?: boolean };
  selectedChannelItemIds?: ChannelSelection;
}

export interface SnapshotItem {
  /** Варианты по циклам в том же порядке, в каком их нумерует движок участника. */
  cycles: SnapshotOption[][];
  /** Есть обратная ссылка на цикл — участник может законно пройти его повторно. */
  repeatable: boolean;
  cycleMeta?: CycleMeta[];
  /** Ниже — для правила 2: название, компетенции и срок решения каждого этапа на момент старта. */
  primaryCompetencies?: string[];
  /**
   * deadlineSeconds — срок, по которому идёт таймер участника (или null); boundarySeconds — граница
   * «успел/не успел» для пропуска у задачи без таймера. Таймера и штрафов она не даёт.
   */
  tasks?: Array<{ title: string; deadlineSeconds: number | null; boundarySeconds: number; texts: string[] }>;
}

export interface ScoringSnapshot {
  /** 2 — решения принимает только /decide */
  version: 1 | 2;
  /** Участник видит варианты перемешанными: результаты до и после несопоставимы по порядку. */
  optionOrder?: "shuffled-v1";
  difficulty: SimulationDifficulty;
  settings: SimulationScoringSettings;
  items: Record<string, SnapshotItem>;
  /** Нужен восстановлению live-смены: в самой сессии выбор элементов каналов не хранится. */
  selectedChannelItemIds?: ChannelSelection;
  /** Результат сохранён без списка решений и досчитывается по приходящим ответам. */
  resultFromAnswers?: boolean;
  /** Смену восстанавливали: в очередь попали все неотвеченные этапы, достижимость не проверяется. */
  openCycles?: boolean;
  /** 2 — пропущенные задачи входят в итог; нет поля — прежние формулы. */
  scoringRule?: number;
}

export interface DecisionRef {
  sourceType: SessionSourceType;
  contentId: string;
  cycle: number;
  optionId?: string | null;
  optionText?: string | null;
  timestamp?: string | null;
  timer?: { wasOverdue?: boolean; overdueSeconds?: number } | null;
}

/** Предел повторов одного цикла в кейсе с обратной ссылкой. */
const MAX_CYCLE_VISITS = 10;

const snapshotOption = (sourceType: SessionSourceType, contentId: string) => (option: CaseOption): SnapshotOption => ({
  id: option.id,
  publicId: publicOptionId(sourceType, contentId, option.id),
  effects: option.effects,
  nextCycleId: option.nextCycleId || null,
  nextDelaySeconds: option.nextDelaySeconds ?? null,
  level: option.level,
  text: option.text,
  score: option.score,
  competencyScores: option.competency_scores || {},
});

/** Название и срок сигнала канала. У писем срока нет: движок участника его не заводит. */
function channelTask(sourceType: "email" | "messenger" | "video", item: any) {
  const boundarySeconds = decisionDeadlineSeconds(sourceType, item.timing);
  if (sourceType === "email") return { title: `Письмо: ${item.subject}`, deadlineSeconds: null, boundarySeconds, texts: [] };
  const messenger = sourceType === "messenger";
  return {
    title: messenger ? `ТёрКограмм: ${item.senderName}` : `Видео: ${item.title}`,
    deadlineSeconds: item.timing?.decisionDeadlineSeconds ?? null,
    boundarySeconds,
    texts: messenger ? [item.senderName, item.message] : [item.title, item.situation],
  };
}

export function buildScoringSnapshot(
  content: PublicSimulationContent & { settings?: SimulationScoringSettings },
  difficulty: SimulationDifficulty,
  selectedCaseIds: string[],
  { enabledChannels, selectedChannelItemIds }: ChannelSetup = {},
): ScoringSnapshot {
  const items: Record<string, SnapshotItem> = {};

  for (const caseItem of content.cases) {
    if (!selectedCaseIds.includes(caseItem.id)) continue;
    items[`main_case:${caseItem.id}`] = {
      cycles: caseItem.cycles.map((cycle) =>
        cycle.options.filter((option) => (option.status || "active") === "active")
          .map(snapshotOption("main_case", caseItem.id))),
      cycleMeta: caseItem.cycles.map(toCycleMeta),
      primaryCompetencies: caseItem.primaryCompetencies || [],
      // Те же тексты и тот же срок, что берёт движок участника при показе.
      tasks: caseItem.cycles.map((cycle) => ({
        title: cycle.title || caseItem.title,
        deadlineSeconds: (cycle.timing || caseItem.timing)?.decisionDeadlineSeconds ?? null,
        boundarySeconds: decisionDeadlineSeconds("main_case", cycle.timing, caseItem.timing),
        texts: [cycle.situation, cycle.signal.content, caseItem.trigger.text, caseItem.description],
      })),
      repeatable: caseItem.cycles.some((cycle, index) => cycle.options.some((option) => {
        const target = caseItem.cycles.findIndex((item) => item.id === option.nextCycleId);
        return target >= 0 && target <= index;
      })),
    };
  }

  const channels = [
    ["email", content.emailCases],
    ["messenger", content.messengerCases],
    ["video", content.videoCases],
  ] as const;
  for (const [sourceType, list] of channels) {
    // Как у движка участника: канал выключен только явным false, пустой список — все элементы.
    if (enabledChannels?.[sourceType] === false) continue;
    const selected = selectedChannelItemIds?.[sourceType] || [];
    for (const item of list) {
      if (selected.length > 0 && !selected.includes(item.id)) continue;
      items[`${sourceType}:${item.id}`] = {
        cycles: [item.options.filter((option) => (option.status || "active") === "active")
          .map(snapshotOption(sourceType, item.id))],
        repeatable: false,
        primaryCompetencies: item.primaryCompetency ? [item.primaryCompetency] : [],
        tasks: [channelTask(sourceType, item)],
      };
    }
  }

  return {
    version: 2,
    optionOrder: "shuffled-v1",
    resultFromAnswers: true,
    scoringRule: SCORING_RULE,
    difficulty,
    settings: {
      caseWeights: content.settings?.caseWeights || {},
      timeInfluenceEnabled: Boolean(content.settings?.timeInfluenceEnabled),
    },
    items,
    selectedChannelItemIds,
  };
}

/** null — сессия создана до появления снимка. */
export function parseScoringSnapshot(json: string | null | undefined): ScoringSnapshot | null {
  return json ? JSON.parse(json) as ScoringSnapshot : null;
}

/** Решение по снимку: вариант по id, иначе по тексту внутри того же кейса и цикла. */
function findOption(snapshot: ScoringSnapshot, ref: DecisionRef): SnapshotOption | null {
  const key = `${ref.sourceType}:${ref.contentId}`;
  if (!Object.hasOwn(snapshot.items, key)) return null;
  const options = snapshot.items[key].cycles[ref.cycle - 1] || [];

  const byId = options.find((option) => option.id === ref.optionId);
  if (byId) return byId;

  const byText = options.filter((option) => option.text === ref.optionText);
  // Два одинаковых текста с разной оценкой неразличимы: не угадываем.
  const distinct = new Set(byText.map((option) => JSON.stringify([option.score, option.competencyScores])));
  return distinct.size === 1 ? byText[0] : null;
}

export function resolveDecision(snapshot: ScoringSnapshot, ref: DecisionRef) {
  const option = findOption(snapshot, ref);
  if (!option) return null;
  // У писем штрафа за просрочку нет.
  const timer = ref.sourceType === "email" ? null : ref.timer;
  return {
    option,
    score: resolveDecisionScore(option.score, timer),
    timerPenalty: getTimerPenalty(timer),
  };
}

export function scoreDecisions(
  snapshot: ScoringSnapshot,
  refs: DecisionRef[],
  /** правило 2: нули за игнорированные задачи, с весом кейса */
  ignored: SimulationScoringDecision[] = [],
) {
  const seen = new Set<string>();
  const visits = new Map<string, number>();
  let unmatched = 0;

  const decisions = refs.flatMap((ref) => {
    const resolved = resolveDecision(snapshot, ref);
    if (!resolved) {
      unmatched += 1;
      return [];
    }

    const cycleKey = `${ref.sourceType}:${ref.contentId}:${ref.cycle}`;
    const repeatable = snapshot.items[`${ref.sourceType}:${ref.contentId}`].repeatable;
    const key = repeatable ? `${cycleKey}:${ref.timestamp}` : cycleKey;
    const count = visits.get(cycleKey) || 0;
    if (seen.has(key) || count >= MAX_CYCLE_VISITS) return [];
    seen.add(key);
    visits.set(cycleKey, count + 1);

    return [{
      caseId: ref.contentId,
      sourceType: ref.sourceType,
      score: resolved.score,
      competencyScores: resolved.option.competencyScores,
    }];
  });

  const summary = calculateSimulationScoreSummary({
    decisions: [...decisions, ...ignored],
    difficulty: snapshot.difficulty,
    settings: snapshot.settings,
  });

  return {
    totalScore: summary.totalScore,
    averageScore: summary.averageScore,
    competencyAverages: summary.competencyAverages,
    unmatched,
  };
}

/** Решения из сохранённых ответов — когда клиент не прислал их вместе с результатом. */
export function decisionsFromAnswers(answers: Array<{
  sourceType: string;
  contentId: string;
  cycle: number;
  optionText: string;
  timestamp: string;
  detailsJson: string;
  decisionKey?: string | null;
}>): DecisionRef[] {
  return answers.map((answer) => {
    const details = JSON.parse(answer.detailsJson || "{}");
    return {
      sourceType: answer.sourceType as SessionSourceType,
      contentId: answer.contentId,
      cycle: answer.cycle,
      optionId: details.optionId,
      optionText: answer.optionText,
      // У решения через /decide заход различает ключ: два захода могут попасть в одну миллисекунду.
      timestamp: answer.decisionKey || answer.timestamp,
      timer: details.timer,
    };
  });
}
