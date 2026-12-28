import { useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";

/** Служебный вход оценщика и администратора. */
export function useStaffLogin() {
  const [, navigate] = useLocation();
  const [role, setRole] = useState<"admin" | "evaluator">("evaluator");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (loading) {
      return;
    }

    const trimmedUsername = username.trim();
    const nextFieldErrors = {
      username: trimmedUsername ? undefined : "Введите логин",
      password: password ? undefined : "Введите пароль",
    };

    if (nextFieldErrors.username || nextFieldErrors.password) {
      setFieldErrors(nextFieldErrors);
      setError(
        nextFieldErrors.username && nextFieldErrors.password
          ? "Введите логин и пароль"
          : nextFieldErrors.username
            ? "Введите логин"
            : "Введите пароль",
      );
      return;
    }

    setLoading(true);
    setFieldErrors({});
    setError("");
    try {
      const response = await apiRequest("POST", "/api/staff/login", { role, username: trimmedUsername, password });
      const principal = await response.json();
      queryClient.setQueryData(["/api/staff/me"], principal);
      // Отмечаем подтверждение админ-доступа (грейс 10 минут для возврата из оценщика без пароля).
      if (principal.role === "admin") {
        try { localStorage.setItem("dns-admin-confirmed-at", String(Date.now())); } catch { /* нет storage */ }
      }
      navigate(principal.role === "admin" ? "/admin" : "/evaluator");
    } catch (err: any) {
      setError(err.message || "Не удалось войти");
    } finally {
      setLoading(false);
    }
  };

  return { role, setRole, username, setUsername, password, setPassword, fieldErrors, setFieldErrors, error, setError, loading, handleSubmit };
}
