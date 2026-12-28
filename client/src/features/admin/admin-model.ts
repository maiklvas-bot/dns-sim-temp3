/** Кабинет администратора: данные и расчёты без разметки. Общие для прежнего и нового вида. */
import type { ReactNode } from "react";
import type { ChatInfo, CompetencyDefinition, EmailCase, MessengerCase, SimCase, VideoCase } from "@shared/simulation-content";
import type { NotificationChannelKey } from "@/data/audio-map";
import { buildReportFromSessionDetails, EXPECTED_COMPETENCY_LEVEL } from "@/lib/report-data";
import { NOTHING_FOUND_YET, pickHighlights, ruleLabel, SCORING_RULE } from "@shared/skipped-tasks";
import { DEFAULT_SIMULATION_BRIEFING_HTML } from "@/lib/runtime-content";
import type { AdminChannelTab as ChannelTab, SystemSoundSettingKey } from "./admin-types";
import type { AdminTabKey as TabKey } from "./admin-types";

export const MAX_COMPARISON_ITEMS = 5;

export type ComparisonReport = ReturnType<typeof buildReportFromSessionDetails>;

export interface ComparisonResultRow {
  id: number;
  participantName: string;
  evaluatorName: string;
  difficulty: string;
  technicalStatus: string;
  startedAt: string;
  completedAt: string | null;
  totalScore: number;
  averageScore: number;
  answersCount: number;
  competencyAverages: Record<string, number>;
  participantEmail: string;
  report: ComparisonReport | null;
  detail: any | null;
  isLoading: boolean;
  isError: boolean;
}

export interface ComparisonCompetencyInsight {
  id: string;
  name: string;
  value: number;
  groupAverage: number;
  isGroupBest: boolean;
}

export interface ComparisonParticipantInsight {
  rowId: number;
  participantName: string;
  overallScore: number;
  summary: string;
  strongCompetencies: ComparisonCompetencyInsight[];
  weakCompetencies: ComparisonCompetencyInsight[];
  /** Что писать вместо пустого списка. */
  emptyHighlights: string;
  leaderNotes: string[];
  risks: string[];
  questions: string[];
}

export interface ComparisonMetricDefinition {
  label: string;
  render: (row: ComparisonResultRow) => ReactNode;
}

export const SETTINGS_FIELD_INFO = [
  {
    key: "firstSignalMinSeconds",
    label: "Первый сигнал: минимум, сек",
    shortName: "Мин. до старта",
    description: "Минимальное время до появления первого события после старта симуляции.",
    effect: "Влияет на скорость, с которой участник получает первое управленческое давление.",
    upExample: "Если увеличить значение, у участника будет больше времени на вход в контекст.",
    downExample: "Если уменьшить значение, первый сигнал прилетит почти сразу после запуска.",
  },
  {
    key: "firstSignalMaxSeconds",
    label: "Первый сигнал: максимум, сек",
    shortName: "Макс. до старта",
    description: "Верхняя граница ожидания первого события.",
    effect: "Определяет разброс случайного времени появления первого кейса.",
    upExample: "Если увеличить значение, симуляция может стартовать мягче и менее предсказуемо.",
    downExample: "Если уменьшить значение, первый кейс всегда будет приходить быстро.",
  },
  {
    key: "signalIntervalMinSeconds",
    label: "Интервал сигналов: минимум, сек",
    shortName: "Мин. интервал",
    description: "Минимальный промежуток между основными звонками и кейсами.",
    effect: "Задаёт нижнюю границу плотности нагрузки.",
    upExample: "Если увеличить значение, поток сигналов станет более разреженным.",
    downExample: "Если уменьшить значение, участнику придётся быстрее переключаться между задачами.",
  },
  {
    key: "signalIntervalMaxSeconds",
    label: "Интервал сигналов: максимум, сек",
    shortName: "Макс. интервал",
    description: "Максимальная пауза между основными сигналами.",
    effect: "Расширяет или сужает разброс случайного расписания.",
    upExample: "Если увеличить значение, симуляция станет менее плотной.",
    downExample: "Если уменьшить значение, кейсы будут идти более равномерно и чаще.",
  },
  {
    key: "reminderIntervalSeconds",
    label: "Базовый повтор напоминания, сек",
    shortName: "Базовый повтор",
    description: "Общее значение по умолчанию для повторов там, где в кейсе не указан свой интервал.",
    effect: "Используется как запасной интервал напоминаний в системной логике.",
    upExample: "Если увеличить значение, запасные повторы будут приходить реже.",
    downExample: "Если уменьшить значение, система будет настойчивее напоминать о неотработанных задачах.",
  },
  {
    key: "easyAutoCaseCount",
    label: "Кейсов на лёгком",
    shortName: "Лёгкий набор",
    description: "Количество кейсов, автоматически выбираемых для лёгкой сложности.",
    effect: "Влияет на объём задания и итоговую длительность режима.",
    upExample: "Если увеличить значение, даже лёгкая симуляция станет длиннее.",
    downExample: "Если уменьшить значение, лёгкий режим будет короче и проще.",
  },
  {
    key: "mediumAutoCaseCount",
    label: "Кейсов на среднем",
    shortName: "Средний набор",
    description: "Количество кейсов для автоматической сборки среднего уровня.",
    effect: "Определяет нагрузку в базовом режиме оценки.",
    upExample: "Если увеличить значение, у участника будет больше управленческих развилок.",
    downExample: "Если уменьшить значение, средний режим станет ближе к ознакомительному.",
  },
  {
    key: "hardAutoCaseCount",
    label: "Кейсов на сложном",
    shortName: "Сложный набор",
    description: "Количество кейсов для сложной симуляции.",
    effect: "Напрямую влияет на общий объём стрессовой нагрузки.",
    upExample: "Если увеличить значение, сложный режим станет длиннее и насыщеннее.",
    downExample: "Если уменьшить значение, сложный режим будет менее изматывающим.",
  },
  {
    key: "defaultTimePerCaseMinutes",
    label: "Минут на кейс",
    shortName: "Норматив кейса",
    description: "Нормативное время на обработку одного кейса.",
    effect: "Используется для темпа симуляции, расчёта длины прохождения и логики таймеров.",
    upExample: "Если увеличить значение, симуляция получит больше общего времени на тот же набор кейсов.",
    downExample: "Если уменьшить значение, участник будет работать в более жёстком темпе.",
  },
  {
    key: "minSimulationMinutes",
    label: "Минимум минут симуляции",
    shortName: "Мин. длительность",
    description: "Нижняя граница общей продолжительности сессии.",
    effect: "Не даёт очень короткому набору кейсов завершиться слишком быстро.",
    upExample: "Если увеличить значение, даже короткая сессия сохранит рабочую продолжительность.",
    downExample: "Если уменьшить значение, короткие сценарии будут завершаться быстрее.",
  },
] as const;

