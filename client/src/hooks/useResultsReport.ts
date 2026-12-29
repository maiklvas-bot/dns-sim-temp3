import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useSimulation } from "@/context/SimulationContext";
import { apiRequest, getQueryFn } from "@/lib/queryClient";
import { getPersistedSession } from "@/features/simulation-engine/persistence/session-sync-client";
import { buildSimulationAccessHeaders } from "@/lib/simulation-session-access";
import { getSimulationSettingsSnapshot } from "@/lib/runtime-content";
import { clearLiveSimulationRole, closeRemoteLiveSimulation, getLiveSimulationConfig, resetLiveSimulation } from "@/lib/live-session";
import type { SimulationRuntimeSettings } from "@shared/simulation-content";
import { ruleLabel, skippedNotice } from "@shared/skipped-tasks";
import { skippedSheets } from "@/lib/skipped-export";
import { buildPdfPayloadFromReport, buildReportFromSessionDetails, buildReportFromState } from "@/lib/report-data";

/** Данные и действия итогов: один вызов на страницу, оба вида получают его результат. */
export function useResultsReport(persistedSessionId: number | null) {
  const [, navigate] = useLocation();
  const { state, getCompetencyAverage, dispatch, isReadOnly } = useSimulation();
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [excelLoading, setExcelLoading] = useState(false);
  const [excelError, setExcelError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"results" | "preview">(persistedSessionId != null ? "preview" : "results");
  const runtimeSettings = getSimulationSettingsSnapshot<SimulationRuntimeSettings>();
  const persistedResultQuery = useQuery({
    queryKey: ["/api/staff/results", persistedSessionId],
    queryFn: getQueryFn<any>({ on401: "throw" }),
    enabled: persistedSessionId != null,
  });

  const report = useMemo(() => {
    if (persistedSessionId != null && persistedResultQuery.data) {
      return buildReportFromSessionDetails(persistedResultQuery.data, runtimeSettings);
    }
    return buildReportFromState(state, getCompetencyAverage, runtimeSettings);
  }, [getCompetencyAverage, persistedResultQuery.data, persistedSessionId, runtimeSettings, state]);

  const {
    participantName,
    assessorName,
    difficulty,
    isTestMode,
    decisions,
    totalDecisions,
    totalScore,
    avgScore,
    totalMinutes,
    pauseEntries,
    totalPauseSeconds,
    impactfulDecisions,
    compScores,
    compScoresMap,
    overallAvg,
    verdict,
    strengths,
    weaknesses,
    weakForPlan,
    redFlags,
    patterns,
    finalMetrics,
  } = report;
  const reportDecisions = decisions as any[];
  const reportPauses = pauseEntries as any[];

  const getReportCompetencyAverage = (compId: string) => compScoresMap[compId] || 0;

  // Сортируем компетенции по баллу (по возрастанию) для секции слабых сторон
  const sortedWeaknesses = useMemo(() => {
    return [...weaknesses].sort((a, b) => a.avg - b.avg);
  }, [weaknesses]);

  // Считаем количество решений по категориям
  const excellentDecisions = reportDecisions.filter((d: any) => d.score >= 4).length;
  const weakDecisions = reportDecisions.filter((d: any) => d.score <= 2).length;

  const handleRestart = async () => {
    if (persistedSessionId != null) {
      navigate("/evaluator");
      return;
    }
    const liveConfig = getLiveSimulationConfig();
    if (liveConfig) {
      try {
        await closeRemoteLiveSimulation(liveConfig.liveSessionId);
      } catch (error) {
        console.error("Failed to close live session", error);
      }
    }
    resetLiveSimulation();
    clearLiveSimulationRole();
    dispatch({ type: "RESET" });
    navigate("/");
  };

  const handleExportPdf = async () => {
    setPdfLoading(true);
    setPdfError(null);
    try {
      const payload = buildPdfPayloadFromReport(report, { staff: persistedSessionId != null });
      const response = await apiRequest("POST", "/api/export-pdf", payload, {
        headers: payload.sessionId ? buildSimulationAccessHeaders(payload.sessionId) : {},
      });
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const name = (participantName || "participant").replace(/\s+/g, "_");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `report_${name}_${dateStr}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error("PDF export failed:", err);
      setPdfError(err.message || "Не удалось сгенерировать PDF");
    } finally {
      setPdfLoading(false);
    }
  };

  const handleExportExcel = async () => {
    setExcelLoading(true);
    setExcelError(null);
    try {
      const session =
        persistedSessionId != null
          ? (persistedResultQuery.data?.session || null)
          : state.sessionId != null
            ? await getPersistedSession(state.sessionId)
          : null;

      const timerRows = reportDecisions
        .filter((item: any) => item.timer)
        .map((item: any) => item.timer!)
        .map((timer: any) => ([
          timer.title,
          timer.taskType,
          timer.responsibility,
          timer.zoneLabel,
          timer.label,
          timer.totalSeconds,
          timer.resolvedSimTime || "",
          timer.wasOverdue ? "Да" : "Нет",
          timer.overdueSeconds,
          timer.status,
        ]));

      const summaryRows = [
        ["Участник", participantName || "Участник"],
        ["Оценщик", assessorName || ""],
        ["Сложность", difficulty === "easy" ? "Лёгкий" : difficulty === "hard" ? "Сложный" : "Средний"],
        ["Режим", isTestMode ? "Тестирование" : "В зачёт"],
        ["Дата и время старта", session?.startedAt || ""],
        ["Дата и время завершения", session?.completedAt || new Date().toISOString()],
        ["Статус прохождения", session?.technicalStatus || "completed"],
        ["Итоговый балл", totalScore],
        ["Средний балл", avgScore],
        ["Правило оценки", ruleLabel(report.scoringRule)],
        ...(report.skipped?.count ? [["Пропуски", skippedNotice(report.skipped)!]] : []),
        ["Кейсы", reportDecisions.map((item: any) => item.caseTitle).join(" | ")],
        ["Просрочки", reportDecisions.filter((item: any) => item.timer?.wasOverdue).length],
        ["Сработавшие таймеры", timerRows.length],
      ];

      const detailRows = [
        [
          "Кейс", "Тип задачи", "Время в симуляции", "Вариант ответа",
          "Оценка", "Базовый балл", "Штраф за просрочку", "Просрочено",
          "Таймер", "Зона", "Ответственный", "Комментарий оценщика",
        ],
        ...reportDecisions.map((item: any) => ([
          item.caseTitle,
          item.taskType,
          item.simTime,
          item.optionText,
          item.score,
          item.baseScore,
          item.timerPenalty,
          item.timer?.wasOverdue ? "Да" : "Нет",
          item.timer?.label || "",
          item.zoneLabel,
          item.responsibility,
          "",
        ])),
      ];

      const response = await apiRequest("POST", "/api/export-xlsx", {
        sessionId: report.sessionId || undefined,
        sheets: [
          { name: "Результат", rows: summaryRows },
          { name: "Кейсы", rows: detailRows },
          // Список пропущенных есть только в служебном просмотре: участнику сервер его не отдаёт.
          ...(persistedSessionId != null ? skippedSheets(report.taskReport, report.calls) : []),
          ...(timerRows.length > 0
            ? [{
              name: "Таймеры",
              rows: [[
                "Задача", "Тип", "Ответственный", "Зона", "Таймер",
                "Лимит, сек", "Время закрытия", "Просрочено", "Просрочка, сек", "Статус",
              ], ...timerRows],
            }]
            : []),
        ],
      }, {
        headers: report.sessionId ? buildSimulationAccessHeaders(report.sessionId) : {},
      });

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const participantSlug = (participantName || "participant").replace(/\s+/g, "_");
      const dateStr = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `results_${participantSlug}_${dateStr}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error("Excel export failed:", err);
      setExcelError(err.message || "Не удалось сформировать Excel");
    } finally {
      setExcelLoading(false);
    }
  };

  return {
    persistedSessionId, persistedResultQuery, state, isReadOnly, report, reportDecisions, reportPauses, getReportCompetencyAverage,
    sortedWeaknesses, excellentDecisions, weakDecisions, activeTab, setActiveTab,
    pdfLoading, pdfError, excelLoading, excelError, handleRestart, handleExportPdf, handleExportExcel,
  };
}

export type ResultsReport = ReturnType<typeof useResultsReport>;
