/**
 * Очередь участников, пока жива вкладка: кабинет размонтируется при переходе на экран смены,
 * а введённые ФИО и настройки должны дождаться возврата. Только в памяти: персональные
 * данные не пишутся в хранилище браузера и пропадают при перезагрузке, входе и выходе.
 */
import type { AssessorParticipantConfig } from "./assessor-types";

export interface QueueDraft {
  setups: AssessorParticipantConfig[];
  activeId: string;
}

let draft: QueueDraft | null = null;
/** Растёт при каждой очистке: кабинет, открытый до неё, писать черновик уже не может. */
let generation = 0;

export const readQueueDraft = () => draft;

/** Черновик на время жизни кабинета: прочитать при открытии и сохранять изменения. */
export function openQueueDraft() {
  const opened = generation;
  return {
    restored: draft,
    save(value: QueueDraft | null) { if (opened === generation) draft = value; },
  };
}
export const clearQueueDraft = () => { draft = null; generation += 1; };
