import { useState } from "react";
import { buildPdfPayloadFromReport } from "@/lib/report-data";
import { contactParticipantMail, sendResultsMail, scheduleTrainingMail } from "@/lib/staff-mail";

export type MailMode = "contact" | "results" | "training";

/** Письмо участнику (3 сценария): общий SMTP-канал, подпись добавляет сервер. */
export function useParticipantMail({ mode, participantName, defaultEmail, report }: {
  mode: MailMode;
  participantName: string;
  defaultEmail?: string | null;
  report?: unknown;
}) {
  const [to, setTo] = useState(defaultEmail?.trim() || "");
  const [subject, setSubject] = useState(`Сообщение от оценщика — ${participantName}`);
  const [message, setMessage] = useState("");
  const [summary, setSummary] = useState("");
  const [trainingDate, setTrainingDate] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim());
  const canSend = emailValid && !sending && (
    mode === "contact" ? message.trim().length > 0
      : mode === "results" ? summary.trim().length > 0 && Boolean(report)
        : trainingDate.trim().length > 0
  );

  const handleSend = async () => {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      if (mode === "contact") {
        await contactParticipantMail({ to: to.trim(), participantName, subject: subject.trim(), message: message.trim() });
      } else if (mode === "results") {
        await sendResultsMail({ to: to.trim(), participantName, summary: summary.trim(), pdfPayload: buildPdfPayloadFromReport(report as any) });
      } else {
        await scheduleTrainingMail({ to: to.trim(), participantName, trainingDate: trainingDate.trim(), note: note.trim() || undefined });
      }
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отправить письмо");
    } finally {
      setSending(false);
    }
  };

  return {
    to, setTo, subject, setSubject, message, setMessage, summary, setSummary, trainingDate, setTrainingDate, note, setNote,
    sending, error, setError, sent, setSent, emailValid, canSend, handleSend,
  };
}
