/** Служебные слова данных — по-русски. Только для нового вида. */
const SOURCE_NAMES: Record<string, string> = { main_case: "Звонок", email: "Почта", messenger: "ТёркоГрамм", video: "Видео" };

export const sourceName = (value: string) => SOURCE_NAMES[value] || value;

/** «Циклы» кейса участник и администратор называют этапами. */
export const stagesText = (value: string) =>
  value.replace(/цикл(ами|ов|ы)/g, (_, end) => `этап${end}`).replace(/Цикл(ы)?/g, (_, end) => `Этап${end || ""}`);

/** Ноль в оценках означает «не измерялось». */
export const measured = (value: unknown) => (Number(value) > 0 ? Number(value) : null);
