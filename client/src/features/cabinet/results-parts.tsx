/** Блоки итогов нового вида: из них собраны пять вкладок и предпросмотр. */
import { NOTHING_FOUND_YET } from "@shared/skipped-tasks";
import { BookOpen } from "lucide-react";
import CompetencyRadar from "@/components/competency-radar";
import { EXTENDED_IPR, TYPE_ICONS, getLearningBenefit } from "@/components/development-plan";
import { getSimulationContentSnapshot } from "@/lib/runtime-content";
import { getImpactfulDecisions } from "@/lib/report-data";
import { getLearningRecommendation } from "@/lib/learning-recommendations";
import type { CallRecord } from "@/features/simulation-engine/simulation-types";
import type { ResultsReport } from "@/hooks/useResultsReport";

export interface PartProps {
  results: ResultsReport;
  /** Служебный просмотр: участник видит только то, что есть в старом виде. */
  staff: boolean;
}

const EXPECTED = 4.0;
const one = (value: number) => value.toFixed(1);
const tone = (score: number) => (score >= EXPECTED ? "cab-ok" : score > EXPECTED - 1 ? "cab-warn" : "cab-bad");
const status = (score: number) => (score >= EXPECTED ? "На уровне" : score > EXPECTED - 1 ? "Ниже" : "Требует работы");
const scoreTone = (score: number) => (score >= 4 ? "cab-ok" : score >= 3 ? "cab-warn" : "cab-bad");
const verdictTone = (avg: number) => (avg >= 3.5 ? "cab-ok" : avg >= 2.5 ? "cab-warn" : "cab-bad");
const duration = (seconds: number) => `${Math.floor(seconds / 60)}м ${seconds % 60}с`;

/** Измерено: компетенция встречается в ответах или имеет балл. */
export function splitMeasured(results: ResultsReport) {
  const seen = new Map<string, Set<string>>();
  for (const decision of results.reportDecisions) {
    for (const id of Object.keys(decision.competencyScores || {})) {
      if (!seen.has(id)) seen.set(id, new Set());
      seen.get(id)!.add(String(decision.caseId || decision.contentId || decision.caseTitle));
    }
  }
  const all = results.report.compScores;
  const isMeasured = (item: { id: string; avg: number }) =>
    item.avg > 0 || seen.has(item.id) || results.report.measuredIds.includes(item.id);
  return {
    total: all.length,
    measured: all.filter(isMeasured),
    unmeasured: all.filter((item) => !isMeasured(item)),
    cases: (id: string) => seen.get(id)?.size ?? 0,
  };
}

export function Verdict({ results }: PartProps) {
  const { verdict, overallAvg } = results.report;
  return (
    <section className="cab-pn">
      <div className="cab-row cab-wrap" style={{ alignItems: "flex-start", gap: 28 }}>
        <div>
          <div className={`cab-score cab-n ${verdictTone(overallAvg)}`}>{results.report.noData ? "—" : overallAvg}</div>
          <small>общий балл из 5</small>
        </div>
        <div className="cab-stack" style={{ flex: "1 1 280px" }}>
          <h2>{verdict.level}</h2>
          <p>{verdict.description}</p>
        </div>
      </div>
    </section>
  );
}

export function Numbers({ results, staff, preview = false }: PartProps & { preview?: boolean }) {
  const { totalDecisions, avgScore, totalMinutes, pauseEntries } = results.report;
  const items: Array<[string | number, string]> = [
    [totalDecisions, "Решений"],
    [avgScore, "Средний балл"],
    ...(preview ? [[results.excellentDecisions, "Отличных (4-5)"], [results.weakDecisions, "Слабых (1-2)"]] as Array<[number, string]> : []),
    [`${totalMinutes} мин`, "Время"],
  ];
  if (staff && !preview) {
    items.push([pauseEntries.length, "Пауз"], [results.reportDecisions.filter((item) => item.timer?.wasOverdue).length, "Просрочек"]);
  }
  return (
    <section className="cab-pn">
      <div className="cab-nums">
        {items.map(([value, label]) => (
          <span key={label} className="cab-pair"><b className="cab-n">{value}</b><small>{label}</small></span>
        ))}
      </div>
    </section>
  );
}

