/** Списки смен и матчей: те же запросы и ключи, что у кабинета оценщика. */
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { fetchZrdMatchList } from "@/features/zrd/zrd-match-api";
import type { LiveSimulationMonitorSummary } from "@shared/live-session";

export interface StaffResultRow {
  id: number;
  participantName: string;
  evaluatorName: string | null;
  difficulty: string | null;
  technicalStatus: string;
  startedAt: string | number | null;
  completedAt: string | number | null;
  averageScore: number;
  scoringRule?: number;
  ignoredCount?: number;
  competencyAverages?: Record<string, number>;
}

/** Одна выборка для таблицы «Результаты» и счётчика в меню: смены из памяти сервера и отчёты из базы, без повторов. */
export function completedSolo(live: LiveSimulationMonitorSummary[], stored: StaffResultRow[]) {
  const done = live.filter((item) => item.status === "completed");
  const liveIds = new Set(done.map((item) => item.runtimeSessionId).filter((id) => id != null));
  return { live: done, stored: stored.filter((item) => item.technicalStatus === "completed" && !liveIds.has(item.id)) };
}

export function useStaffShiftCounts(enabled: boolean) {
  const sessions = useQuery({ queryKey: ["/api/staff/live-sessions"], queryFn: getQueryFn<LiveSimulationMonitorSummary[]>({ on401: "throw" }), refetchInterval: 2500, enabled });
  const matches = useQuery({ queryKey: ["/api/staff/zrd-matches"], queryFn: () => fetchZrdMatchList(), refetchInterval: 2500, enabled });
  const stored = useStaffResults(enabled);
  const all = [...(sessions.data ?? []), ...(matches.data ?? [])];
  const solo = completedSolo(sessions.data ?? [], stored.data ?? []);
  const zrdDone = (matches.data ?? []).filter((item) => item.status === "completed").length;
  return { shifts: all.filter((item) => item.status !== "completed").length, results: solo.live.length + solo.stored.length + zrdDone };
}

/** Сохранённые отчёты из базы: они переживают перезапуск сервера, в отличие от смен в памяти. */
export function useStaffResults(enabled: boolean) {
  return useQuery({ queryKey: ["/api/staff/results"], queryFn: getQueryFn<StaffResultRow[]>({ on401: "throw" }), refetchInterval: 5000, enabled });
}
