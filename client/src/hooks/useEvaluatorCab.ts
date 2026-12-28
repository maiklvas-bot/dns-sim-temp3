/**
 * Что открыто в новом кабинете оценщика. Живёт в странице: смена ширины подменяет вид,
 * а экран, фильтры, открытые окна и набранное остаются.
 */
import { useEffect, useState } from "react";
import type { AssessorWorkspaceState } from "@/features/assessor/hooks/useAssessorWorkspace";
import { useZrdLaunch } from "@/features/assessor/hooks/useZrdLaunch";
import { takeRequestedScreen, type CabScreen } from "@/features/cabinet/staff-menu";
import { useStaffService } from "@/hooks/useStaffService";
import { useStaffResults } from "@/hooks/useStaffShifts";

export type ShiftFilter = "all" | "running" | "waiting" | "zrd" | "completed";

export function useEvaluatorCab(workspace: AssessorWorkspaceState, enabled: boolean) {
  const [setupScreen, setSetupScreen] = useState<"new" | "manual" | "zrd">("new");
  const [filter, setFilter] = useState<ShiftFilter>("all");
  const [search, setSearch] = useState("");
  const [resultsKind, setResultsKind] = useState<"solo" | "zrd">("solo");
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string; completed: boolean } | null>(null);
  const [matchId, setMatchId] = useState<number | null>(null);
  const zrd = useZrdLaunch();
  const service = useStaffService();
  const staffResults = useStaffResults(enabled);

  const { activePanel, setActivePanel } = workspace;
  // Списки — те же панели, что у старого вида: после запуска смены открываются сами.
  const screen: CabScreen = activePanel === "sessions" ? "shifts" : activePanel === "results" ? "results" : setupScreen;
  const go = (next: CabScreen) => {
    setSearch("");
    if (next === "shifts") setActivePanel("sessions");
    else if (next === "results") setActivePanel("results");
    else {
      setSetupScreen(next);
      setActivePanel("participant");
    }
  };

  useEffect(() => {
    const requested = takeRequestedScreen();
    if (requested) go(requested);
    // Только при открытии кабинета: переход из меню на итогах.
  }, []);

  return { screen, go, filter, setFilter, search, setSearch, resultsKind, setResultsKind, pendingDelete, setPendingDelete, matchId, setMatchId, zrd, service, staffResults };
}

export type EvaluatorCabState = ReturnType<typeof useEvaluatorCab>;
