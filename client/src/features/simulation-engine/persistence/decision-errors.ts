/** Паузы между повторами отправки, секунды; дальше повторяется последняя. */
export const RETRY_DELAYS_SECONDS = [2, 5, 10, 30];

export type DecisionErrorKind =
  /** сеть или временный отказ: повторить то же тело */
  | "retry"
  /** по этой ситуации уже принято другое решение: применить сохранённое */
  | "already"
  /** токен смены не подходит */
  | "access"
  /** сервер отклонил запрос: повтор вернёт то же самое */
  | "drop";

export function classifyDecisionError(error: unknown): DecisionErrorKind {
  const { status, body } = (error || {}) as { status?: number; body?: { code?: string } };
  if (typeof status !== "number" || status >= 500 || status === 408 || status === 429) return "retry";
  if (status === 401 || status === 403) return "access";
  return body?.code === "DECISION_ALREADY_MADE" ? "already" : "drop";
}
