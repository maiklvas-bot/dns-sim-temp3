/**
 * Слова кейса на экране. Прежний кабинет показывает их как есть; новый вид
 * подменяет служебные («цикл» → «этап»), не меняя компоненты и данные.
 */
import { createContext, useContext } from "react";

export const CaseWords = createContext<(text: string) => string>((text) => text);
export const useCaseWords = () => useContext(CaseWords);
