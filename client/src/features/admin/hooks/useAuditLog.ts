import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

export interface AuditActorFacet {
  username: string;
  displayName: string | null;
  role: string | null;
}

export interface AuditLogItem {
  id: number;
  createdAt: string;
  area: string;
  action: string;
  outcome: string;
  actorUsername: string | null;
  actorDisplayName: string | null;
  actorRole: string | null;
  ipAddress: string;
  userAgent: string | null;
  entityType: string | null;
  entityId: string | null;
  summary: string;
  changedFields: string[];
  before: unknown;
  after: unknown;
  metadata: Record<string, unknown>;
}

interface AuditLogResponse {
  items: AuditLogItem[];
  total: number;
  limit: number;
  offset: number;
  facets: {
    actors: AuditActorFacet[];
    actions: string[];
    areas: string[];
  };
}

export const AREA_LABELS: Record<string, string> = {
  security: "Безопасность",
  admin: "Администратор",
  evaluator: "Оценщик",
  simulation: "Симуляция",
  system: "Система",
};

export const ACTION_LABELS: Record<string, string> = {
  login_success: "Успешный вход",
  login_failed: "Ошибка входа",
  logout: "Выход",
  role_elevation_success: "Переход в администратора",
  role_elevation_failed: "Ошибка перехода в администратора",
  role_elevation_denied: "Запрещенный переход",
  admin_access_denied: "Отказ в административном доступе",
  simulation_session_created: "Создание симуляции",
  simulation_session_updated: "Изменение симуляции",
  simulation_answer_recorded: "Ответ участника",
  simulation_result_saved: "Сохранение результата",
  simulation_result_deleted: "Удаление результата",
  live_session_started: "Запуск live-сессии",
  live_session_recovered: "Восстановление live-сессии",
  live_session_closed: "Закрытие live-сессии",
  participant_joined: "Вход участника",
  participant_join_failed: "Ошибка входа участника",
  settings_updated: "Изменение настроек",
  media_uploaded: "Загрузка медиа",
  case_created: "Создание кейса",
  case_updated: "Изменение кейса",
  case_deleted: "Удаление кейса",
  cases_reordered: "Изменение порядка кейсов",
  chat_created: "Создание чата",
  chat_updated: "Изменение чата",
  chat_deleted: "Удаление чата",
  email_created: "Создание письма",
  email_updated: "Изменение письма",
  email_deleted: "Удаление письма",
  messenger_created: "Создание сообщения",
  messenger_updated: "Изменение сообщения",
  messenger_deleted: "Удаление сообщения",
  video_created: "Создание видео",
  video_updated: "Изменение видео",
  video_deleted: "Удаление видео",
};

export function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export function formatJson(value: unknown) {
  if (value == null) {
    return "Нет данных";
  }
  return JSON.stringify(value, null, 2);
}

export function compactValue(value: unknown) {
  if (value == null) return "—";
  if (typeof value === "string") return value.slice(0, 48);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const text = JSON.stringify(value);
  return text.length > 52 ? `${text.slice(0, 49)}...` : text;
}

export function getRoleLabel(role: string | null) {
  if (role === "admin") return "Администратор";
  if (role === "evaluator") return "Оценщик";
  if (role === "participant") return "Участник";
  return role || "Система";
}

/** Фильтры, страницы и выбранное событие журнала: одни на прежнее окно и на новый экран. */
export function useAuditLog(open: boolean) {
  const [area, setArea] = useState("all");
  const [actor, setActor] = useState("all");
  const [action, setAction] = useState("all");
  const [outcome, setOutcome] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<AuditLogItem | null>(null);
  const limit = 50;

  const queryString = useMemo(() => {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(page * limit),
    });
    if (area !== "all") params.set("area", area);
    if (actor !== "all") params.set("actor", actor);
    if (action !== "all") params.set("action", action);
    if (outcome !== "all") params.set("outcome", outcome);
    if (search.trim()) params.set("search", search.trim());
    return params.toString();
  }, [action, actor, area, outcome, page, search]);

  const auditQuery = useQuery({
    queryKey: ["/api/admin/audit-logs", queryString],
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/admin/audit-logs?${queryString}`);
      return response.json() as Promise<AuditLogResponse>;
    },
    enabled: open,
    staleTime: 0,
  });

  const data = auditQuery.data;
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / limit));

  const resetPage = (update: () => void) => {
    update();
    setPage(0);
  };

  return {
    area, setArea, actor, setActor, action, setAction, outcome, setOutcome, search, setSearch,
    page, setPage, selected, setSelected, auditQuery, data, totalPages, resetPage,
  };
}

export type AuditLog = ReturnType<typeof useAuditLog>;
