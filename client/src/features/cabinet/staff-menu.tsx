/** Левое меню сотрудника: одно и то же в кабинете оценщика и на итогах. */
import { ArrowLeft, BarChart3, CircleHelp, LogOut, MessageSquare, Plus, ShieldCheck, Users } from "lucide-react";
import type { StaffExit } from "@/hooks/useStaffExit";
import type { CabMenu } from "./CabShell";

export type CabScreen = "new" | "manual" | "zrd" | "shifts" | "results";

/** Куда открыть кабинет, если в меню нажали с другой страницы. */
let requested: CabScreen | null = null;
export const requestScreen = (screen: CabScreen) => { requested = screen; };
export const takeRequestedScreen = () => {
  const screen = requested;
  requested = null;
  return screen;
};

export function staffMenu({ screen, counts, user, go, onHelp, onFeedback, onRoles, exit }: {
  screen: CabScreen | "report";
  counts: { shifts: number; results: number };
  user?: string;
  go: (screen: CabScreen) => void;
  onHelp: () => void;
  onFeedback: () => void;
  onRoles: () => void;
  exit: StaffExit;
}): CabMenu {
  const sub = (id: CabScreen, label: string) => ({ id, label, active: screen === id, onClick: () => go(id) });
  return {
    user,
    items: [
      {
        id: "start", icon: <Plus />, label: "Новая смена", active: screen === "new" || screen === "manual" || screen === "zrd", onClick: () => go("new"),
        children: [sub("new", "Смена в магазине"), sub("manual", "Ручной состав"), sub("zrd", "Матч ЗРД")],
      },
      { id: "shifts", icon: <Users />, label: "Смены", active: screen === "shifts", count: counts.shifts, onClick: () => go("shifts") },
      { id: "results", icon: <BarChart3 />, label: "Результаты", active: screen === "results" || screen === "report", count: counts.results, onClick: () => go("results") },
    ],
    bottom: [
      { id: "help", icon: <CircleHelp />, label: "Справка", onClick: onHelp },
      { id: "feedback", icon: <MessageSquare />, label: "Обратная связь", onClick: onFeedback },
      { id: "admin", icon: <ShieldCheck />, label: "В администратора", onClick: exit.handleAdminAccess },
      { id: "roles", icon: <ArrowLeft />, label: "К ролям", onClick: onRoles },
      { id: "logout", icon: <LogOut />, label: "Выйти", onClick: () => { void exit.handleLogout(); } },
    ],
  };
}
