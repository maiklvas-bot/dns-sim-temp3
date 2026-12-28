/** Переключатели продукта из окружения сервера. */
export type StoreSceneFlag = "off" | "on";

/** Живой магазин на двух мониторах. Всё, кроме точного «on», значит «выключен». */
export function storeSceneFlag(env: Record<string, string | undefined> = process.env): StoreSceneFlag {
  return env.STORE_SCENE === "on" ? "on" : "off";
}