export const EXPECTATION_LABELS = [
  "Ожидания минимальные",
  "Ожидания заметно ниже среднего",
  "Ожидания ниже среднего",
  "Ожидания умеренные",
  "Ожидания рабочие",
  "Ожидания средние",
  "Ожидания выше среднего",
  "Ожидания высокие",
  "Ожидания очень высокие",
  "Ожидания экспертные",
] as const;

export const TIME_PROFILE_CONFIG = {
  easy: { label: "Лёгкое время", ratio: 1.1, recommendation: "110% времени" },
  medium: { label: "Среднее время", ratio: 1.0, recommendation: "100% времени" },
  hard: { label: "Сложное время", ratio: 0.8, recommendation: "80% времени" },
} as const;

export const CASE_SIGNAL_TYPE_OPTIONS = [
  { value: "call", label: "Звонок" },
  { value: "message", label: "Сообщение" },
  { value: "zone_signal", label: "Сигнал зоны" },
  { value: "email", label: "Почта" },
  { value: "visitor", label: "Посетитель" },
] as const;

export const STORE_ZONE_OPTIONS = [
  { value: "торговый_зал", label: "Торговый зал" },
  { value: "склад", label: "Склад" },
  { value: "выдача", label: "Выдача" },
  { value: "начальство", label: "Начальство" },
] as const;

export const STORE_EFFECT_FIELDS = [
  {
    key: "queue",
    label: "Торг. зал / поток",
    zone: "Торг. зал",
    metric: "Покупатели в зале",
    helper: "Положительное значение усиливает поток покупателей, отрицательное снижает управляемость зала.",
  },
  {
    key: "conversion",
    label: "Торг. зал / конверсия",
    zone: "Торг. зал",
    metric: "Конверсия",
    helper: "Положительное значение повышает долю покупок, отрицательное показывает потерю продаж.",
  },
  {
    key: "morale",
    label: "Команда / мораль",
    zone: "Команда",
    metric: "Настроение команды",
    helper: "Положительное значение поддерживает смену, отрицательное усиливает напряжение.",
  },
  {
    key: "revenue_impact",
    label: "Финансы / выручка",
    zone: "Финансы",
    metric: "Выручка за день",
    helper: "Положительное значение добавляет продажи, отрицательное фиксирует упущенную выручку.",
  },
  {
    key: "delivery_status",
    label: "Выдача / скорость",
    zone: "Выдача",
    metric: "Скорость выдачи",
    helper: "Положительное значение ускоряет выдачу, отрицательное увеличивает ожидание.",
  },
] as const;

export const DRAFT_STORAGE_KEYS = {
  signalWizard: "dns-simcenter.admin.signalWizardDraft",
} as const;

