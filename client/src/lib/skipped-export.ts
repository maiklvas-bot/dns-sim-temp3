/** Лист Excel оценщика: пропущенные задачи и звонки без ответа. */
import { skippedSections, unansweredCalls, type TaskReport } from "@shared/skipped-tasks";

export function skippedSheets(report: TaskReport | null | undefined, calls: Parameters<typeof unansweredCalls>[0]) {
  const tasks = skippedSections(report).flatMap((section) =>
    section.tasks.map((task) => [task.shownSimTime, task.title, section.title]));
  const missed = unansweredCalls(calls ?? []).map((call) => [call.time, call.title, `${call.outcome}. На балл не влияет`]);
  if (tasks.length + missed.length === 0) return [];
  return [{ name: "Пропущенные", rows: [["Время показа", "Задача или звонок", "Состояние"], ...tasks, ...missed] }];
}
