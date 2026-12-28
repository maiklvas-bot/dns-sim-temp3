/**
 * Звонки смены на двух мониторах: кто звонит, сколько осталось, чем кончилось.
 * Чистый модуль без React и звуков: 10 настоящих секунд на звонок, на паузе часы стоят,
 * звонки идут по очереди. Не меняет ничего в движке, только отдаёт записи для LOG_CALL.
 */
import type { CallKind, CallOutcome, CallRecord } from "../../simulation-engine/simulation-types";

export const RING_SECONDS = 10;
export const CALL_MESSAGES = ["Я занят", "Перезвоню позже"] as const;

export interface PendingCall {
  key: string;
  kind: CallKind;
  source: "main" | "video";
  /** id сигнала движка или id видеообращения */
  contentId: string;
  caseId?: string;
  cycle?: number;
  /** секунды смены */
  arrivedAt: number;
}

export interface CallSourceState {
  activeSignals: Array<{
    id: string; caseId: string; cycle: number; type: string;
    arrivedAt: number; isExpired: boolean; isAcknowledged: boolean;
  }>;
  arrivedVideoIds: string[];
  answeredVideoIds: string[];
  openedVideoIds: string[];
  videoSignalMeta: Record<string, { arrivedAt: number }>;
  callLog?: CallRecord[];
}

export const mainCallKey = (signal: { caseId: string; cycle: number; arrivedAt: number }) =>
  `main:${signal.caseId}:${signal.cycle}:${signal.arrivedAt}`;
export const videoCallKey = (videoId: string) => `video:${videoId}`;

/** Неоткрытые вызовы без записи, в порядке прихода. */
export function listCalls(state: CallSourceState): PendingCall[] {
  const logged = new Set((state.callLog ?? []).map((item) => item.key));
  const main: PendingCall[] = state.activeSignals
    .filter((s) => s.type === "call" && !s.isExpired && !s.isAcknowledged)
    .map((s) => ({
      key: mainCallKey(s), kind: "call" as const, source: "main" as const,
      contentId: s.id, caseId: s.caseId, cycle: s.cycle, arrivedAt: s.arrivedAt,
    }));
  const video: PendingCall[] = state.arrivedVideoIds
    .filter((id) => !state.openedVideoIds.includes(id) && !state.answeredVideoIds.includes(id))
    .map((id) => ({
      key: videoCallKey(id), kind: "video" as const, source: "video" as const,
      contentId: id, arrivedAt: state.videoSignalMeta[id]?.arrivedAt ?? 0,
    }));
  return [...main, ...video]
    .filter((call) => !logged.has(call.key))
    .sort((a, b) => a.arrivedAt - b.arrivedAt || a.key.localeCompare(b.key));
}

export interface ControllerState {
  /** кто звонит сейчас */
  ringing: string | null;
  /** остаток звонка в миллисекундах для всех увиденных вызовов */
  leftMs: Record<string, number>;
  /** уже решённые: повторно не звонят, даже пока движок не получил запись */
  done: Record<string, true>;
}

export const emptyController = (): ControllerState => ({ ringing: null, leftMs: {}, done: {} });

export interface StepInput {
  /** прошло настоящего времени */
  dtMs: number;
  /** пауза или смена не идёт */
  frozen: boolean;
  elapsedSeconds: number;
  /** сколько секунд смены проходит за настоящую секунду */
  tickSeconds: number;
  readOnly?: boolean;
}

export interface StepResult {
  state: ControllerState;
  ringing: PendingCall | null;
  missed: Array<{ call: PendingCall; leftMs: number }>;
}

export function stepCalls(prev: ControllerState, calls: PendingCall[], input: StepInput): StepResult {
  if (input.readOnly) return { state: emptyController(), ringing: null, missed: [] };
  const state: ControllerState = { ringing: prev.ringing, leftMs: { ...prev.leftMs }, done: { ...prev.done } };
  const missed: StepResult["missed"] = [];
  const open = calls.filter((call) => !state.done[call.key]);
  const miss = (call: PendingCall) => {
    missed.push({ call, leftMs: 0 });
    state.done[call.key] = true;
    if (state.ringing === call.key) state.ringing = null;
  };

  // Первый взгляд на вызов. Пришедший давно (после перезагрузки) пропущен молча.
  for (const call of open) {
    if (call.key in state.leftMs) continue;
    const age = Math.max(0, input.elapsedSeconds - call.arrivedAt) / Math.max(1, input.tickSeconds);
    state.leftMs[call.key] = Math.max(0, RING_SECONDS - age) * 1000;
    if (age > RING_SECONDS) miss(call);
  }

  let current = open.find((call) => call.key === state.ringing && !state.done[call.key]) || null;
  if (current && !input.frozen) {
    state.leftMs[current.key] -= input.dtMs;
    if (state.leftMs[current.key] <= 0) {
      miss(current);
      current = null;
    }
  }
  if (!current) {
    current = open.find((call) => !state.done[call.key]) || null;
    state.ringing = current?.key ?? null;
  }
  return { state, ringing: current, missed };
}

/** Участник взял трубку или ответил сообщением: вызов закрыт. */
export function closeCall(state: ControllerState, key: string): ControllerState {
  return { ...state, ringing: state.ringing === key ? null : state.ringing, done: { ...state.done, [key]: true } };
}

export function callRecord(
  call: PendingCall,
  outcome: CallOutcome,
  input: { leftMs: number; simTime: string; elapsedSeconds: number; hall: string[]; message?: string },
): CallRecord {
  return {
    key: call.key,
    kind: call.kind,
    ...(call.source === "main" ? { caseId: call.caseId, cycle: call.cycle } : { contentId: call.contentId }),
    outcome,
    ...(input.message ? { message: input.message } : {}),
    afterSeconds: Math.round((RING_SECONDS * 1000 - Math.max(0, input.leftMs)) / 100) / 10,
    simTime: input.simTime,
    elapsed: input.elapsedSeconds,
    hall: input.hall.slice(0, 3),
  };
}