export function clampNumber(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function normalizeCaseWeightsDraft(value: Record<string, any> | null | undefined) {
  if (!value || typeof value !== "object") {
    return {};
  }

  const source = value.caseWeights && typeof value.caseWeights === "object"
    ? value.caseWeights
    : value.caseWeightsJson && typeof value.caseWeightsJson === "object"
      ? value.caseWeightsJson
      : {};

  return Object.fromEntries(
    Object.entries(source).map(([key, weight]) => [
      key,
      clampNumber(Number(weight) || 0, 0, 100),
    ]),
  );
}

export function getCaseWeightValue(caseWeights: Record<string, number>, caseId: string) {
  const explicit = Number(caseWeights[caseId]);
  return Number.isFinite(explicit) ? clampNumber(explicit, 0, 100) : 100;
}

export function buildCaseCompetencyProfile(entity: Pick<SimCase, "id" | "title" | "cycles">) {
  const totals: Record<string, number> = {};
  const counts: Record<string, number> = {};

  (entity.cycles || []).forEach((cycle: any) => {
    (cycle.options || []).forEach((option: any) => {
      Object.entries(option.competency_scores || {}).forEach(([competencyId, score]) => {
        totals[competencyId] = (totals[competencyId] || 0) + Number(score || 0);
        counts[competencyId] = (counts[competencyId] || 0) + 1;
      });
    });
  });

  return Object.fromEntries(
    Object.entries(totals).map(([competencyId, total]) => [
      competencyId,
      Math.round((total / Math.max(1, counts[competencyId] || 1)) * 10) / 10,
    ]),
  );
}

export function buildOptionCompetencyProfile(
  options: Array<{ competency_scores?: Record<string, number> | null }> | null | undefined,
) {
  const totals: Record<string, number> = {};
  const counts: Record<string, number> = {};

  (options || []).forEach((option) => {
    Object.entries(option.competency_scores || {}).forEach(([competencyId, score]) => {
      totals[competencyId] = (totals[competencyId] || 0) + Number(score || 0);
      counts[competencyId] = (counts[competencyId] || 0) + 1;
    });
  });

  return Object.fromEntries(
    Object.entries(totals).map(([competencyId, total]) => [
      competencyId,
      Math.round((total / Math.max(1, counts[competencyId] || 1)) * 10) / 10,
    ]),
  );
}

export function buildEntityCompetencyProfile(entity: any) {
  if (!entity) {
    return {};
  }

  if (Array.isArray(entity.cycles)) {
    return buildCaseCompetencyProfile(entity);
  }

  if (Array.isArray(entity.options)) {
    return buildOptionCompetencyProfile(entity.options);
  }

  return {};
}

export function buildCaseRouteRows(caseItem: SimCase | null | undefined) {
  if (!caseItem) {
    return [];
  }

  return (caseItem.cycles || []).flatMap((cycle, cycleIndex) => (
    (cycle.options || [])
      .filter((option: any) => (option.status || "active") === "active")
      .map((option: any, optionIndex: number) => {
        const linkedCycle = option.nextCycleId && option.nextCycleId !== "__complete"
          ? (caseItem.cycles || []).find((item) => item.id === option.nextCycleId)
          : null;
        const fallbackCycle = (caseItem.cycles || [])[cycleIndex + 1] || null;
        const targetLabel = option.nextCycleId === "__complete"
          ? "Завершить кейс"
          : linkedCycle
            ? `Цикл ${linkedCycle.cycle}`
            : fallbackCycle
              ? `Цикл ${fallbackCycle.cycle} по порядку`
              : "Финал кейса";

        return {
          id: `${cycle.id || cycleIndex}-${option.id || optionIndex}`,
          from: `Цикл ${cycleIndex + 1}, ответ ${optionIndex + 1}`,
          targetLabel,
          delay: Number(option.nextDelaySeconds || 0),
          text: option.text || "Ответ без текста",
        };
      })
  ));
}

export function buildWeightedCompetencyProfile(
  cases: SimCase[],
  caseWeights: Record<string, number>,
) {
  const totals: Record<string, number> = {};
  const weightTotals: Record<string, number> = {};

  cases.forEach((caseItem) => {
    const weight = getCaseWeightValue(caseWeights, caseItem.id) / 100;
    const profile = buildCaseCompetencyProfile(caseItem);

    Object.entries(profile).forEach(([competencyId, score]) => {
      totals[competencyId] = (totals[competencyId] || 0) + score * weight;
      weightTotals[competencyId] = (weightTotals[competencyId] || 0) + weight;
    });
  });

  return Object.fromEntries(
    Object.entries(totals).map(([competencyId, total]) => [
      competencyId,
      Math.round((total / Math.max(weightTotals[competencyId] || 1, 0.0001)) * 10) / 10,
    ]),
  );
}

export function buildCompetencyBarData(
  competencies: CompetencyDefinition[],
  aggregateProfile: Record<string, number>,
  selectedProfile: Record<string, number>,
  selectedWeight: number,
) {
  return competencies.map((competency) => ({
    name: competency.name,
    shortName: competency.name.length > 18 ? `${competency.name.slice(0, 18)}…` : competency.name,
    aggregate: Number(aggregateProfile[competency.id] || 0),
    selected: Math.round((Number(selectedProfile[competency.id] || 0) * (selectedWeight / 100)) * 10) / 10,
  }));
}

export function buildCompetencyRadarData(
  competencies: CompetencyDefinition[],
  targetProfile: Record<string, number>,
  factProfile: Record<string, number>,
) {
  return competencies.map((competency) => ({
    competency: competency.name,
    target: Number(targetProfile[competency.id] || 0),
    fact: Number(factProfile[competency.id] || 0),
  }));
}

export function getChannelEntityTitle(entity: any, mode: ChannelTab) {
  if (!entity) return "";
  if (mode === "email") return entity.subject || entity.id || "Письмо";
  if (mode === "messenger") return entity.senderName || entity.id || "Сообщение";
  return entity.title || entity.id || "Видео";
}

export function getChannelEntityDescription(entity: any, mode: ChannelTab) {
  if (!entity) return "";
  if (mode === "email") return entity.preview || entity.body || "";
  if (mode === "messenger") return entity.message || "";
  return entity.situation || "";
}

export function getChannelModeLabel(mode: ChannelTab) {
  if (mode === "email") return "Почта";
  if (mode === "messenger") return "Мессенджер";
  return "Видео";
}

export function estimateExpectationLevel(
  cases: SimCase[],
  caseWeights: Record<string, number>,
  timeInfluenceEnabled: boolean,
) {
  if (cases.length === 0) {
    return 1;
  }

  const profile = buildWeightedCompetencyProfile(cases, caseWeights);
  const values = Object.values(profile);
  const avgCompetency = values.length > 0
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
  const avgCaseWeight = cases.reduce((sum, caseItem) => sum + getCaseWeightValue(caseWeights, caseItem.id), 0) / cases.length;
  const weightedLoad = (avgCompetency / 5) * 6 + (avgCaseWeight / 100) * 3 + (timeInfluenceEnabled ? 1 : 0);
  return clampNumber(Math.round(weightedLoad), 1, 10);
}

export function getRecommendedDifficulty(level: number) {
  if (level >= 8) return "hard" as const;
  if (level >= 5) return "medium" as const;
  return "easy" as const;
}

export function normalizeSettingsDraft(value: Record<string, any> | null | undefined) {
  return {
    ...(value || {}),
    preSimulationInstructionHtml: value?.preSimulationInstructionHtml || DEFAULT_SIMULATION_BRIEFING_HTML,
    preSimulationInstructionVideoAssetId: value?.preSimulationInstructionVideoAssetId || null,
    caseWeights: normalizeCaseWeightsDraft(value),
    timeInfluenceEnabled: Boolean(value?.timeInfluenceEnabled),
  };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function getSystemSoundChannel(key: SystemSoundSettingKey): NotificationChannelKey {
  switch (key) {
    case "callSoundAssetId":
      return "call";
    case "emailSoundAssetId":
      return "email";
    case "messengerSoundAssetId":
      return "messenger";
    case "videoSoundAssetId":
      return "video";
    default:
      return "call";
  }
}

export function buildCompetencyAliasMap(competencies: CompetencyDefinition[]) {
  const aliases = new Map<string, string>();
  competencies.forEach((competency) => {
    aliases.set(competency.id.trim().toLowerCase(), competency.id);
    aliases.set(competency.name.trim().toLowerCase(), competency.id);
  });
  return aliases;
}

export function buildCompetencyNameMap(competencies: CompetencyDefinition[]) {
  return new Map(competencies.map((competency) => [competency.id, competency.name]));
}

export function formatCompetencyList(ids: string[] | undefined, competencies: CompetencyDefinition[]) {
  const names = buildCompetencyNameMap(competencies);
  return (ids || []).map((id) => names.get(id) || id).join(", ");
}

export function parseCompetencyList(value: string, competencies: CompetencyDefinition[]) {
  const aliases = buildCompetencyAliasMap(competencies);
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => aliases.get(item.toLowerCase()) || item)
    .filter((item, index, array) => array.indexOf(item) === index);
}

export function formatTechnicalStatus(value: string) {
  switch (value) {
    case "completed":
      return "Завершено";
    case "interrupted":
      return "Прервано";
    case "in_progress":
      return "В процессе";
    default:
      return value || "—";
  }
}

export function formatDifficultyLabel(value: string) {
  switch (value) {
    case "easy":
      return "Легкая";
    case "hard":
      return "Сложная";
    case "medium":
      return "Средняя";
    default:
      return value || "—";
  }
}

export function formatScoreValue(value: number | string | null | undefined) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue.toFixed(1) : "—";
}

