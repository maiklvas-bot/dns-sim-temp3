/** 4xx, которые со временем проходят: вход, права, таймаут, перегрузка. */
const RETRYABLE_CLIENT_STATUSES = new Set([401, 403, 408, 429]);

/** Сервер отклонил именно этот ответ: повтор вернёт то же самое. */
function isRejected(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500
    && !RETRYABLE_CLIENT_STATUSES.has(status);
}

/**
 * Отправляет по порядку ответы, начиная с `from`.
 *
 * Отклонённый ответ пропускается с записью в консоль. Остальные ошибки
 * (сеть, 5xx) бросаются дальше: ответ остаётся в очереди.
 *
 * `onSettled` получает номер следующего неотправленного ответа и возвращает
 * false, если отправку надо прервать. Результат false — прервано.
 */
export async function sendPendingAnswers<T>(
  answers: readonly T[],
  from: number,
  send: (answer: T) => Promise<unknown>,
  onSettled: (nextIndex: number) => boolean,
): Promise<boolean> {
  for (let index = from; index < answers.length; index += 1) {
    try {
      await send(answers[index]);
    } catch (error) {
      if (!isRejected(error)) {
        throw error;
      }
      console.warn(`Answer ${index + 1} rejected by the server and skipped`, error);
    }
    if (!onSettled(index + 1)) {
      return false;
    }
  }
  return true;
}
