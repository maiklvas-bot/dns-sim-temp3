/** Пропущенные задачи (правило оценки 2): строка участнику и список оценщику. Оба вида. */
import { SKIPPED_EXPLANATION, skippedNotice, skippedSections, unansweredCalls, type TaskReport } from "@shared/skipped-tasks";

export function SkippedNotice({ skipped, className }: { skipped: { count: number; possibleGain: number } | null | undefined; className: string }) {
  const notice = skippedNotice(skipped);
  if (!notice) return null;
  return (
    <section className={className} data-testid="skipped-notice">
      <p className="text-sm"><b>{notice}</b> {SKIPPED_EXPLANATION}</p>
    </section>
  );
}

export function SkippedList({ report, calls, className }: {
  report: TaskReport | null | undefined;
  /** передаются только там, где журнала звонков нет рядом */
  calls?: Parameters<typeof unansweredCalls>[0];
  className: string;
}) {
  const sections = skippedSections(report);
  const missed = unansweredCalls(calls ?? []);
  if (sections.length === 0 && missed.length === 0) return null;
  const groups = [
    ...sections.map((section) => ({
      key: section.state as string,
      title: section.title,
      rows: section.tasks.map((task) => ({ key: task.taskKey, time: task.shownSimTime, text: task.title })),
    })),
    ...(missed.length ? [{
      key: "calls",
      title: "Звонки без ответа (на балл не влияют)",
      rows: missed.map((call) => ({ key: call.key, time: call.time, text: `${call.title}. ${call.outcome}` })),
    }] : []),
  ];
  return (
    <section className={className} data-testid="skipped-list">
      {groups.map((group) => (
        <div key={group.key} className="mb-3 last:mb-0" data-testid={`skipped-${group.key}`}>
          <h3 className="mb-1 text-sm font-semibold">{group.title}: {group.rows.length}</h3>
          <ul className="text-[13px] leading-relaxed">
            {group.rows.map((row) => (
              <li key={row.key} className="grid grid-cols-[6rem_1fr] gap-2 py-0.5">
                <span className="tabular-nums opacity-80">{row.time ? `с ${row.time}` : "не показана"}</span>
                <span>{row.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
