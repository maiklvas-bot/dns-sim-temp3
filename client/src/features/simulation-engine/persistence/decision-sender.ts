import type { DecideRequest, DecideResponse } from "@shared/simulation-content";
import { classifyDecisionError, RETRY_DELAYS_SECONDS } from "./decision-errors";

/**
 * Отправляет выбор и повторяет то же тело, пока сервер не ответит по существу.
 * Возвращает остановку: после неё ни один обработчик не вызывается.
 */
export function startDecisionSending(options: {
  body: DecideRequest;
  send: (body: DecideRequest) => Promise<DecideResponse>;
  onSaved: (response: DecideResponse) => void;
  onRejected: (message: string) => void;
  onAccessLost: () => void;
  onOffline: () => void;
  delayMs?: (attempt: number) => number;
}): () => void {
  const delayMs = options.delayMs
    ?? ((attempt) => RETRY_DELAYS_SECONDS[Math.min(attempt, RETRY_DELAYS_SECONDS.length - 1)] * 1000);
  let stopped = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;

  const run = async () => {
    try {
      const response = await options.send(options.body);
      if (!stopped) options.onSaved(response);
    } catch (error) {
      if (stopped) return;
      const kind = classifyDecisionError(error);
      const { message, body } = error as { message: string; body?: { decision: DecideResponse } };
      if (kind === "already") return options.onSaved(body!.decision);
      console.error("Failed to send decision", error);
      if (kind === "drop") return options.onRejected(message);
      if (kind === "access") return options.onAccessLost();
      options.onOffline();
      timeoutId = setTimeout(run, delayMs(attempt));
      attempt += 1;
    }
  };

  run();

  return () => {
    stopped = true;
    clearTimeout(timeoutId);
  };
}
