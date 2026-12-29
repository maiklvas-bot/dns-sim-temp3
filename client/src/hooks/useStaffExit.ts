/** Переходы из кабинета сотрудника: выход и вход в администратора. Общие для всех видов. */
import { useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { clearStaffCache } from "@/lib/staff-cache";

export function useStaffExit(staffRole: "admin" | "evaluator") {
  const [, navigate] = useLocation();
  const [adminAccessOpen, setAdminAccessOpen] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [adminAccessError, setAdminAccessError] = useState("");
  const [adminAccessLoading, setAdminAccessLoading] = useState(false);

  const handleLogout = async () => {
    await apiRequest("POST", "/api/staff/logout");
    clearStaffCache(queryClient);
    navigate("/staff-login");
  };

  const handleAdminAccess = () => {
    // Сессия уже административная — кабинет откроется без пароля: `useAdminPermissions`
    // пускает по роли из сессии. Спрашивать пароль здесь бессмысленно — тот же переход
    // делается прямым адресом #/admin, так что окно только мешало возвращаться.
    if (staffRole === "admin") {
      navigate("/admin");
      return;
    }

    // Оценщику нужно повышение роли: его проверяет сервер в /api/staff/elevate.
    setAdminPassword("");
    setAdminAccessError("");
    setAdminAccessOpen(true);
  };

  const handleAdminElevation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (adminAccessLoading) {
      return;
    }

    if (!adminPassword) {
      setAdminAccessError("Введите пароль администратора.");
      return;
    }

    setAdminAccessLoading(true);
    setAdminAccessError("");
    try {
      const response = await apiRequest("POST", "/api/staff/elevate", { password: adminPassword });
      const principal = await response.json();
      // После повышения сессия стала административной — обратный переход пароля не потребует.
      queryClient.setQueryData(["/api/staff/me"], principal);
      setAdminAccessOpen(false);
      navigate("/admin");
    } catch (error: any) {
      setAdminAccessError(error.message || "Не удалось подтвердить административный доступ.");
    } finally {
      setAdminAccessLoading(false);
    }
  };

  return {
    handleLogout,
    handleAdminAccess,
    handleAdminElevation,
    adminAccessOpen,
    setAdminAccessOpen,
    adminPassword,
    setAdminPassword,
    adminAccessError,
    setAdminAccessError,
    adminAccessLoading,
    setAdminAccessLoading,
  };
}

export type StaffExit = ReturnType<typeof useStaffExit>;
