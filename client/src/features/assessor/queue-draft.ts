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

export const readQueueDraft = () => draft;
export const saveQueueDraft = (value: QueueDraft) => { draft = value; };
export const clearQueueDraft = () => { draft = null; };
