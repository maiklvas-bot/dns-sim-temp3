/** Сравнение до пяти прохождений: карточки, таблицы, выводы и письма. */
import { CalendarClock, FileText, Mail, X } from "lucide-react";
import type { CompetencyDefinition } from "@shared/simulation-content";
import MailDialog from "@/features/cabinet/MailDialog";
import { TipButton } from "@/features/cabinet/CabShell";
import {
  COMPARISON_CHARACTERISTICS,
  MAX_COMPARISON_ITEMS,
  buildComparisonGroupConclusion,
  buildComparisonInsights,
  buildComparisonMetricRows,
  formatComparisonInsightItem,
  formatDifficultyLabel,
  formatScoreValue,
  formatTechnicalStatus,
  getComparisonCardScore,
  getComparisonOverallScore,
  getParticipantInitials,
  type KnownScore,
} from "../admin-model";
import { factOf } from "./words";
import { mixedRulesWarning } from "@/lib/result-rules";
import { SCORING_RULE } from "@shared/skipped-tasks";
import type { AdminWorkspaceApi } from "../hooks/useAdminWorkspace";

// Настоящий ноль — измерение: различаем по записи в итогах и числу ответов.
const known: KnownScore = (row, id) => (row.report?.scoringRule === SCORING_RULE
  ? row.report.measuredIds.includes(id)
  : Number(row.competencyAverages[id] || 0) > 0
    || factOf(row.detail?.result?.competencyAverages, id, row.answersCount) !== null);
const none = <span className="adm-none">не измерялось</span>;
// Есть что показать как оценку. Детали не загрузились — это не «не измерялось».
const rated = (row: { answersCount: number; isError: boolean; report?: { skipped: { count: number } | null } | null }, score: number) =>
  score > 0 || (!row.isError && (row.answersCount > 0 || Boolean(row.report?.skipped?.count)));
const absent = (row: { isError: boolean }) => (row.isError ? <span className="adm-none">—</span> : none);

const bar = (value: number) => (
  <span className="cab-ln"><i style={{ width: `${Math.max(0, Math.min(value, 5)) * 20}%` }} /></span>
);

