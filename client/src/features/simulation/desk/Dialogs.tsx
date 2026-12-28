import { useEffect, useRef, type ReactNode } from "react";
import MonitorIcon from "./MonitorIcon";
import type { CallRecord } from "../../simulation-engine/simulation-types";
import { caller } from "./desk-model";

function Dialog({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
  }, []);
  return (
    <div className="sd-veil">
      <div ref={ref} className="sd-dialog sd-glass" role="dialog" aria-modal="true" aria-label={label}>
        <h1>{label}</h1>
        {children}
      </div>
    </div>
  );
}

export function StartDialog({ progress, onStart }: { progress: number; onStart: (sound: boolean) => void }) {
  const ready = progress >= 1;
  return (
    <Dialog label="Два монитора, одна смена">
      <ul>
        <li><MonitorIcon n={1} /><span><b>Магазин.</b> Зал, отделы и люди. Сюда подходят лично: сотрудники и покупатели.</span></li>
        <li><MonitorIcon n={2} /><span><b>Дашборд.</b> Письма, звонки, чат и видео. Здесь принимаешь решения и видишь показатели.</span></li>
        <li><s /><span><b>Красная тень</b> вокруг монитора: там ждут твоего решения. Нажми на монитор, и он выйдет вперёд.</span></li>
      </ul>
      <p>Часы смены уже идут, срок ответа считается с прихода задачи.</p>
      <div className="sd-row">
        <button type="button" className="sd-btn sd-primary" disabled={!ready} onClick={() => onStart(true)} data-testid="desk-start">
          {ready ? "К работе" : `Загружаю зал, ${Math.round(progress * 100)}%`}
        </button>
        <button type="button" className="sd-btn" disabled={!ready} onClick={() => onStart(false)}>Без звука</button>
      </div>
    </Dialog>
  );
}

export function PauseDialog({ count, seconds, simTime, readOnly, onResume }: {
  count: number;
  seconds: number;
  simTime: string;
  readOnly: boolean;
  onResume: () => void;
}) {
  return (
    <Dialog label="Смена на паузе">
      <p>Часы стоят на обоих мониторах, сроки ответов тоже. Пауза и её длительность попадут в отчёт.</p>
      <p className="sd-n">
        Точка паузы {simTime}. Пауз: {count} из 5. Вместе: {Math.floor(seconds / 60)} мин {seconds % 60} сек из 30 мин.
      </p>
      <div className="sd-row">
        <button type="button" className="sd-btn sd-primary" disabled={readOnly} onClick={onResume} data-testid="desk-resume">
          {readOnly ? "Ожидание участника" : "Продолжить смену"}
        </button>
      </div>
    </Dialog>
  );
}

export function FinishDialog({ kind, waiting, rest, onCancel, onConfirm }: {
  /** pause: лимит пауз исчерпан, следующее нажатие завершит смену */
  kind: "finish" | "pause";
  waiting: number;
  rest: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog label={kind === "pause" ? "Эта пауза завершит смену" : "Завершить смену?"}>
      <p>
        {kind === "pause"
          ? "Лимит пауз исчерпан: не больше 5 раз и 30 минут вместе. Если поставить паузу сейчас, смена остановится."
          : `Без ответа на дашборде: ${waiting}. Ещё не пришло: ${rest}. Вернуться в эту смену нельзя.`}
      </p>
      <div className="sd-row">
        <button type="button" className="sd-btn sd-primary" onClick={onCancel}>Вернуться к работе</button>
        <button type="button" className="sd-btn sd-danger" onClick={onConfirm} data-testid="desk-finish-confirm">
          {kind === "pause" ? "Всё равно поставить паузу" : "Завершить и открыть итог"}
        </button>
      </div>
    </Dialog>
  );
}

export function EndDialog({ done, total, personal, calls, notice, saving, onResults }: {
  done: number;
  total: number;
  personal: number | null;
  calls: CallRecord[];
  notice?: string;
  saving: boolean;
  onResults: () => void;
}) {
  return (
    <Dialog label="Смена окончена">
      {notice && <p>{notice}</p>}
      <div className="sd-nums">
        <span><b className="sd-n">{done} из {total}</b><small>решено задач</small></span>
        {personal != null && <span><b className="sd-n">{personal}</b><small>подошли лично</small></span>}
      </div>
      {calls.length > 0 && (
        <div className="sd-calls">
          <h3>Звонки</h3>
          {calls.map((call) => (
            <div key={call.key}>
              <span className="sd-n">{call.simTime}</span>
              <span>
                <b>
                  {caller(call).name}:{" "}
                  {call.outcome === "answered"
                    ? `ответил за ${Math.max(1, Math.round(call.afterSeconds))} с`
                    : call.outcome === "message"
                      ? `ответил сообщением «${call.message}»`
                      : "звонок пропущен"}
                </b>
                <small>{call.hall.length ? `В зале в это время: ${call.hall.slice(0, 2).join("; ")}` : "В зале в это время было спокойно"}</small>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="sd-row">
        <button type="button" className="sd-btn sd-primary" disabled={saving} onClick={onResults} data-testid="desk-results">
          {saving ? "Отправляем ответ…" : "К итогу смены"}
        </button>
      </div>
    </Dialog>
  );
}
