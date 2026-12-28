import type { DecideResponse, SessionSourceType, ServerResultSummary } from "@shared/simulation-content";
import type { ActiveSignal, AnsweredOption, DecisionMoment, SimulationState } from "./SimulationProvider";
import type { CallRecord } from "./simulation-types";

/** Выбор участника до ответа сервера. */
export interface DecisionSubmit {
  sourceType: SessionSourceType;
  contentId: string;
  option: { id: string; text: string };
  signal?: ActiveSignal;
  timestamp: string;
}


export type SimulationAction =
  | { type: "SET_CONFIG"; payload: Partial<SimulationState> }
  | { type: "BOOTSTRAP_SIMULATION"; payload: Partial<SimulationState> }
  | { type: "RESTORE_STATE"; payload: SimulationState }
  | { type: "SET_SESSION_ID"; payload: number | null }
  | { type: "START_SIMULATION" }
  | { type: "TOGGLE_PAUSE" }
  | { type: "TICK"; payload?: { stepSeconds?: number } }
  | { type: "FIRE_SIGNAL" }
  /** silent: открыть без записи голоса (пропущенный звонок, повторное открытие) */
  | { type: "SELECT_SIGNAL"; payload: string; silent?: boolean }
  | { type: "LOG_CALL"; payload: CallRecord }
  | { type: "SNOOZE_SIGNAL"; payload: string }
  | { type: "SUBMIT_DECISION"; payload: DecisionSubmit }
  | { type: "RESOLVE_DECISION"; payload: DecideResponse }
  | { type: "LINK_LOST" }
  | { type: "DROP_DECISION" }
  | { type: "SELECT_OPTION"; payload: { option: AnsweredOption; signal: ActiveSignal; at?: DecisionMoment } }
  | { type: "DISMISS_CONSEQUENCE" }
  | { type: "DISMISS_TOAST"; payload: string }
  | { type: "CLEAR_ACTION_PANEL" }
  | { type: "EXPIRE_SIGNAL"; payload: string }
  | { type: "TOGGLE_JOURNAL" }
  /** auto — задач не осталось; без причины смену завершил сам участник */
  | { type: "COMPLETE_SIMULATION"; reason?: "auto" }
  | { type: "SERVER_RESULT"; payload: { sessionId: number; result: ServerResultSummary } }
  | { type: "RESET" }
  | { type: "OPEN_EMAIL"; payload: string }
  | { type: "ANSWER_EMAIL"; payload: { emailId: string; option: AnsweredOption; at?: DecisionMoment } }
  | { type: "OPEN_MESSENGER"; payload: string }
  | { type: "ANSWER_MESSENGER"; payload: { msgId: string; option: AnsweredOption; at?: DecisionMoment } }
  | { type: "OPEN_VIDEO"; payload: string }
  | { type: "ANSWER_VIDEO"; payload: { videoId: string; option: AnsweredOption; at?: DecisionMoment } }
  | { type: "TICK_CHANNELS" };