export default function AdminComparison({ admin, onPick }: { admin: AdminWorkspaceApi; onPick: () => void }) {
  const { comparisonRows, comparisonSelection, setComparisonSelection, completedResults, competencies, mailDialog, setMailDialog } = admin;
  const metrics = buildComparisonMetricRows(comparisonRows, competencies, (value) => <b className="cab-n">{value}</b>, known);
  const insights = buildComparisonInsights(comparisonRows, competencies, known);
  const conclusion = buildComparisonGroupConclusion(insights);
  const mailRow = mailDialog && comparisonRows.find((row) => row.id === mailDialog.rowId);
  const pair = comparisonRows.length === 2;
  const mixed = mixedRulesWarning(comparisonRows.filter((row) => row.report).map((row) => row.report!.scoringRule));
  const names = comparisonRows.map((row) => <th key={row.id} scope="col">{row.participantName}</th>);

  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>Сравнение</h1><small>Выбрано: {comparisonSelection.length}/{MAX_COMPARISON_ITEMS} · шкала 0–5</small></div>
        <button type="button" className="cab-btn" onClick={() => setComparisonSelection([])} disabled={comparisonSelection.length === 0} data-testid="adm-compare-clear"><X />Очистить</button>
        <button type="button" className="cab-btn" onClick={onPick} data-testid="adm-compare-pick">Изменить состав</button>
      </header>
      {mixed && <div className="cab-note" role="alert" data-testid="adm-compare-rules">{mixed}</div>}
      {comparisonRows.length === 0 ? (
        <section className="cab-pn"><p className="cab-mute" data-testid="adm-compare-empty">
          {completedResults.length === 0 ? "Нет завершенных симуляций для сравнения." : "Отметьте сотрудников в списке прохождений, чтобы собрать сравнительную таблицу."}
        </p></section>
      ) : (
        <>
          <div className="adm-people" data-testid="adm-compare-people">
            {comparisonRows.map((row) => {
              const score = getComparisonCardScore(row);
              return (
                <section key={row.id} className="cab-pn adm-person">
                  <div className="adm-person-head">
                    <span className="adm-avatar" aria-hidden="true">{getParticipantInitials(row.participantName)}</span>
                    <div className="adm-person-name"><b>{row.participantName}</b><small>#{row.id} · {formatDifficultyLabel(row.difficulty)}</small></div>
                    <TipButton tip="Убрать из сравнения" className="cab-btn cab-square" onClick={() => setComparisonSelection((current) => current.filter((id) => id !== row.id))} data-testid={`adm-compare-remove-${row.id}`}><X /></TipButton>
                  </div>
                  <div className="cab-row">{row.isLoading || rated(row, score) ? <b className="adm-score cab-n">{row.isLoading ? "…" : formatScoreValue(score)}</b> : absent(row)}<span className="cab-chip">{row.isLoading ? "Загрузка" : formatTechnicalStatus(row.technicalStatus)}</span></div>
                  {rated(row, score) && bar(score)}
                  {row.isError && <p className="cab-note cab-note-bad" role="alert">Детали результата не загрузились.</p>}
                  <div className="adm-person-actions">
                    <button type="button" className="cab-btn" onClick={() => setMailDialog({ rowId: row.id, mode: "contact" })} data-testid={`adm-mail-contact-${row.id}`}><Mail />Письмо</button>
                    <button type="button" className="cab-btn" onClick={() => setMailDialog({ rowId: row.id, mode: "results" })} disabled={!row.report} data-testid={`adm-mail-results-${row.id}`}><FileText />Отчёт</button>
                    <button type="button" className="cab-btn" onClick={() => setMailDialog({ rowId: row.id, mode: "training" })} data-testid={`adm-mail-training-${row.id}`}><CalendarClock />Обучение</button>
                  </div>
                </section>
              );
            })}
          </div>
          <section className="cab-pn">
            <h2>Оценка компетенций</h2>
            <div className="cab-tbl-wrap">
              <table data-testid="adm-compare-table" className="adm-even">
                <thead><tr><th scope="col">Показатель</th>{names}{pair && <th scope="col">Разница</th>}</tr></thead>
                <tbody>
                  {metrics.map((metric) => (
                    <tr key={metric.label}><td>{metric.label}</td>{comparisonRows.map((row) => <td key={row.id} className="adm-wrap">{metric.label === "Общая оценка" && !row.isLoading && !rated(row, getComparisonOverallScore(row)) ? absent(row) : metric.render(row)}</td>)}{pair && <td />}</tr>
                  ))}
                  {competencies.map((competency: CompetencyDefinition) => {
                    const values = comparisonRows.map((row) => Number(row.competencyAverages[competency.id] || 0));
                    const measuredHere = comparisonRows.map((row) => known(row, competency.id));
                    const best = Math.max(...values);
                    const difference = pair && measuredHere[0] && measuredHere[1] ? values[0] - values[1] : null;
                    return (
                      <tr key={competency.id}>
                        <td>{competency.name}</td>
                        {comparisonRows.map((row, index) => (
                          <td key={row.id}>
                            {!measuredHere[index] ? <span className="adm-none">{row.isLoading ? "…" : row.isError ? "—" : "не измерялось"}</span> : (
                              <span className="adm-cell">
                                <b className={`cab-n${values[index] === best ? " adm-best" : ""}`}>{formatScoreValue(values[index])}</b>
                                {bar(values[index])}
                              </span>
                            )}
                          </td>
                        ))}
                        {pair && <td className="cab-n">{difference === null ? "—" : `${difference > 0 ? "+" : difference < 0 ? "−" : ""}${formatScoreValue(Math.abs(difference))}`}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <section className="cab-pn">
            <h2>Характеристики прохождения</h2>
            <div className="cab-tbl-wrap">
              <table className="adm-even">
                <thead><tr><th scope="col">Параметр</th>{names}</tr></thead>
                <tbody>
                  {COMPARISON_CHARACTERISTICS.map((item) => (
                    <tr key={item.label}><td>{item.label}</td>{comparisonRows.map((row) => <td key={row.id}>{item.render(row)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="cab-pn" data-testid="adm-compare-insights">
            <h2>Выводы по сравнению</h2>
            <small>Сводка переводит баллы компетенций в управленческие выводы: сильные стороны, слабые зоны, риски и вопросы для руководителя.</small>
            {conclusion && <p className="cab-note cab-note-plain">{conclusion}</p>}
            <div className="adm-people">
              {insights.map((insight) => (
                <article key={insight.rowId} className="cab-tile">
                  <div className="adm-answer-head"><b>{insight.participantName}</b><b className="cab-n">{insight.overallScore > 0 || (comparisonRows.find((row) => row.id === insight.rowId)?.answersCount ?? 0) > 0 ? formatScoreValue(insight.overallScore) : "—"}</b></div>
                  <span>{insight.summary}</span>
                  {([["Сильные стороны", insight.strongCompetencies], ["Слабые зоны", insight.weakCompetencies]] as const).map(([title, items]) => (
                    <div key={title}>
                      <h3>{title}</h3>
                      <ul className="adm-ul">
                        {items.length > 0 ? items.map((item) => <li key={item.id}>{formatComparisonInsightItem(item)}</li>) : <li>{insight.emptyHighlights}</li>}
                      </ul>
                    </div>
                  ))}
                  {insight.leaderNotes.map((item) => <span key={item} className="cab-mute">{item}</span>)}
                  <h3>Риски</h3>
                  <ul className="adm-ul">{insight.risks.map((item) => <li key={item}>{item}</li>)}</ul>
                  <h3>Вопросы руководителю</h3>
                  <ol className="adm-ul adm-ol">{insight.questions.map((item) => <li key={item}>{item}</li>)}</ol>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
      {mailDialog && mailRow && (
        <MailDialog
          key={`${mailDialog.rowId}-${mailDialog.mode}`}
          initialMode={mailDialog.mode}
          participantName={mailRow.participantName}
          defaultEmail={mailRow.participantEmail}
          report={mailRow.report}
          onClose={() => setMailDialog(null)}
        />
      )}
    </>
  );
}
