/** Прохождения: список с отбором в сравнение и карточка одного результата. */
import { useState } from "react";
import { ArrowLeft, Download, FileSpreadsheet, Trash2 } from "lucide-react";
import { Legend, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from "recharts";
import { CabDialog } from "@/features/cabinet/CabDialog";
import { MAX_COMPARISON_ITEMS, formatDateTimeLabel, formatScoreValue, formatTechnicalStatus } from "../admin-model";
import { factOf, measured, sourceName } from "./words";
import { SkippedList, SkippedNotice } from "@/components/skipped-tasks";
import { hasResultScore } from "@/lib/result-rules";
import { ruleLabel } from "@shared/skipped-tasks";
import type { AdminWorkspaceApi } from "../hooks/useAdminWorkspace";

const comparable = (item: any) => item.technicalStatus === "completed" || item.technicalStatus === "interrupted";
const statusTone = (status: string) => (status === "completed" ? "cab-ok" : status === "in_progress" ? "cab-warn" : "cab-bad");

// В строке списка числа ответов нет: о них говорят записанные компетенции и пропуски.
const scored = hasResultScore;

function Status({ value }: { value: string }) {
  return <span className={`cab-chip ${statusTone(value)}`}>{formatTechnicalStatus(value)}</span>;
}

export default function AdminResults({ admin, onCompare }: { admin: AdminWorkspaceApi; onCompare: () => void }) {
  const [openId, setOpenId] = useState<number | null>(null);
  // Удалённый или отфильтрованный результат карточку не держит: возвращаемся к списку.
  const opened = openId !== null && openId === admin.selectedResultId;
  return opened
    ? <Detail admin={admin} onBack={() => setOpenId(null)} />
    : <List admin={admin} onCompare={onCompare} onOpen={(id) => { admin.setSelectedResultId(id); setOpenId(id); }} />;
}

function List({ admin, onCompare, onOpen }: { admin: AdminWorkspaceApi; onCompare: () => void; onOpen: (id: number) => void }) {
  const { resultsQuery, comparisonSelection, setComparisonSelection, selectedResultId } = admin;
  const results = (resultsQuery.data || []) as any[];
  const exported = results.find((item) => item.id === selectedResultId);
  const toggle = (id: number, on: boolean) => setComparisonSelection((current) => {
    if (!on) return current.filter((item) => item !== id);
    return current.length >= MAX_COMPARISON_ITEMS || current.includes(id) ? current : [...current, id];
  });

  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>Прохождения</h1><small>Отметьте до {MAX_COMPARISON_ITEMS} завершённых, чтобы сравнить</small></div>
        <select className="cab-field adm-filter" aria-label="Статус" value={admin.resultStatusFilter} onChange={(event) => admin.setResultStatusFilter(event.target.value)} data-testid="adm-results-status">
          <option value="">Все статусы</option>
          <option value="in_progress">В процессе</option>
          <option value="completed">Завершено</option>
          <option value="interrupted">Прервано</option>
        </select>
        <input className="cab-field adm-filter" aria-label="Участник" placeholder="ФИО" value={admin.resultParticipantFilter} onChange={(event) => admin.setResultParticipantFilter(event.target.value)} data-testid="adm-results-name" />
        <button type="button" className="cab-btn" onClick={admin.exportResultsExcel} disabled={admin.excelLoading} data-testid="adm-results-excel"><FileSpreadsheet />{admin.excelLoading ? "Экспорт…" : "Excel"}</button>
        <button type="button" className="cab-btn cab-primary" onClick={onCompare} data-testid="adm-results-compare">{comparisonSelection.length ? `Сравнить ${comparisonSelection.length}` : "Сравнить"}</button>
      </header>
      <section className="cab-pn">
        {resultsQuery.isLoading ? <p className="cab-mute">Загрузка результатов…</p>
          : results.length === 0 ? <p className="cab-mute" data-testid="adm-results-empty">Прохождений по этому отбору нет.</p>
            : (
              <div className="cab-tbl-wrap">
                <table data-testid="adm-results">
                  <thead><tr><th scope="col" aria-label="В сравнение" /><th scope="col">Участник</th><th scope="col">Начало</th><th scope="col">Статус</th><th scope="col">Баллы</th><th scope="col">Средний</th><th scope="col">Правило</th><th scope="col">Код</th><th scope="col" aria-label="Действия" /></tr></thead>
                  <tbody>
                    {results.map((item) => {
                      const id = Number(item.id);
                      const checked = comparisonSelection.includes(id);
                      return (
                        <tr key={id} className={item.id === selectedResultId ? "adm-current" : undefined}>
                          <td><input type="checkbox" className="adm-check" aria-label={`В сравнение: ${item.participantName}`} checked={checked} disabled={!comparable(item) || (!checked && comparisonSelection.length >= MAX_COMPARISON_ITEMS)} onChange={(event) => toggle(id, event.target.checked)} /></td>
                          <td><b>{item.participantName}</b></td>
                          <td>{formatDateTimeLabel(item.startedAt)}</td>
                          <td><Status value={item.technicalStatus} /></td>
                          <td>{scored(item) ? <b className="cab-n">{item.totalScore}</b> : "—"}</td>
                          <td className="cab-n">{scored(item) ? formatScoreValue(item.averageScore) : "—"}</td>
                          <td className="cab-mute">{ruleLabel(item.scoringRule)}</td>
                          <td className="cab-mute cab-n">#{id}</td>
                          <td className="adm-end"><button type="button" className="cab-btn" onClick={() => onOpen(item.id)} data-testid={`adm-result-open-${id}`}>Открыть</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
        {exported && <small>В Excel вторым листом уйдут ответы из выделенной строки: {exported.participantName}.</small>}
      </section>
    </>
  );
}

/** Подпись оси в несколько строк: длинные названия не выходят за край. */
function AxisLabel({ x, y, textAnchor, payload }: any) {
  const lines = String(payload.value).split(" ");
  return (
    <text x={x} y={y - (lines.length - 1) * 6} textAnchor={textAnchor} fill="var(--cab-ink2)" fontSize={12}>
      {lines.map((line, index) => <tspan key={index} x={x} dy={index ? 13 : 0}>{line}</tspan>)}
    </text>
  );
}

/** Ожидание и результат только по измеренным компетенциям: пропуск не рисуется нулём. */
function Profile({ data, participant }: { data: Array<{ competency: string; target: number; fact: number | null }>; participant?: string }) {
  const known = data.filter((row): row is { competency: string; target: number; fact: number } => row.fact !== null);
  const rest = data.filter((row) => row.fact === null);
  return (
    <section className="cab-pn" data-testid="adm-result-profile">
      <h2>Компетенции: ожидание и результат</h2>
      <small>Ожидание — профиль по текущему набору кейсов. Результат — выбранное прохождение{participant ? `: ${participant}` : ""}.</small>
      {known.length >= 3 ? (
        <div className="adm-radar">
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={known.map((row) => ({ ...row, target: measured(row.target) }))} outerRadius="62%">
              <PolarGrid stroke="var(--cab-fill-hover)" />
              <PolarAngleAxis dataKey="competency" tick={<AxisLabel />} />
              <PolarRadiusAxis angle={90} domain={[0, 5]} tick={{ fill: "var(--cab-ink2)", fontSize: 10 }} />
              <Tooltip contentStyle={{ background: "var(--cab-opaque)", border: "none", borderRadius: 12 }} labelStyle={{ color: "var(--glass-ink)" }} />
              <Legend wrapperStyle={{ fontSize: 13 }} />
              <Radar name="Ожидание" dataKey="target" stroke="var(--cab-ink2)" strokeDasharray="5 4" fill="var(--cab-ink2)" fillOpacity={0.08} strokeWidth={2} />
              <Radar name="Результат" dataKey="fact" stroke="var(--glass-accent-ring)" fill="var(--glass-accent-ring)" fillOpacity={0.18} strokeWidth={2} />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      ) : known.map((row) => (
        <div key={row.competency} className="adm-comp">
          <span>{row.competency}</span>
          <span className="cab-ln">
            <i style={{ width: `${Math.min(100, row.fact * 20)}%` }} />
            {measured(row.target) && <u style={{ left: `${Math.min(99, row.target * 20)}%` }} />}
          </span>
          <b className="cab-n">{row.fact.toFixed(1)}</b>
        </div>
      ))}
      {known.length > 0 && known.length < 3 && <small>Черта — ожидание. Диаграмма строится от трёх измеренных компетенций.</small>}
      {rest.length > 0 && <small data-testid="adm-result-unmeasured">Не измерялось: {rest.map((row) => row.competency).join(", ")}.</small>}
    </section>
  );
}

function Detail({ admin, onBack }: { admin: AdminWorkspaceApi; onBack: () => void }) {
  const { resultDetailQuery, radarChartData, selectedResultSummary } = admin;
  const [asking, setAsking] = useState(false);
  const data = resultDetailQuery.data as any;
  const session = data?.session;
  const answers = data?.answers?.length || 0;
  const competencies = admin.competencies as Array<{ id: string }>;
  const profile = (radarChartData as Array<{ competency: string; target: number; fact: number }>).map((row, index) => ({
    ...row,
    fact: row.fact > 0 ? row.fact : factOf(data?.result?.competencyAverages, competencies[index]?.id, answers),
  }));

  return (
    <>
      <header className="cab-hd">
        <button type="button" className="cab-btn" onClick={onBack} data-testid="adm-result-back"><ArrowLeft />К списку</button>
        <div className="cab-hd-title">
          <h1>{session?.participantName || "Результат"}</h1>
          {session && <small>Оценщик: {session.evaluatorName || "—"} • {formatTechnicalStatus(session.technicalStatus)} • {ruleLabel(session.scoringRule)}</small>}
        </div>
        <button type="button" className="cab-btn" onClick={admin.exportSelectedResultPdf} disabled={admin.pdfLoading || !admin.selectedResultReport} data-testid="adm-result-pdf"><Download />{admin.pdfLoading ? "PDF…" : "Скачать PDF"}</button>
        <button type="button" className="cab-btn cab-danger" onClick={() => setAsking(true)} disabled={admin.deleteResultLoading || !data} data-testid="adm-result-delete"><Trash2 />{admin.deleteResultLoading ? "Удаляем…" : "Удалить"}</button>
      </header>
      {!data ? <p className="cab-mute">{resultDetailQuery.isError ? "Детали результата не загрузились." : "Загрузка деталей результата…"}</p> : (
        <>
          <div className="cab-equal cab-col3">
            {([["Начало", formatDateTimeLabel(session.startedAt)], ["Завершение", formatDateTimeLabel(session.completedAt)], ["Баллы и средний", data.result && (answers > 0 || Number(data.result.averageScore) > 0 || admin.selectedResultReport?.skipped?.count) ? `${data.result.totalScore} / ${data.result.averageScore}` : "не измерялось"]] as const).map(([label, value]) => (
              <div key={label} className="cab-tile"><small>{label}</small><b className="cab-n">{value}</b></div>
            ))}
          </div>
          <SkippedNotice skipped={admin.selectedResultReport?.skipped} className="cab-pn" />
          <SkippedList report={admin.selectedResultReport?.taskReport} calls={admin.selectedResultReport?.calls} className="cab-pn" />
          <div className="cab-split">
            <section className="cab-pn">
              <h2>Ответы</h2>
              <div className="cab-stack" data-testid="adm-result-answers">
                {(data.answers || []).length === 0 && <p className="cab-mute">Ответов нет.</p>}
                {(data.answers || []).map((answer: any) => (
                  <article key={answer.id} className="cab-tile">
                    <div className="adm-answer-head">
                      <b>{answer.caseTitle}</b>
                      <b className="cab-n">{answer.score}</b>
                    </div>
                    <small>{answer.details?.channelLabel || sourceName(answer.sourceType)} • {answer.simTime}</small>
                    <span>{answer.optionText}</span>
                    {(answer.details?.timerPenalty ?? 0) > 0 && <span className="cab-chip cab-bad">штраф: -{answer.details.timerPenalty}</span>}
                    {answer.details?.timer?.label && (
                      <div className="cab-row cab-wrap">
                        <span className="cab-chip">Таймер: {answer.details.timer.label}</span>
                        <span className="cab-chip">Зона: {answer.details?.zoneLabel || "—"}</span>
                        <span className="cab-chip">Ответственный: {answer.details?.responsibility || "—"}</span>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
            <Profile data={profile} participant={selectedResultSummary?.participantName} />
          </div>
        </>
      )}
      {asking && (
        <CabDialog title="Удалить результат?" description={`Прохождение ${session?.participantName || ""} будет удалено. Это действие нельзя отменить.`} onClose={() => setAsking(false)} testId="adm-result-confirm">
          <div className="cab-row cab-end">
            <button type="button" className="cab-btn" onClick={() => setAsking(false)} data-testid="adm-result-keep">Отмена</button>
            <button type="button" className="cab-btn cab-danger" onClick={() => { setAsking(false); void admin.removeSelectedResult(); }} data-testid="adm-result-remove">Удалить</button>
          </div>
        </CabDialog>
      )}
    </>
  );
}