export function formatDateTimeLabel(value: string | null | undefined) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function formatDurationBetween(startValue: string | null | undefined, endValue: string | null | undefined) {
  if (!startValue || !endValue) {
    return "—";
  }

  const start = new Date(startValue).getTime();
  const end = new Date(endValue).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return "—";
  }

  const totalMinutes = Math.round((end - start) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) {
    return `${minutes} мин`;
  }

  return `${hours} ч ${minutes} мин`;
}

export function getScoreColor(value: number) {
  if (value >= 4.2) return "#00d4aa";
  if (value >= 3.5) return "#74c0ff";
  if (value >= 2.5) return "#ffc107";
  if (value > 0) return "#ff8a3d";
  return "#3a4a5e";
}

export function getComparisonMetricColor(value: number, minValue: number, maxValue: number) {
  if (!Number.isFinite(value) || !Number.isFinite(minValue) || !Number.isFinite(maxValue) || maxValue <= minValue) {
    return "#dbe7f8";
  }

  const ratio = Math.max(0, Math.min((value - minValue) / (maxValue - minValue), 1));
  const hue = Math.round(4 + ratio * 146);
  const lightness = Math.round(62 - ratio * 10);
  return `hsl(${hue} 86% ${lightness}%)`;
}

export function formatCompetencyHighlights(
  scores: Record<string, number>,
  competencies: CompetencyDefinition[],
  mode: "strong" | "growth",
  known: (id: string) => boolean = (id) => Number(scores[id] || 0) > 0,
  rule = 1,
) {
  if (rule === SCORING_RULE) {
    const measured = competencies.filter((item) => known(item.id))
      .map((item) => ({ name: item.name, avg: Number(scores[item.id] || 0) }));
    if (measured.length === 0) return "—";
    const picked = pickHighlights(measured, 2, EXPECTED_COMPETENCY_LEVEL);
    const names = (mode === "strong" ? picked.strengths : picked.weaknesses).map((item) => item.name);
    return names.length > 0 ? names.join(", ") : NOTHING_FOUND_YET;
  }
  const rows = competencies
    .map((competency) => ({
      id: competency.id,
      name: competency.name,
      value: Number(scores[competency.id] || 0),
    }))
    .filter((item) => known(item.id))
    .sort((left, right) => mode === "strong" ? right.value - left.value : left.value - right.value)
    .slice(0, 2);

  return rows.length > 0 ? rows.map((item) => item.name).join(", ") : "—";
}

