/**
 * Открыта ли смена в виде «два монитора». Движок читает это, когда решает, что озвучивать:
 * в этом виде звонит стол, а не движок. Модуль без импортов, чтобы не тянуть звуки в редьюсер.
 */
let active = false;

export const isDeskViewActive = () => active;

export function setDeskViewFlag(value: boolean) {
  active = value;
}
