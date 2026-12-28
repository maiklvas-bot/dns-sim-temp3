import { useState } from "react";
import { apiRequest } from "@/lib/queryClient";

export const FEEDBACK_CATEGORIES = ["Идея / предложение", "Ошибка / баг", "Вопрос", "Другое"] as const;

/** Обращение разработчику: общее для старого и нового окна. */
export function useFeedbackForm(onSent: () => void) {
  const [category, setCategory] = useState<string>(FEEDBACK_CATEGORIES[0]);
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error" | "notConfigured">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const resetState = () => {
    setStatus("idle");
    setErrorMsg("");
  };

  const handleSubmit = async () => {
    if (status === "sending" || status === "sent") {
      return;
    }
    if (message.trim().length < 5) {
      setStatus("error");
      setErrorMsg("Опишите сообщение подробнее (минимум 5 символов).");
      return;
    }
    setStatus("sending");
    setErrorMsg("");
    try {
      await apiRequest("POST", "/api/feedback", {
        category,
        message: message.trim(),
        contact: contact.trim() || undefined,
        url: typeof window !== "undefined" ? (window.location.hash || window.location.pathname).slice(0, 300) : undefined,
      });
      setStatus("sent");
      setMessage("");
      setContact("");
      window.setTimeout(() => {
        onSent();
        resetState();
      }, 1500);
    } catch (error: any) {
      const text = String(error?.message || "");
      if (/не настроена|MAIL_NOT_CONFIGURED/i.test(text)) {
        setStatus("notConfigured");
      } else {
        setStatus("error");
        setErrorMsg(text || "Не удалось отправить сообщение. Попробуйте позже.");
      }
    }
  };

  return { category, setCategory, message, setMessage, contact, setContact, status, errorMsg, resetState, handleSubmit };
}
