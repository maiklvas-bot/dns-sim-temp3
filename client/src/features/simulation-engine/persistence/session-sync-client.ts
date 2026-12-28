import { apiRequest } from "@/lib/queryClient";
import type { DecideRequest, DecideResponse, ServerResultSummary, TaskEventsPayload } from "@shared/simulation-content";
import {
  buildSimulationAccessHeaders,
  setSimulationSessionCredential,
} from "@/lib/simulation-session-access";

interface CreatedSimulationSession {
  id: number;
  sessionToken: string;
  [key: string]: unknown;
}

function sessionRequest(
  method: string,
  sessionId: number,
  suffix = "",
  data?: unknown,
  options?: { keepalive?: boolean; timeoutMs?: number },
) {
  return apiRequest(method, `/api/sessions/${sessionId}${suffix}`, data, {
    headers: buildSimulationAccessHeaders(sessionId),
    keepalive: options?.keepalive,
    timeoutMs: options?.timeoutMs,
  });
}

const REQUEST_TIMEOUT_MS = 15_000;

export async function createPersistedSession(payload: unknown): Promise<CreatedSimulationSession> {
  const response = await apiRequest("POST", "/api/sessions", payload, { timeoutMs: REQUEST_TIMEOUT_MS });
  const session = await response.json() as CreatedSimulationSession;
  const sessionId = Number(session.id);

  if (!Number.isSafeInteger(sessionId) || typeof session.sessionToken !== "string" || !session.sessionToken) {
    throw new Error("Server returned an invalid simulation session credential");
  }

  setSimulationSessionCredential(sessionId, session.sessionToken);
  return { ...session, id: sessionId };
}

export async function getPersistedSession(sessionId: number) {
  const response = await sessionRequest("GET", sessionId);
  return response.json();
}

export function updatePersistedSession(
  sessionId: number,
  payload: unknown,
  options?: { keepalive?: boolean },
) {
  return sessionRequest("PATCH", sessionId, "", payload, { timeoutMs: REQUEST_TIMEOUT_MS, ...options });
}

export async function sendDecision(sessionId: number, payload: DecideRequest): Promise<DecideResponse> {
  const response = await sessionRequest("POST", sessionId, "/decide", payload, { timeoutMs: REQUEST_TIMEOUT_MS });
  return response.json();
}

export function appendPersistedMetrics(sessionId: number, payload: unknown) {
  return sessionRequest("POST", sessionId, "/metrics", payload);
}

export function sendTaskEvents(sessionId: number, payload: TaskEventsPayload) {
  return sessionRequest("POST", sessionId, "/tasks", payload, { timeoutMs: REQUEST_TIMEOUT_MS });
}

async function toResultSummary(response: Response): Promise<ServerResultSummary> {
  const body = await response.json();
  return {
    scoringRule: body.scoringRule ?? null,
    totalScore: body.totalScore,
    averageScore: body.averageScore,
    competencyAverages: JSON.parse(body.competencyAveragesJson || "{}"),
    skipped: body.skipped ?? null,
  };
}

export async function savePersistedResult(sessionId: number, payload: unknown): Promise<ServerResultSummary> {
  return toResultSummary(await sessionRequest("PUT", sessionId, "/result", payload, { timeoutMs: REQUEST_TIMEOUT_MS }));
}

/** Уже сохранённый итог: только чтение. */
export async function getPersistedResult(sessionId: number): Promise<ServerResultSummary> {
  return toResultSummary(await sessionRequest("GET", sessionId, "/result", undefined, { timeoutMs: REQUEST_TIMEOUT_MS }));
}
