import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useParticipantMail, type MailMode } from "@/hooks/useParticipantMail";
import { CabDialog, Segmented } from "./CabDialog";
import { CabTheme } from "./CabShell";
import "@/styles/cabinet.css";

const MODES = [["contact", "Письмо"], ["results", "Итог с PDF"], ["training", "Назначить обучение"]] as const;
const CTA: Record<MailMode, string> = { contact: "Отправить письмо", results: "Отправить с PDF", training: "Назначить и уведомить" };

interface MailProps {
  participantName: string;
  defaultEmail?: string | null;
  report: unknown;
  onClose: () => void;
  initialMode?: MailMode;
}

export default function MailDialog(props: MailProps) {
  return (
    <CabTheme>
      <MailForm {...props} />
    </CabTheme>
  );
}

function MailForm({ participantName, defaultEmail, report, onClose, initialMode = "results" }: MailProps) {
  const [mode, setMode] = useState<MailMode>(initialMode);
  const mail = useParticipantMail({ mode, participantName, defaultEmail, report });

  return (
    <CabDialog title="Письмо участнику" description={participantName} onClose={onClose} testId="mail-dialog">
      {mail.sent ? (
        <>
          <p className="cab-ok" role="status"><b>Письмо отправлено на {mail.to}.</b></p>
          <p className="cab-mute">Ящик one-way — участник увидит обязательную подпись с контактами для обратной связи.</p>
          <button type="button" className="cab-btn cab-primary" onClick={onClose}>Готово</button>
        </>
      ) : (
        <>
          <Segmented label="Вид письма" value={mode} options={MODES} onChange={(next) => { setMode(next); mail.setError(null); }} disabled={mail.sending} />
          <label className="cab-label">
            <span>Почта участника</span>
            <input type="email" className="cab-field" value={mail.to} onChange={(event) => mail.setTo(event.target.value)} placeholder="participant@dns-shop.ru" aria-invalid={Boolean(mail.to) && !mail.emailValid} />
            {!defaultEmail && <small>Участник не указывал почту при входе — введите вручную.</small>}
          </label>
          {mode === "contact" && (
            <>
              <label className="cab-label"><span>Тема</span><input className="cab-field" value={mail.subject} onChange={(event) => mail.setSubject(event.target.value)} /></label>
              <label className="cab-label"><span>Сообщение</span><textarea className="cab-field" rows={5} value={mail.message} onChange={(event) => mail.setMessage(event.target.value)} placeholder="Текст письма участнику…" /></label>
            </>
          )}
          {mode === "results" && (
            <label className="cab-label">
              <span>Комментарий к результатам</span>
              <textarea className="cab-field" rows={5} value={mail.summary} onChange={(event) => mail.setSummary(event.target.value)} placeholder="Краткий вывод по итогам прохождения…" />
              <small>PDF-отчёт будет сформирован автоматически и приложен к письму.</small>
            </label>
          )}
          {mode === "training" && (
            <>
              <label className="cab-label"><span>Дата обучения</span><input type="date" className="cab-field" value={mail.trainingDate} onChange={(event) => mail.setTrainingDate(event.target.value)} /></label>
              <label className="cab-label"><span>Комментарий (необязательно)</span><textarea className="cab-field" rows={3} value={mail.note} onChange={(event) => mail.setNote(event.target.value)} placeholder="Место проведения, формат…" /></label>
            </>
          )}
          {mail.error && <p className="cab-bad" role="alert"><b>{mail.error}</b></p>}
          <div className="cab-row cab-end">
            <button type="button" className="cab-btn" onClick={onClose}>Отмена</button>
            <button type="button" className="cab-btn cab-primary" onClick={mail.handleSend} disabled={!mail.canSend}>
              {mail.sending ? <><Loader2 className="cab-spin" />Отправляем…</> : CTA[mode]}
            </button>
          </div>
        </>
      )}
    </CabDialog>
  );
}
