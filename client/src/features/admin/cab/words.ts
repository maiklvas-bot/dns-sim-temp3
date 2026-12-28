/** Служебные слова данных — по-русски. Только для нового вида. */
const SOURCE_NAMES: Record<string, string> = { main_case: "Звонок", email: "Почта", messenger: "ТёркоГрамм", video: "Видео" };

export const sourceName = (value: string) => SOURCE_NAMES[value] || value;

/** Слова нового вида: «цикл» — «этап», «студент» — «участник», «Плей» — «Слушать». */
export const stagesText = (value: string) =>
  value
    .replace(/([Цц])икл(ами|ах|ов|ом|ам|ы|а|у|е)?(?![а-яё])/g, (_, first, end = "") => `${first === "Ц" ? "Э" : "э"}тап${end}`)
    .replace(/Профиль НАДО/g, "Ожидаемый профиль")
    .replace(/Плей/g, "Слушать")
    .replace(/([Сс])тудент(ами|ах|ов|ом|ам|ы|а|у|е)?(?![а-яё])/g, (_, first, end = "") => `${first === "С" ? "У" : "у"}частник${end}`);

/** Для ожидания и веса: нуля там не бывает, он значит «не задано». */
export const measured = (value: unknown) => (Number(value) > 0 ? Number(value) : null);

/**
 * Результат измерен, если балл выше нуля или компетенция записана в итогах прохождения
 * с ответами: настоящий ноль — это ноль, а не пропуск.
 */
export const factOf = (saved: Record<string, number> | null | undefined, id: string, answers: number) =>
  saved && id in saved && answers > 0 ? Number(saved[id]) : null;