export function getComparisonOverallScore(row: ComparisonResultRow) {
  // Правило 2: без измеренных компетенций общей оценкой служит средний балл.
  if (row.report?.scoringRule === SCORING_RULE && row.report.measuredIds.length === 0) return row.averageScore;
  return Number(row.report?.overallAvg ?? row.averageScore ?? 0);
}

/** Балл на карточке сравнения: у правила 1 нулевая сводка, как и раньше, уступает среднему баллу. */
export function getComparisonCardScore(row: ComparisonResultRow) {
  return row.report?.scoringRule === SCORING_RULE
    ? getComparisonOverallScore(row)
    : Number(row.report?.overallAvg || row.averageScore || 0);
}

/** Какие баллы считать измеренными. Прежний вид: только выше нуля. */
export type KnownScore = (row: ComparisonResultRow, competencyId: string) => boolean;
const hasScore: KnownScore = (row, id) => (row.report?.scoringRule === SCORING_RULE
  ? row.report.measuredIds.includes(id)
  : Number(row.competencyAverages[id] || 0) > 0);

export function buildComparisonCompetencyInsights(
  row: ComparisonResultRow,
  rows: ComparisonResultRow[],
  competencies: CompetencyDefinition[],
  known: KnownScore = hasScore,
) {
  return competencies
    .map((competency) => {
      const values = rows.filter((item) => known(item, competency.id)).map((item) => Number(item.competencyAverages[competency.id] || 0));
      const value = Number(row.competencyAverages[competency.id] || 0);
      const bestValue = values.length > 0 ? Math.max(...values) : 0;
      const groupAverage = values.length > 0
        ? values.reduce((sum, item) => sum + item, 0) / values.length
        : 0;

      return {
        id: competency.id,
        name: competency.name,
        value,
        groupAverage,
        isGroupBest: rows.length > 1 && value > 0 && value === bestValue,
      };
    })
    .filter((item) => known(row, item.id));
}

export function formatComparisonInsightItem(item: ComparisonCompetencyInsight) {
  const groupHint = item.isGroupBest ? " · лучший результат в группе" : "";
  return `${item.name}: ${formatScoreValue(item.value)}${groupHint}`;
}

