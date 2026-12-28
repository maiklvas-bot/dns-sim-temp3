/** Служебные слова данных — по-русски. Только для нового вида. */
const SOURCE_NAMES: Record<string, string> = { main_case: "Звонок", email: "Почта", messenger: "ТёркоГрамм", video: "Видео" };

export const sourceName = (value: string) => SOURCE_NAMES[value] || value;

/** Слова нового вида: «цикл» — «этап», «студент» — «участник», «Плей» — «Слушать». */
export const stagesText = (value: string) =>
  value
    .replace(/([Цц])икл(ами|ах|ов|ом|ам|ы|а|у|е)?(?![а-яё])/g, (_, first, end = "") => `${first === "Ц" ? "Э" : "э"}тап${end}`)
    .replace(/Плей/g, "Слушать")
    .replace(/([Сс])тудент(ами|ах|ов|ом|ам|ы|а|у|е)?(?![а-яё])/g, (_, first, end = "") => `${first === "С" ? "У" : "у"}частник${end}`);

/** Ноль в оценках означает «не измерялось». */
export const measured = (value: unknown) => (Number(value) > 0 ? Number(value) : null);
