import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import type { CallRecord } from "@/features/simulation-engine/simulation-types";
import type { LiveSimulationMonitorSummary, LiveSimulationSessionState } from "@shared/live-session";

/**
 * Чего нет в сохранённом итоге, но есть в живой смене, пока она не закрыта:
 * журнал звонков и показатели на начало. Только для служебного просмотра.
 */
export function useShiftExtras(sessionId: number | null, enabled: boolean) {
  const list = useQuery({
    queryKey: ["/api/staff/live-sessions"],
    queryFn: getQueryFn<LiveSimulationMonitorSummary[]>({ on401: "returnNull" }),
    enabled: enabled && sessionId != null,
  });
  const liveSessionId = list.data?.find((item) => item.runtimeSessionId === sessionId)?.liveSessionId;
  const detail = useQuery({
    // Прежний GET /api/live-sessions/:id отмечает оценщика на связи, этот — нет.
    queryKey: [`/api/staff/live-sessions/${liveSessionId}`],
    queryFn: getQueryFn<LiveSimulationSessionState>({ on401: "returnNull" }),
    enabled: enabled && Boolean(liveSessionId),
  });
  return {
    callLog: (detail.data?.snapshot?.state as { callLog?: CallRecord[] } | undefined)?.callLog,
    initialMetrics: detail.data?.config.initialMetrics,
  };
}
