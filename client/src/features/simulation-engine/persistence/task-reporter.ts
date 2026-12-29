/**
 * Отчёт серверу о том, что участнику показано и чем кончились звонки (правило оценки 2).
 * Сервер принимает повторы, поэтому при обрыве то же самое отправляется ещё раз.
 */
import type { TaskEventsPayload } from "@shared/simulation-content";
import { classifyDecisionError, RETRY_DELAYS_SECONDS } from "./decision-errors";

export function createTaskReporter(
  send: (payload: TaskEventsPayload) => Promise<unknown>,
  delayMs = (attempt: number) => RETRY_DELAYS_SECONDS[Math.min(attempt, RETRY_DELAYS_SECONDS.length - 1)] * 1000,
) {
  const known = new Set<string>();
  const queue: Array<{ kind: "shown" | "calls"; value: any }> = [];
  let idle: Array<{ resolve: () => void; reject: (error: unknown) => void }> = [];
  let sending = false;
  let stopped = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;

  const settle = (error?: unknown) => {
    idle.forEach(({ resolve, reject }) => (error ? reject(error) : resolve()));
    idle = [];
  };

  const run = async () => {
    if (sending || stopped) return;
    if (!queue.length) return settle();
    sending = true;
    const batch = queue.slice(0, 100);
    try {
      await send({
        shown: batch.filter((item) => item.kind === "shown").map((item) => item.value),
        calls: batch.filter((item) => item.kind === "calls").map((item) => item.value),
      });
      queue.splice(0, batch.length);
      attempt = 0;
    } catch (error) {
      const kind = classifyDecisionError(error);
      // Доступ потерян: очередь ждёт следующего add — он придёт с новым токеном.
      if (kind === "access") {
        sending = false;
        return settle(error);
      }
      // Отказ по существу (смена завершена): повтор вернёт то же самое.
      if (kind === "retry") {
        sending = false;
        if (!stopped) timeoutId = setTimeout(() => { timeoutId = undefined; void run(); }, delayMs(attempt++));
        // Ждущий узнаёт об обрыве сразу; очередь и повтор остаются.
        return settle(error);
      }
      queue.splice(0, batch.length);
    }
    sending = false;
    void run();
  };

  return {
    add(payload: TaskEventsPayload) {
      for (const value of payload.shown) {
        const key = `${value.sourceType}:${value.contentId}:${value.cycle}`;
        if (!known.has(key)) { known.add(key); queue.push({ kind: "shown", value }); }
      }
      for (const value of payload.calls) {
        if (!known.has(value.key)) { known.add(value.key); queue.push({ kind: "calls", value }); }
      }
      // Пока ждём повтора после обрыва, новые записи уйдут вместе со старыми.
      if (timeoutId === undefined) void run();
    },
    /** Всё отправлено или отклонено по существу; без связи или доступа — отказ с этой ошибкой. */
    drained() {
      return new Promise<void>((resolve, reject) => {
        if (stopped || (!queue.length && !sending)) return resolve();
        idle.push({ resolve, reject });
      });
    },
    stop() {
      stopped = true;
      clearTimeout(timeoutId);
      settle();
    },
  };
}
