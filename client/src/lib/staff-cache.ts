import type { QueryClient } from "@tanstack/react-query";

/**
 * Выход сотрудника: из кэша уходит всё, кроме контента симуляции. Он публичный и несёт `storeScene`:
 * без него экран входа до ответа сервера рисуется в прежнем виде.
 */
export function clearStaffCache(client: QueryClient) {
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== "/api/simulation-content" });
  client.getMutationCache().clear();
}