export function getComparisonSummary(row: ComparisonResultRow, overallScore: number, strong: ComparisonCompetencyInsight[]) {
  const strongest = strong[0]?.name;

  if (row.isLoading) {
    return "Детали результата еще загружаются, итоговый вывод появится после получения данных.";
  }

  if (overallScore >= 4.2) {
    return strongest
      ? `Сильный управленческий профиль, можно опираться на ${strongest.toLowerCase()} в сложных сменах.`
      : "Сильный управленческий профиль без выраженного провала по ключевым компетенциям.";
  }

  if (overallScore >= 3.5) {
    return strongest
      ? `Рабочий стабильный профиль: сильнее всего проявлена зона «${strongest}», но есть точки для развития.`
      : "Рабочий стабильный профиль, но требуется уточнить зоны развития по деталям компетенций.";
  }

  if (overallScore >= 2.7) {
    return "Профиль неоднородный: участник справляется с частью ситуаций, но нуждается в сопровождении руководителя.";
  }

  return "Профиль рискованный для самостоятельной управленческой роли: нужен план развития и контроль первых смен.";
}

export function buildComparisonRisks(row: ComparisonResultRow, overallScore: number, weak: ComparisonCompetencyInsight[]) {
  const risks: string[] = [];
  const weakest = weak[0];
  const strongestValue = Number(
    Object.values(row.competencyAverages || {}).reduce((max, value) => Math.max(max, Number(value || 0)), 0),
  );
  const weakestValue = weakest?.value || 0;

  if (row.technicalStatus === "interrupted") {
    risks.push("Результат прерван: выводы по компетенциям могут быть неполными и требуют проверки причин остановки.");
  }

  if (overallScore < 3) {
    risks.push("Низкая общая оценка: в реальной смене возможны ошибки при самостоятельном принятии решений.");
  } else if (overallScore < 3.6) {
    risks.push("Средний общий уровень: без регулярной обратной связи качество решений может быть нестабильным.");
  }

  if (weakest && weakest.value < 3.2) {
    risks.push(`Слабая зона «${weakest.name}»: возможны сбои в задачах, где эта компетенция критична.`);
  }

  if (weak.length > 1 && weak[1].value < 3.4) {
    risks.push(`Вторая зона внимания «${weak[1].name}»: риск усиливается при параллельной нагрузке.`);
  }

  if (strongestValue - weakestValue >= 1.4 && weakest) {
    risks.push("Профиль неровный: сильные стороны могут маскировать провалы в отдельных управленческих сценариях.");
  }

  if (risks.length === 0) {
    risks.push("Критичных рисков по сравнению не видно, но стоит закрепить сильные практики в реальных сменах.");
  }

  return risks.slice(0, 4);
}

export function buildComparisonQuestions(risks: string[], weak: ComparisonCompetencyInsight[], strong: ComparisonCompetencyInsight[]) {
  const questions: string[] = [];
  const weakest = weak[0];
  const strongest = strong[0];

  if (weakest) {
    questions.push(`В каких рабочих ситуациях руководитель уже видел риск по зоне «${weakest.name}» и как он проявлялся?`);
  }

  if (risks.some((risk) => risk.includes("самостоятельн"))) {
    questions.push("Какие решения участнику пока нельзя оставлять без контроля и какой уровень допуска безопасен?");
  }

  if (risks.some((risk) => risk.includes("неровн"))) {
    questions.push("Какие задачи лучше давать участнику только в паре с наставником, чтобы сильные стороны не скрывали слабые зоны?");
  }

  if (strongest) {
    questions.push(`Где можно использовать сильную сторону «${strongest.name}» уже сейчас, чтобы она дала пользу команде?`);
  }

  questions.push("Какой один измеримый результат руководитель ожидает увидеть через 2-4 недели после обратной связи?");

  return questions.filter((item, index, array) => array.indexOf(item) === index).slice(0, 4);
}

export function buildComparisonInsights(rows: ComparisonResultRow[], competencies: CompetencyDefinition[], known?: KnownScore): ComparisonParticipantInsight[] {
  return rows.map((row) => {
    const points = buildComparisonCompetencyInsights(row, rows, competencies, known);
    const rule2 = row.report?.scoringRule === SCORING_RULE;
    const picked = rule2 ? pickHighlights(points.map((item) => ({ ...item, avg: item.value })), 3, EXPECTED_COMPETENCY_LEVEL) : null;
    const strongCompetencies = picked?.strengths ?? [...points].sort((left, right) => right.value - left.value).slice(0, 3);
    const weakCompetencies = picked?.weaknesses ?? [...points].sort((left, right) => left.value - right.value).slice(0, 3);
    const leaderNotes = strongCompetencies
      .filter((item) => item.isGroupBest)
      .slice(0, 2)
      .map((item) => `Лидирует по «${item.name}» среди выбранных сотрудников.`);
    const overallScore = getComparisonOverallScore(row);
    const risks = buildComparisonRisks(row, overallScore, weakCompetencies);

    return {
      rowId: row.id,
      participantName: row.participantName,
      overallScore,
      summary: getComparisonSummary(row, overallScore, strongCompetencies),
      strongCompetencies,
      weakCompetencies,
      emptyHighlights: rule2 && points.length > 0 ? NOTHING_FOUND_YET : "Недостаточно данных по компетенциям.",
      leaderNotes,
      risks,
      questions: buildComparisonQuestions(risks, weakCompetencies, strongCompetencies),
    };
  });
}

