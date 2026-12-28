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
}

export function useStaffShiftCounts(enabled: boolean) {
  const sessions = useQuery({ queryKey: ["/api/staff/live-sessions"], queryFn: getQueryFn<LiveSimulationMonitorSummary[]>({ on401: "throw" }), refetchInterval: 2500, enabled });
  const matches = useQuery({ queryKey: ["/api/staff/zrd-matches"], queryFn: () => fetchZrdMatchList(), refetchInterval: 2500, enabled });
  const all = [...(sessions.data ?? []), ...(matches.data ?? [])];
  const results = all.filter((item) => item.status === "completed").length;
  return { shifts: all.length - results, results };
}

/** Сохранённые отчёты из базы: они переживают перезапуск сервера, в отличие от смен в памяти. */
export function useStaffResults(enabled: boolean) {
  return useQuery({ queryKey: ["/api/staff/results"], queryFn: getQueryFn<StaffResultRow[]>({ on401: "throw" }), refetchInterval: 5000, enabled });
}
