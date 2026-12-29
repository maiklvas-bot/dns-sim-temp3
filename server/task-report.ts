/**
 * Правило оценки 2: что стало с каждой назначенной задачей смены. Всё берётся из снимка,
 * сохранённых ответов и записей о показе; от участника — только факт показа и секунда смены.
 */
import { extractScenarioDeadline, getSimTimeFromElapsed } from "@shared/simulation-timing";
import { getCaseWeightRatio } from "@shared/simulation-scoring";
import {
  classifyTask,
  ignoredDecision,
  possibleGain,
  taskKey,
  type ShiftEnd,
  type SkippableTask,
  type SkippedTaskEntry,
  type TaskReport,
} from "@shared/skipped-tasks";
import type { ScoringSnapshot } from "./session-scoring";
import type { SessionAnswer, SimulationSession } from "@shared/schema";

interface TaskEvent {
  taskKey: string;
  kind: string;
  shownElapsed: number | null;
  createdAt: string;
}

export function buildTaskReport(
  snapshot: ScoringSnapshot,
  session: Pick<SimulationSession, "selectedCaseIdsJson" | "timeLimit">,
  answers: Array<Pick<SessionAnswer, "sourceType" | "contentId" | "cycle">>,
  events: TaskEvent[],
  end: ShiftEnd,
) {
  const answered = new Set(answers.map((answer) => taskKey(answer.sourceType, answer.contentId, answer.cycle)));
  const shown = new Map(events.filter((event) => event.kind === "shown").map((event) => [event.taskKey, event]));
  const totalSeconds = Number(session.timeLimit || 0) * 60;
  const entries: SkippedTaskEntry[] = [];
  const ignored: SkippableTask[] = [];

  for (const [key, item] of Object.entries(snapshot.items)) {
    const [sourceType, ...rest] = key.split(":");
    const contentId = rest.join(":");
    item.cycles.forEach((options, index) => {
      if (item.cycleMeta && !item.cycleMeta[index]?.active) return;
      const cycle = index + 1;
      const id = taskKey(sourceType, contentId, cycle);
      const info = item.tasks?.[index];
      const show = shown.get(id);
      const shownElapsed = show?.shownElapsed ?? null;
      const simTime = shownElapsed == null ? "" : getSimTimeFromElapsed(shownElapsed, totalSeconds);
      // Сначала срок, по которому шёл таймер участника; без таймера — граница из настроек.
      const deadlineSeconds = info?.deadlineSeconds
        ?? (info && shownElapsed != null
          ? extractScenarioDeadline(info.texts, simTime, shownElapsed, Number(session.timeLimit))?.totalSeconds ?? null
          : null)
        ?? info?.boundarySeconds ?? null;
      const classified = classifyTask({
        answered: answered.has(id),
        hasOptions: options.length > 0,
        shownAt: show ? Date.parse(show.createdAt) : null,
        shownElapsed,
        deadlineSeconds,
      }, end);
      if (classified === "answered" || classified === "not_shown") return;
      // Вес кейса 0: пропуск ничего не меняет в итоге и участнику не считается.
      const state = classified === "ignored" && getCaseWeightRatio(contentId, sourceType, snapshot.settings) === 0
        ? "no_weight" : classified;
      if (state === "ignored") {
        ignored.push({ contentId, sourceType, primaryCompetencies: item.primaryCompetencies, options });
      }
      entries.push({
        taskKey: id, sourceType, contentId, cycle, state,
        title: info?.title || contentId,
        shownSimTime: simTime,
        shownAt: show?.createdAt || "",
      });
    });
  }

  // Выбранного кейса нет в снимке: его удалили или выключили до старта.
  for (const contentId of JSON.parse(session.selectedCaseIdsJson || "[]") as string[]) {
    if (snapshot.items[`main_case:${contentId}`]) continue;
    entries.push({
      taskKey: taskKey("main_case", contentId, 1), sourceType: "main_case", contentId, cycle: 1,
      state: "error", title: contentId, shownSimTime: "", shownAt: "",
    });
  }

  const report: TaskReport = {
    ignoredCount: ignored.length,
    possibleGain: possibleGain(ignored, snapshot),
    tasks: entries,
  };
  return { report, ignored: ignored.map(ignoredDecision) };
}