export function RedFlags({ results, staff }: PartProps) {
  const { redFlags, compScores } = results.report;
  const { cases } = splitMeasured(results);
  if (redFlags.length === 0) return null;
  return (
    <section className="cab-pn" data-testid="results-red-flags">
      <h2 className="cab-bad">Критические зоны внимания</h2>
      <p>Балл ниже критического порога 2.0/5. Эти компетенции требуют отдельного разбора и не компенсируются средним результатом профиля.</p>
      <div className="cab-equal cab-col3">
        {redFlags.map((flag) => (
          <div key={flag.id} className="cab-tile">
            <div className="cab-row"><b className="cab-sp">{compScores.find((item) => item.id === flag.id)?.name || flag.id}</b><b className="cab-n cab-bad">{one(flag.score)}/5</b></div>
            <span className="cab-ln"><i className="cab-bad" style={{ width: `${flag.score * 20}%` }} /></span>
            {staff && cases(flag.id) > 0 && <small>Измерено в кейсах: {cases(flag.id)}</small>}
          </div>
        ))}
      </div>
    </section>
  );
}

export function Impactful({ results }: PartProps) {
  const { impactfulDecisions } = results.report;
  if (impactfulDecisions.length === 0) return null;
  return (
    <section className="cab-pn">
      <h2>Решения с самой сильной реакцией системы</h2>
      <div>
        {impactfulDecisions.map((decision: any, index: number) => (
          <div key={`${decision.caseId}-${index}`} className="cab-line cab-row" style={{ alignItems: "flex-start" }}>
            <span className="cab-n cab-mute">{decision.simTime}</span>
            <span className="cab-pair cab-sp">
              <b>{decision.caseTitle}</b>
              <small>{decision.taskType} • Балл {decision.score}/5</small>
              <span>{decision.optionText}</span>
            </span>
            <span className="cab-chip">Реакция: {decision.impactMagnitude}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Strengths({ results }: PartProps) {
  const { strengths } = results.report;
  const list = (items: typeof strengths, className: string) => items.length === 0 ? <p className="cab-mute">{NOTHING_FOUND_YET}</p> : items.map((item) => (
    <div key={item.id} className="cab-row cab-line">
      <span className="cab-sp">{item.name}</span>
      <b className={`cab-n ${className}`}>{one(item.avg)}</b>
    </div>
  ));
  return (
    <section className="cab-pn">
      <div className="cab-pair2">
        <div><h2>Сильные стороны</h2>{list(strengths, "cab-ok")}</div>
        <div><h2>Зоны развития</h2>{list(results.sortedWeaknesses, "cab-warn")}</div>
      </div>
    </section>
  );
}

export function Patterns({ results }: PartProps) {
  const { patterns } = results.report;
  if (patterns.length === 0) return null;
  return (
    <section className="cab-pn">
      <h2>Стиль работы</h2>
      <div className="cab-equal cab-col2">
        {patterns.map((pattern) => (
          <div key={pattern.label} className="cab-tile"><small>{pattern.label}</small><b>{pattern.value}</b></div>
        ))}
      </div>
    </section>
  );
}

export function Competencies({ results, staff }: PartProps) {
  const { total, measured, cases } = splitMeasured(results);
  return (
    <section className="cab-pn">
      <div className="cab-row cab-wrap">
        <h2 className="cab-sp">Измерено {measured.length} из {total}</h2>
        <small>Черта показывает ожидаемый уровень 4.0</small>
      </div>
      <div>
        {measured.map((item) => (
          <div key={item.id} className="cab-comp" data-testid={`comp-${item.id}`}>
            <span className="cab-pair">
              <span>{item.name}</span>
              {staff && cases(item.id) > 0 && <small>в кейсах: {cases(item.id)}</small>}
            </span>
            <span className="cab-ln"><i className={tone(item.avg)} style={{ width: `${Math.min(100, item.avg * 20)}%` }} /><u style={{ left: `${EXPECTED * 20}%` }} /></span>
            <b className="cab-n">{one(item.avg)}</b>
            <span className={tone(item.avg)}><b>{status(item.avg)}</b></span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Unmeasured({ results }: PartProps) {
  const { unmeasured } = splitMeasured(results);
  if (unmeasured.length === 0) return null;
  return (
    <section className="cab-pn" data-testid="results-unmeasured">
      <h2>Не измерялось</h2>
      <p>{unmeasured.map((item) => item.name).join(", ")}.</p>
      <small>В этой смене не было ситуаций, где это измеряется.</small>
    </section>
  );
}

export function Recommendations({ results, onPick }: PartProps & { onPick?: (id: string) => void }) {
  if (results.sortedWeaknesses.length === 0) return null;
  return (
    <section className="cab-pn">
      <h2>Рекомендации по развитию</h2>
      <div>
        {results.sortedWeaknesses.slice(0, 5).map((item) => {
          const body = (
            <span className="cab-pair cab-sp">
              <b>{item.name}</b>
              <span>Текущий балл: {one(item.avg)}/5 · Цель: 4.0/5 · Разрыв: {one(EXPECTED - item.avg)}</span>
              <small>{getLearningRecommendation(item.id, item.avg)}</small>
            </span>
          );
          return onPick && results.report.weakForPlan.some((weak) => weak.id === item.id)
            ? <button key={item.id} type="button" className="cab-line cab-row cab-full" onClick={() => onPick(item.id)}>{body}<span aria-hidden="true">›</span></button>
            : <div key={item.id} className="cab-line cab-row">{body}</div>;
        })}
      </div>
    </section>
  );
}

export function Radar({ results }: PartProps) {
  return (
    <section className="cab-pn cab-radar">
      <h2>Профиль компетенций</h2>
      <CompetencyRadar getAverage={results.getReportCompetencyAverage} size={320} showExpectedLine />
      <small>Сплошной контур — фактический результат, пунктирный — ожидаемый уровень 4.0.</small>
    </section>
  );
}

export function Registry({ results, staff }: PartProps) {
  // Канал, штраф и сила реакции — служебные столбцы: участник видит те же пять, что и раньше.
  return (
    <section className="cab-pn">
      <h2>Реестр решений</h2>
      <div className="cab-tbl-wrap">
        <table data-testid="results-registry">
          <thead>
            <tr>
              <th>Время</th><th>Кейс</th><th>Этап</th>{staff && <th>Канал</th>}<th>Решение</th><th>Балл</th>
              {staff && <><th>Штраф за срок</th><th>Сила реакции магазина</th></>}
            </tr>
          </thead>
          <tbody>
            {results.reportDecisions.map((decision, index) => (
              <tr key={index}>
                <td className="cab-n cab-mute">{decision.simTime}</td>
                <td><b>{decision.caseTitle}</b></td>
                <td>{decision.cycle}</td>
                {staff && <td>{decision.taskType || decision.sourceType}</td>}
                <td>{decision.optionText}</td>
                <td><span className={`cab-chip ${scoreTone(decision.score)}`}>{decision.score}/5</span></td>
                {staff && <><td className="cab-n">{decision.timerPenalty ? `−${Math.abs(decision.timerPenalty)}` : "нет"}</td><td className="cab-n">{getImpactfulDecisions([decision])[0].impactMagnitude}</td></>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Pauses({ results }: PartProps) {
  const { pauseEntries, totalPauseSeconds } = results.report;
  if (pauseEntries.length === 0) return null;
  return (
    <section className="cab-pn">
      <h2>Паузы в симуляции</h2>
      <p>Всего пауз: {pauseEntries.length} • суммарно {Math.floor(totalPauseSeconds / 60)} мин {totalPauseSeconds % 60} сек</p>
      <div>
        {results.reportPauses.map((pause) => (
          <div key={pause.id} className="cab-line cab-row">
            <span className="cab-sp">Пауза на отметке <b className="cab-n">{pause.startedSimTime}</b></span>
            <span className="cab-n cab-mute">{duration(pause.durationSeconds)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Подписи и формат — как в старом предпросмотре. */
function metricRows(metrics: any): Array<[string, unknown]> {
  if (!metrics) return [];
  const has = (key: string) => metrics[key] !== undefined && metrics[key] !== null && metrics[key] !== "";
  const rows: Array<[string, string, (value: any) => unknown]> = [
    ["customersInStore", "Покупатели в зале", (v) => v],
    ["avgCheck", "Средний чек", (v) => `${v}₽`],
    ["conversion", "Конверсия", (v) => `${v}%`],
    ["nps", "Клиентская оценка", (v) => Number(v || 3.3).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })],
    ["pickupSpeed", "Скорость выдачи", (v) => `${v} мин`],
    ["warehouseLoad", "Загрузка склада", (v) => `${v}%`],
    ["teamMorale", "Настроение команды", (v) => v],
    ["dailyRevenue", "Выручка за день", (v) => `${(Number(v || 0) * 1000).toLocaleString("ru-RU")}₽`],
  ];
  return rows.map(([key, label, format]) => [label, has(key) ? format(metrics[key]) : "нет данных"]);
}

export function StoreMetrics({ results, initial }: PartProps & { initial?: object }) {
  // Пустой набор на старте (смену запустили без своих значений) колонку не открывает.
  const known = metricRows(initial).filter(([, value]) => value !== "нет данных");
  const start = known.length > 0 ? new Map(metricRows(initial)) : null;
  return (
    <section className="cab-pn">
      <h2>Финальные показатели магазина</h2>
      <div className="cab-tbl-wrap">
        <table data-testid="results-metrics">
          <thead><tr><th>Показатель</th>{start && <th>В начале</th>}<th>{start ? "В конце" : "Значение"}</th></tr></thead>
          <tbody>
            {metricRows(results.report.finalMetrics).map(([label, value]) => (
              <tr key={label}>
                <td>{label}</td>
                {start && <td className="cab-n cab-mute">{String(start.get(label))}</td>}
                <td className="cab-n"><b>{String(value)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Timers({ results }: PartProps) {
  const timers = results.reportDecisions.filter((item) => item.timer).map((item) => item.timer);
  if (timers.length === 0) return null;
  return (
    <section className="cab-pn">
      <h2>Сработавшие сроки</h2>
      <div className="cab-tbl-wrap">
        <table data-testid="results-timers">
          <thead><tr><th>Задача</th><th>Ответственный</th><th>Зона</th><th>Лимит</th><th>Закрыто</th><th>Просрочка</th></tr></thead>
          <tbody>
            {timers.map((timer: any, index: number) => (
              <tr key={index}>
                <td><b>{timer.title}</b></td>
                <td>{timer.responsibility}</td>
                <td>{timer.zoneLabel}</td>
                <td className="cab-n">{timer.totalSeconds} с</td>
                <td className="cab-n">{timer.resolvedSimTime || "—"}</td>
                <td className={`cab-n ${timer.wasOverdue ? "cab-bad" : "cab-mute"}`}>{timer.wasOverdue ? `+${timer.overdueSeconds} с` : "нет"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const OUTCOME = { answered: "Ответил", message: "Ответил сообщением", missed: "Пропущен" };

export function CallLog({ calls }: { calls?: CallRecord[] }) {
  if (!calls?.length) return null;
  const content = getSimulationContentSnapshot();
  const title = (call: CallRecord) =>
    (content.cases as any[]).find((item) => item.id === call.caseId)?.title
    || (content.videoCases as any[]).find((item) => item.id === call.contentId)?.title
    || call.caseId || call.contentId || "";
  return (
    <section className="cab-pn" data-testid="results-call-log">
      <div className="cab-row cab-wrap"><h2 className="cab-sp">Журнал звонков</h2><span className="cab-chip">На балл не влияет</span></div>
      <div className="cab-tbl-wrap">
        <table>
          <thead><tr><th>Время</th><th>Вызов</th><th>Ситуация</th><th>Чем закончился</th><th>Через</th></tr></thead>
          <tbody>
            {calls.map((call) => (
              <tr key={call.key}>
                <td className="cab-n cab-mute">{call.simTime}</td>
                <td>{call.kind === "video" ? "Видеозвонок" : "Звонок"}</td>
                <td>{title(call)}</td>
                <td>{OUTCOME[call.outcome]}{call.message ? `: «${call.message}»` : ""}</td>
                <td className="cab-n">{Math.round(call.afterSeconds)} с</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PlanCard({ id, name, score }: { id: string; name: string; score: number }) {
  const plan = EXTENDED_IPR[id];
  if (!plan) return null;
  const benefit = (item: string) => getLearningBenefit(id, item, plan.description);
  return (
    <section className="cab-pn" data-testid={`dev-plan-${id}`}>
      <div className="cab-row">
        <h2 className="cab-sp">{name}: план на 3 месяца</h2>
        <b className="cab-n cab-warn">{one(score)}/5</b>
      </div>
      <p className="cab-mute">{plan.description}</p>
      <div className="cab-row cab-wrap">{plan.tools.map((tool) => <span key={tool} className="cab-chip">{tool}</span>)}</div>
      <div className="cab-equal cab-col3">
        {plan.weeks.map((week) => (
          <div key={week.period} className="cab-tile">
            <b>{week.period}</b>
            <small>Изучить</small>
            {week.theory.map((item) => <span key={item} className="cab-pair"><span>{item}</span><small>Что даст: {benefit(item)}</small></span>)}
            <small>Сделать</small>
            {week.practice.map((item) => <span key={item}>{item}</span>)}
            <b className="cab-ok">{week.result}</b>
          </div>
        ))}
      </div>
      <h3>Как увидим результат</h3>
      <ul className="cab-list">{plan.metrics.map((item) => <li key={item}>{item}</li>)}</ul>
      <h3>Рекомендуемые материалы</h3>
      <div className="cab-equal cab-col2">
        {plan.resources.map((resource) => {
          const Icon = TYPE_ICONS[resource.type] || BookOpen;
          return (
            <div key={resource.title} className="cab-tile">
              <div className="cab-row"><Icon /><b className="cab-sp">{resource.title}</b></div>
              <small>{resource.type} · Что даст: {benefit(resource.title)}</small>
            </div>
          );
        })}
      </div>
      <h3>Целевое состояние через 3 месяца</h3>
      <p>{plan.targetState}</p>
    </section>
  );
}

function NoPlan() {
  return (
    <section className="cab-pn">
      <h2 className="cab-ok">Все компетенции на хорошем уровне!</h2>
      <p>Рекомендуется повторное тестирование через 3 месяца</p>
    </section>
  );
}

/** Вкладка «План развития»: слева список, справа выбранный план. */
export function PlanPicker({ results, picked, onPick }: PartProps & { picked: string; onPick: (id: string) => void }) {
  const weak = results.report.weakForPlan;
  if (weak.length === 0) return <NoPlan />;
  const current = weak.find((item) => item.id === picked) ?? weak[0];
  return (
    <div className="cab-split cab-narrow-left">
      <section className="cab-pn">
        <h2>Над чем работать</h2>
        {weak.map((item) => (
          <button key={item.id} type="button" className={`cab-tile${item.id === current.id ? " cab-on" : ""}`} aria-pressed={item.id === current.id} onClick={() => onPick(item.id)}>
            <b>{item.name}</b><small>{one(item.avg)} из 5</small>
          </button>
        ))}
      </section>
      <PlanCard id={current.id} name={current.name} score={current.avg} />
    </div>
  );
}

/** В предпросмотре планы идут подряд, как в старом отчёте. */
export function AllPlans({ results }: PartProps) {
  const weak = results.report.weakForPlan;
  if (weak.length === 0) return <NoPlan />;
  return <>{weak.map((item) => <PlanCard key={item.id} id={item.id} name={item.name} score={item.avg} />)}</>;
}
