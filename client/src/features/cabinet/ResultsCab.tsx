/** Итоги в новом виде: пять вкладок, предпросмотр, PDF и Excel. Данные и действия — из useResultsReport. */
import { AlertTriangle, ArrowLeft, Download, FileText, Loader2, Mail, RotateCcw } from "lucide-react";
import LinkBanner from "@/components/link-banner";
import AwaitingResult from "@/components/awaiting-result";
import { SkippedList, SkippedNotice } from "@/components/skipped-tasks";
import { ruleLabel } from "@shared/skipped-tasks";
import type { ResultsReport } from "@/hooks/useResultsReport";
import type { useShiftExtras } from "@/hooks/useShiftExtras";
import type { useResultsViewState } from "@/hooks/useResultsViewState";
import { CabShell, onTabKeys, TipButton, type CabMenu } from "./CabShell";
import * as P from "./results-parts";

const TABS = ["Вывод", "Компетенции", "Решения", "Магазин и сроки", "План развития"];
const DIFFICULTY: Record<string, string> = { easy: "Лёгкий", hard: "Сложный" };

export interface ResultsCabProps {
  results: ResultsReport;
  extras: ReturnType<typeof useShiftExtras>;
  view: ReturnType<typeof useResultsViewState>;
  onCabinet: () => void;
  /** Меню сотрудника; участнику его не показывают. */
  menu?: CabMenu;
}

