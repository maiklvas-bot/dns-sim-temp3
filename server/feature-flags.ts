/** Переключатели продукта из окружения сервера. */
export type StoreSceneFlag = "off" | "on";

/**
 * Новый вид (живой магазин на двух мониторах и новые кабинеты): основной.
 * Выключается только значением «off» (регистр и пробелы не важны); всё остальное и пустое значит «on».
 */
export function storeSceneFlag(env: Record<string, string | undefined> = process.env): StoreSceneFlag {
  return env.STORE_SCENE?.trim().toLowerCase() === "off" ? "off" : "on";
}
