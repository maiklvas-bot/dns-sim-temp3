/** Правило пауз смены: одно для клиента и сервера. */
export const MAX_PAUSE_COUNT = 5;
export const MAX_PAUSE_TOTAL_SECONDS = 30 * 60;

export function violatesPauseLimits(pauses: ReadonlyArray<{ durationSeconds?: unknown }>): boolean {
  const total = pauses.reduce((sum, pause) => sum + Math.max(0, Number(pause.durationSeconds) || 0), 0);
  return pauses.length > MAX_PAUSE_COUNT || total > MAX_PAUSE_TOTAL_SECONDS;
}
