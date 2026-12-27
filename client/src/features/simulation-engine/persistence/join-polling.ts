/** Почему опрос входа нужно прекратить: повторы только жгли бы общий лимит попыток. */
export function joinStopMessage(error: unknown): string | null {
  const status = (error as { status?: number } | null)?.status;
  if (status === 404) return "Смена по этому коду не найдена. Проверьте код у оценщика.";
  if (status === 429) return "Слишком много попыток входа. Подождите и повторите.";
  return null;
}

/** Ждущая вкладка спрашивает настройки смены, пока не получит их или отказ по коду. */
export function startJoinPolling<T>(options: {
  join: () => Promise<T>;
  onSession: (session: T) => void;
  onStop: (message: string) => void;
  isDone: () => boolean;
  intervalMs?: number;
}): () => void {
  let stopped = false;
  let inFlight = false;

  const stop = () => {
    stopped = true;
    clearInterval(intervalId);
  };
  const poll = async () => {
    if (stopped || inFlight) return;
    if (options.isDone()) return stop();
    inFlight = true;
    try {
      const session = await options.join();
      if (!stopped) options.onSession(session);
    } catch (error) {
      if (stopped) return;
      console.error("Failed to bootstrap student live session from join payload", error);
      const message = joinStopMessage(error);
      if (message) {
        stop();
        options.onStop(message);
      }
    } finally {
      inFlight = false;
    }
  };
  const intervalId = setInterval(poll, options.intervalMs ?? 1200);
  poll();
  return stop;
}
