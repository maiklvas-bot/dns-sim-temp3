/**
 * Контент для участника. Разбор кейса, комментарии методиста, баллы, эффекты,
 * переходы и компетенции — это ответы к заданию: до выбора участник их не получает.
 * Id вариантов непрозрачны, порядок вариантов не связан с уровнем.
 */
import type {
  CaseCycle,
  CaseOption,
  PublicSimulationContent,
  RuntimeOption,
  RuntimeSimulationContent,
  SessionSourceType,
} from "@shared/simulation-content";
import { publicOptionId } from "./option-id";

function toParticipantOptions(sourceType: SessionSourceType, contentId: string, options: CaseOption[]): RuntimeOption[] {
  return options
    .filter((option) => (option.status || "active") === "active")
    .map((option) => ({
      id: publicOptionId(sourceType, contentId, option.id),
      text: option.text,
      status: option.status || "active",
    }))
    .sort((left, right) => (left.id < right.id ? -1 : 1));
}

/** Неактивный этап остаётся на своём месте (движок считает по номерам), но без текстов. */
function toParticipantCycle(caseId: string, cycle: CaseCycle) {
  if ((cycle.status || "active") === "active") {
    return { ...cycle, options: toParticipantOptions("main_case", caseId, cycle.options) };
  }
  return {
    ...cycle,
    title: null,
    description: null,
    source: null,
    situation: "",
    signal: { type: cycle.signal.type, content: "" },
    imageAssetId: null,
    imageUrl: null,
    audioAssetId: null,
    audioUrl: null,
    options: [],
  };
}

function toParticipantChannel<T extends { id: string; options: CaseOption[]; primaryCompetency: string }>(
  sourceType: SessionSourceType,
  items: T[],
) {
  return items.map((item) => ({
    ...item,
    primaryCompetency: "",
    options: toParticipantOptions(sourceType, item.id, item.options),
  }));
}

export function toParticipantContent<T extends PublicSimulationContent>(
  content: T,
): Omit<T, keyof PublicSimulationContent> & RuntimeSimulationContent {
  return {
    ...content,
    cases: content.cases.map((item) => {
      const {
        businessProblem: _businessProblem,
        hiddenCause: _hiddenCause,
        dataPoints: _dataPoints,
        falseTrails: _falseTrails,
        corrections: _corrections,
        acceptedIssues: _acceptedIssues,
        qaStatus: _qaStatus,
        ...visible
      } = item;
      return {
        ...visible,
        primaryCompetencies: [],
        secondaryCompetencies: [],
        cycles: item.cycles.map((cycle) => toParticipantCycle(item.id, cycle)),
      };
    }),
    emailCases: toParticipantChannel("email", content.emailCases),
    messengerCases: toParticipantChannel("messenger", content.messengerCases),
    videoCases: toParticipantChannel("video", content.videoCases),
  };
}
