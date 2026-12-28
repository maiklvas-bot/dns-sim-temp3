/** Лента дня: порядок поступления кейсов и сигналов каналов, минуты и сроки. */
import { ArrowDown, ArrowUp, Wand2 } from "lucide-react";
import { TipButton } from "@/features/cabinet/CabShell";
import { autoAssignScheduleTimes, getScheduleSourceLabel, type ScheduleRow } from "../schedule/schedule-utils";
import type { AdminWorkspaceApi } from "../hooks/useAdminWorkspace";
import { sourceName } from "./words";

const COLUMNS = [
  ["arrivalMinute", "Минута поступления", false],
  ["minIntervalSeconds", "Мин. интервал, сек", true],
  ["maxIntervalSeconds", "Макс. интервал, сек", true],
  ["decisionDeadlineSeconds", "Срок решения, сек", false],
  ["reminderIntervalSeconds", "Повтор напоминания, сек", false],
] as const;

export default function AdminSchedule({ admin }: { admin: AdminWorkspaceApi }) {
  const { scheduleDraft, setScheduleDraft, saving, drafts } = admin;

  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title">
          <h1>Лента дня</h1>
          <small>{drafts.schedule.dirty ? "Есть несохранённые изменения" : "Порядок поступления кейсов и каналов"}</small>
        </div>
        <button type="button" className="cab-btn" onClick={() => setScheduleDraft(autoAssignScheduleTimes(scheduleDraft))} data-testid="adm-schedule-auto"><Wand2 />Распределить время</button>
        {drafts.schedule.dirty && <button type="button" className="cab-btn" onClick={drafts.schedule.discard} data-testid="adm-schedule-discard">Отменить изменения</button>}
        <button type="button" className="cab-btn cab-primary" onClick={admin.saveSchedule} disabled={saving} data-testid="adm-schedule-save">{saving ? "Сохраняем…" : "Сохранить расписание"}</button>
      </header>
      <section className="cab-pn">
        <small>Кнопки «выше» и «ниже» пересчитывают минуты прихода; минуту, срок решения и повтор можно поправить вручную.</small>
        {scheduleDraft.length === 0 ? <p className="cab-mute">Событий нет: добавьте кейс или сигнал канала.</p> : (
          <div className="cab-tbl-wrap">
            <table className="adm-schedule" data-testid="adm-schedule">
              <thead>
                <tr>
                  <th scope="col">№</th><th scope="col">Событие</th>
                  {COLUMNS.map(([key, label]) => <th key={key} scope="col">{label}</th>)}
                  <th scope="col" aria-label="Порядок" />
                </tr>
              </thead>
              <tbody>
                {scheduleDraft.map((row, index) => (
                  <tr key={row.rowId} data-row={row.rowId}>
                    <td className="cab-n">{index + 1}</td>
                    <td className="adm-event">
                      <span className="cab-chip">{row.sourceType === "messenger" ? sourceName("messenger") : getScheduleSourceLabel(row.sourceType)}</span> <small>{row.id}</small>
                      <b>{row.title}</b>
                      <small>{row.subtitle}</small>
                    </td>
                    {COLUMNS.map(([key, label, casesOnly]) => (
                      <td key={key}>
                        {casesOnly && row.sourceType !== "main_case" ? <span className="adm-none">—</span> : (
                          <input className="cab-field adm-num" inputMode="numeric" aria-label={`${label}: ${row.id}`} data-field={key}
                            value={String(row[key] ?? "")}
                            onChange={(event) => admin.updateScheduleRow(row.rowId, { [key]: event.target.value ? Number(event.target.value) : null } as Partial<ScheduleRow>)} />
                        )}
                      </td>
                    ))}
                    <td className="adm-end">
                      <span className="cab-row">
                        <TipButton tip="Выше" className="cab-btn cab-square" onClick={() => admin.moveScheduleRow(row.rowId, -1)} disabled={index === 0}><ArrowUp /></TipButton>
                        <TipButton tip="Ниже" className="cab-btn cab-square" onClick={() => admin.moveScheduleRow(row.rowId, 1)} disabled={index === scheduleDraft.length - 1}><ArrowDown /></TipButton>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