export function formatParticipantNameForSentence(value: string) {
  return value.trim().replace(/[.!?]+$/, "");
}

export function buildComparisonGroupConclusion(insights: ComparisonParticipantInsight[]) {
  if (insights.length === 0) {
    return "";
  }

  if (insights.length === 1) {
    const insight = insights[0];
    return `${formatParticipantNameForSentence(insight.participantName)}: фокус обсуждения — закрепить сильные стороны и разобрать риски с руководителем.`;
  }

  const sorted = [...insights].sort((left, right) => right.overallScore - left.overallScore);
  const leader = sorted[0];
  const riskOwner = sorted[sorted.length - 1];

  return `Лучший общий профиль сейчас у ${formatParticipantNameForSentence(leader.participantName)}. Больше всего управленческого внимания требует ${formatParticipantNameForSentence(riskOwner.participantName)}: вопросы руководителю ниже помогут перевести риски в план развития.`;
}

export function getParticipantInitials(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "У";
  }

  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
}

export function buildSuggestionOptions(values: Array<string | null | undefined>) {
  return values
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .filter((value, index, array) => array.indexOf(value) === index)
    .sort((left, right) => left.localeCompare(right, "ru"));
}

/** Номер нового объекта: больше наибольшего занятого. «Количество + 1» после удаления из середины занят, и сохранение перезаписывало бы чужой. */
export function nextNumber(items: Array<{ id: string }> | null | undefined) {
  return (items || []).reduce((max, item) => Math.max(max, Number(/(\d+)$/.exec(item.id)?.[1] || 0)), 0) + 1;
}

/** Место нового объекта в списке — после всех. С номером в коде не совпадает: порядок меняют отдельно. */
export function nextOrder(items: Array<{ sortOrder?: number | null }> | null | undefined) {
  return (items || []).reduce((max, item) => Math.max(max, Number(item.sortOrder || 0)), 0) + 1;
}

export function createEmptyCase(order: number, sortOrder = order): SimCase {
  return {
    id: `CASE-${String(order).padStart(2, "0")}`,
    title: "",
    description: "",
    primaryCompetencies: [],
    secondaryCompetencies: [],
    trigger: { type: "message", source: "", text: "" },
    zones_affected: [],
    cycles: [{
      id: `CASE-${String(order).padStart(2, "0")}__cycle_1`,
      cycle: 1,
      title: "Цикл 1",
      description: "",
      source: "",
      situation: "",
      signal: { type: "message", content: "" },
      zonesAffected: [],
      timing: { decisionDeadlineSeconds: 180, reminderIntervalSeconds: 180 },
      status: "draft",
      isFinal: false,
      priority: "normal",
      criticality: "normal",
      options: [],
      imageAssetId: null,
      imageUrl: null,
      audioAssetId: null,
      audioUrl: null,
    }],
    imageAssetId: null,
    imageUrl: null,
    audioAssetId: null,
    audioUrl: null,
    timing: { minIntervalSeconds: null, maxIntervalSeconds: null, decisionDeadlineSeconds: 180, reminderIntervalSeconds: 180 },
    sortOrder,
    isActive: true,
  };
}

export function createEmptyEmail(order: number, sortOrder = order): EmailCase {
  return {
    id: `EMAIL-${String(order).padStart(2, "0")}`,
    subject: "",
    from: "",
    department: "",
    departmentColor: "#4a9eff",
    preview: "",
    body: "",
    arrivalMinute: order * 10,
    options: [],
    primaryCompetency: "",
    imageAssetId: null,
    imageUrl: null,
    audioAssetId: null,
    audioUrl: null,
    timing: { arrivalMinute: order * 10, decisionDeadlineSeconds: 300, reminderIntervalSeconds: 180 },
    sortOrder,
    isActive: true,
  };
}

export function createEmptyMessenger(order: number, sortOrder = order): MessengerCase {
  return {
    id: `MSG-${String(order).padStart(2, "0")}`,
    chatId: "",
    isGroup: false,
    senderName: "",
    senderRole: "",
    senderAvatar: "",
    message: "",
    arrivalMinute: order * 10,
    options: [],
    primaryCompetency: "",
    imageAssetId: null,
    imageUrl: null,
    audioAssetId: null,
    audioUrl: null,
    timing: { arrivalMinute: order * 10, decisionDeadlineSeconds: 180, reminderIntervalSeconds: 5 },
    sortOrder,
    isActive: true,
  };
}

