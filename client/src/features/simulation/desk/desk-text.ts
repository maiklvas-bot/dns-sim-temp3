/** Тексты стола без зависимостей: имена и роли, подписи, что сказано в решении. */

/** «Старший продавец Артём Кузнецов» → имя и роль. Роль после запятой или перед именем. */
export function splitSource(source: string): { name: string; role: string } {
  const text = source.trim();
  const comma = text.indexOf(",");
  if (comma >= 0) return { name: text.slice(0, comma).trim(), role: text.slice(comma + 1).trim() };
  const brackets = /^(.+?)\s*\(([^)]+)\)$/.exec(text);
  if (brackets) return { name: brackets[1], role: brackets[2] };
  const person = /^(.+?)\s+((?:[А-ЯЁ][а-яё]+\s+){1,2}[А-ЯЁ][а-яё]+|[А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.\s?[А-ЯЁ]\.)$/.exec(text);
  return person ? { name: person[2], role: person[1] } : { name: text, role: "" };
}

/** Должность после запятой пишется со строчной; сокращения (ЗУМ, DNS) не трогаем. */
export function lowerRole(role: string) {
  return /^[А-ЯЁ][а-яё]/.test(role) ? role[0].toLowerCase() + role.slice(1) : role;
}

/** Обрезать по целым словам. */
export function clipWords(text: string, limit: number) {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit + 1);
  const end = cut.lastIndexOf(" ");
  return `${cut.slice(0, end > 0 ? end : limit).replace(/[\s.,:;«(-]+$/, "")}…`;
}

export function mentionsQueue(text: string) {
  return /очеред|касс/i.test(text);
}

/** В выбранном решении говорится про вторую кассу или кассира: в зале к кассе идёт человек. */
export function mentionsSecondCash(text: string) {
  return /втор[а-яё]*[^.!?;]{0,30}касс|касс[а-яё]*[^.!?;]{0,30}втор[а-яё]|открыть\s+кассу|на\s+кассу/i.test(text);
}

/** Изменение показателя из разбора: «+65K₽» → «+65 тыс. ₽», «+172₽» → «+172 ₽». */
export function money(value: string) {
  return value.replace(/[KК]₽$/, " тыс. ₽").replace(/(\d)₽$/, "$1 ₽");
}

/** Отдел зала, где встанет метка сигнала; начальство и неизвестное — без метки. */
export function hallMarkZone(zones: string[] | undefined): string | null {
  const zone = zones?.[0];
  return zone === "торговый_зал" || zone === "склад" || zone === "выдача" ? zone : null;
}

/** Пределы пауз движка: 5 раз и 30 минут вместе. */
export const MAX_PAUSES = 5;
export const MAX_PAUSE_SECONDS = 30 * 60;
type Pause = { durationSeconds: number; endedAtUnixMs?: number | null; startedAtUnixMs: number };

/** Сколько всего стояли на паузе, вместе с той, что идёт сейчас (считается так же, как при её конце). */
export function pausedSeconds(pauses: Pause[], nowMs: number) {
  return pauses.reduce((sum, p) => sum + (p.endedAtUnixMs == null
    ? Math.max(1, Math.round((nowMs - p.startedAtUnixMs) / 1000))
    : Math.max(0, p.durationSeconds || 0)), 0);
}

/** Следующее нажатие («Пауза», а на паузе «Продолжить») завершит смену. */
export function pauseWouldEndShift(state: { isPaused: boolean; pauses: Pause[] }, nowMs = Date.now()) {
  const total = pausedSeconds(state.pauses, nowMs);
  return state.isPaused
    ? state.pauses.length > MAX_PAUSES || total > MAX_PAUSE_SECONDS
    : state.pauses.length >= MAX_PAUSES || total >= MAX_PAUSE_SECONDS;
}

/** Причина остановки по паузам для окна «Смена окончена»; движок пишет её в lastOptionText. */
export function pauseStopNotice(text: string) {
  return /^Симуляция (остановлена|завершена).*пауз/.test(text) ? text : undefined;
}