export default function ResultsCab({ results, extras, view, onCabinet, menu }: ResultsCabProps) {
  const {
    persistedSessionId, persistedResultQuery, state, isReadOnly, report, activeTab, setActiveTab,
    pdfLoading, pdfError, excelLoading, excelError, handleRestart, handleExportPdf, handleExportExcel,
  } = results;
  const { tab, setTab, plan, setPlan, setMail } = view;
  const staff = persistedSessionId != null || isReadOnly;
  if (persistedSessionId != null && persistedResultQuery.isLoading) {
    return (
      <CabShell menu={menu}>
        <main className="cab-main"><div className="cab-center" role="status"><Loader2 className="cab-spin" /><span>Загрузка результата...</span></div></main>
      </CabShell>
    );
  }
  if (persistedSessionId != null && persistedResultQuery.isError) {
    return (
      <CabShell menu={menu}>
        <main className="cab-main">
          <div className="cab-center">
            <section className="cab-pn">
              <AlertTriangle className="cab-warn" />
              <h2>Не удалось загрузить результат</h2>
              <p className="cab-mute">Проверьте соединение и попробуйте снова. Если ошибка повторяется, обратитесь к администратору.</p>
              <div className="cab-row cab-wrap">
                <button type="button" className="cab-btn" onClick={onCabinet}>Вернуться к оценщику</button>
                <button type="button" className="cab-btn cab-primary" onClick={() => persistedResultQuery.refetch()}>Повторить</button>
              </div>
            </section>
          </div>
        </main>
      </CabShell>
    );
  }
  // Итог не показывается, пока сервер не принял последний выбор.
  if (persistedSessionId == null && state.pendingDecision) {
    return (
      <CabShell>
        <main className="cab-main">
          <div className="cab-center">
            <div className="cab-row" role="status"><Loader2 className="cab-spin" /><span>Отправляем…</span></div>
            <LinkBanner cabinet />
          </div>
        </main>
      </CabShell>
    );
  }

  if (persistedSessionId == null && !results.isReadOnly && report.awaitingServer) {
    return (
      <CabShell>
        <main className="cab-main">
          <div className="cab-center"><AwaitingResult cabinet /></div>
        </main>
      </CabShell>
    );
  }

  const { participantName, assessorName, difficulty, isTestMode, totalMinutes } = report;
  const completedAt = "completedAt" in report && report.completedAt ? new Date(report.completedAt).toLocaleDateString("ru-RU") : "";
  const preview = activeTab === "preview";
  const part = { results, staff };
  const openTab = (index: number) => {
    setTab(index);
    setActiveTab("results");
  };
  const initials = (participantName || "").split(/\s+/).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase();
  const suffix = preview ? "-preview" : "";

  return (
    <CabShell menu={menu}>
      <main className="cab-main">
        <header className="cab-hd">
          {persistedSessionId != null && (
            <TipButton tip="Назад к оценщику" className="cab-btn cab-square" onClick={handleRestart} data-testid="button-restart"><ArrowLeft /></TipButton>
          )}
          <span className="cab-av" aria-hidden="true">{initials}</span>
          <div className="cab-hd-title">
            <h1>{participantName || "Результаты симуляции"}</h1>
            <small>Оценщик: {assessorName || "—"} • Сложность: {DIFFICULTY[difficulty] ?? "Средний"} • {totalMinutes} мин{completedAt && ` • ${completedAt}`}{staff && ` • ${ruleLabel(report.scoringRule)}`}</small>
          </div>
          {persistedSessionId == null && (
            <button type="button" className="cab-btn" onClick={handleRestart} data-testid="button-restart"><RotateCcw />Новая симуляция</button>
          )}
          {staff && <button type="button" className="cab-btn" onClick={() => setMail(true)}><Mail />Написать участнику</button>}
          <button type="button" className={`cab-btn${preview ? " cab-pressed" : ""}`} aria-pressed={preview} onClick={() => setActiveTab("preview")} data-testid="tab-preview"><FileText />Предпросмотр</button>
          <button type="button" className="cab-btn" onClick={handleExportExcel} disabled={excelLoading} data-testid={`button-export-excel${suffix}`}>
            {excelLoading ? <><Loader2 className="cab-spin" />Excel...</> : <><Download />Excel</>}
          </button>
          <button type="button" className="cab-btn cab-primary" onClick={handleExportPdf} disabled={pdfLoading} data-testid={`button-export-pdf${suffix}`}>
            {pdfLoading ? <><Loader2 className="cab-spin" />Генерация PDF...</> : <><Download />Отчёт PDF</>}
          </button>
        </header>

        {(pdfError || excelError) && <div className="cab-note cab-note-bad" role="alert">{[pdfError, excelError].filter(Boolean).join(" ")}</div>}
        {isTestMode && (
          <div className="cab-note">
            <AlertTriangle className="cab-warn" />
            <span><b>Тестовый режим.</b> Результаты не засчитываются в официальный профиль — это было пробное прохождение.</span>
          </div>
        )}

        <div className="cab-sg" role="tablist" aria-label="Разделы итогов">
          {TABS.map((label, index) => (
            <button key={label} type="button" role="tab" id={`res-tab-${index}`} aria-controls="res-panel" aria-selected={!preview && tab === index}
              tabIndex={tab === index ? 0 : -1} className={!preview && tab === index ? "cab-on" : undefined}
              onClick={() => openTab(index)} onKeyDown={(event) => onTabKeys(event, index, TABS.length, openTab)}
              data-testid={index === 0 ? "tab-results" : `tab-results-${index}`}>
              {label}
            </button>
          ))}
        </div>

        {preview ? (
          <div className="cab-stack cab-gap" data-testid="results-preview">
            <P.Verdict {...part} />
            <SkippedNotice skipped={report.skipped} className="cab-pn" />
            {staff && <SkippedList report={report.taskReport} className="cab-pn" />}
            <P.Numbers {...part} preview />
            <P.Pauses {...part} />
            <P.Competencies {...part} />
            <P.Unmeasured {...part} />
            <P.Radar {...part} />
            <P.Strengths {...part} />
            <P.Recommendations {...part} />
            <P.Patterns {...part} />
            <P.StoreMetrics {...part} />
            <P.Registry {...part} />
            <P.AllPlans {...part} />
          </div>
        ) : (
          <div role="tabpanel" id="res-panel" aria-labelledby={`res-tab-${tab}`}>
            {tab === 0 ? (
              <div className="cab-stack cab-gap">
                <P.RedFlags {...part} />
                <div className="cab-split">
                  <div className="cab-stack cab-gap"><P.Verdict {...part} /><SkippedNotice skipped={report.skipped} className="cab-pn" /><P.Impactful {...part} /></div>
                  <div className="cab-stack cab-gap"><P.Numbers {...part} /><P.Strengths {...part} /><P.Patterns {...part} /></div>
                </div>
                {staff && <SkippedList report={report.taskReport} className="cab-pn" />}
              </div>
            ) : tab === 1 ? (
              <div className="cab-stack cab-gap">
                <P.RedFlags {...part} />
                <div className="cab-split">
                  <P.Competencies {...part} />
                  <div className="cab-stack cab-gap">
                    <P.Unmeasured {...part} />
                    <P.Recommendations {...part} onPick={(id) => { setPlan(id); setTab(4); }} />
                  </div>
                </div>
                <P.Radar {...part} />
              </div>
            ) : tab === 2 ? (
              <P.Registry {...part} />
            ) : tab === 3 ? (
              <div className="cab-split cab-stack-narrow">
                <P.StoreMetrics {...part} initial={extras.initialMetrics} />
                <div className="cab-stack cab-gap">
                  {staff && <P.Timers {...part} />}
                  <P.Pauses {...part} />
                  {staff && <P.CallLog calls={persistedSessionId == null ? state.callLog : report.calls.length ? report.calls : extras.callLog} />}
                </div>
              </div>
            ) : (
              <P.PlanPicker {...part} picked={plan} onPick={setPlan} />
            )}
          </div>
        )}
      </main>
    </CabShell>
  );
}