export function createEmptyVideo(order: number, sortOrder = order): VideoCase {
  return {
    id: `VIDEO-${String(order).padStart(2, "0")}`,
    title: "",
    sender: "",
    role: "",
    senderAvatar: "",
    duration: "1:00",
    situation: "",
    arrivalMinute: order * 10,
    options: [],
    primaryCompetency: "",
    imageAssetId: null,
    imageUrl: null,
    videoAssetId: null,
    videoUrl: null,
    audioAssetId: null,
    audioUrl: null,
    timing: { arrivalMinute: order * 10, decisionDeadlineSeconds: 240, reminderIntervalSeconds: 180 },
    sortOrder,
    isActive: true,
  };
}

export function createEmptyChat(order: number, sortOrder = order): ChatInfo {
  return {
    id: `CHAT-${String(order).padStart(2, "0")}`,
    name: "",
    isGroup: false,
    avatar: "?",
    role: "",
    icon: "",
    members: [],
    sortOrder,
  };
}

export function buildComparisonMetricRows(
  comparisonRows: ComparisonResultRow[],
  competencies: CompetencyDefinition[],
  renderValue: (value: string, color: ReturnType<typeof getComparisonMetricColor>) => ReactNode,
  known: KnownScore = hasScore,
): ComparisonMetricDefinition[] {
  const comparisonOverallScores = comparisonRows.map((row) => getComparisonOverallScore(row));
  const comparisonTotalScores = comparisonRows.map((row) => Number(row.totalScore || 0));
  const comparisonAnswerCounts = comparisonRows.map((row) => Number(row.answersCount || 0));
  const minComparisonOverallScore = Math.min(...comparisonOverallScores);
  const maxComparisonOverallScore = Math.max(...comparisonOverallScores);
  const minComparisonTotalScore = Math.min(...comparisonTotalScores);
  const maxComparisonTotalScore = Math.max(...comparisonTotalScores);
  const minComparisonAnswersCount = Math.min(...comparisonAnswerCounts);
  const maxComparisonAnswersCount = Math.max(...comparisonAnswerCounts);
  return [
    {
      label: "Общая оценка",
      render: (row: ComparisonResultRow) => {
        if (row.isLoading) return "...";
        const value = getComparisonOverallScore(row);
        return renderValue(formatScoreValue(value), getComparisonMetricColor(value, minComparisonOverallScore, maxComparisonOverallScore));
      },
    },
    {
      label: "Итоговые баллы",
      render: (row: ComparisonResultRow) => {
        if (row.isLoading) return "...";
        const value = Number(row.totalScore || 0);
        return renderValue(String(Math.round(value)), getComparisonMetricColor(value, minComparisonTotalScore, maxComparisonTotalScore));
      },
    },
    {
      label: "Ответов",
      render: (row: ComparisonResultRow) => {
        if (row.isLoading) return "...";
        const value = Number(row.answersCount || 0);
        return renderValue(String(value), getComparisonMetricColor(value, minComparisonAnswersCount, maxComparisonAnswersCount));
      },
    },
    {
      label: "Сильные компетенции",
      render: (row: ComparisonResultRow) => row.isLoading ? "..." : formatCompetencyHighlights(row.competencyAverages, competencies, "strong", (id) => known(row, id), row.report?.scoringRule),
    },
    {
      label: "Зоны роста",
      render: (row: ComparisonResultRow) => row.isLoading ? "..." : formatCompetencyHighlights(row.competencyAverages, competencies, "growth", (id) => known(row, id), row.report?.scoringRule),
    },
  ];
}

export const COMPARISON_CHARACTERISTICS = [
    { label: "Код результата", render: (row: ComparisonResultRow) => `#${row.id}` },
    { label: "Статус", render: (row: ComparisonResultRow) => formatTechnicalStatus(row.technicalStatus) },
    { label: "Правило оценки", render: (row: ComparisonResultRow) => ruleLabel(row.report?.scoringRule) },
    { label: "Пропущено задач", render: (row: ComparisonResultRow) => (row.report?.scoringRule === SCORING_RULE ? String(row.report.skipped?.count ?? 0) : "не учитывались") },
    { label: "Сложность", render: (row: ComparisonResultRow) => formatDifficultyLabel(row.difficulty) },
    { label: "Оценщик", render: (row: ComparisonResultRow) => row.evaluatorName || "—" },
    { label: "Старт", render: (row: ComparisonResultRow) => formatDateTimeLabel(row.startedAt) },
    { label: "Завершение", render: (row: ComparisonResultRow) => formatDateTimeLabel(row.completedAt) },
    { label: "Длительность", render: (row: ComparisonResultRow) => formatDurationBetween(row.startedAt, row.completedAt) },
  ];
