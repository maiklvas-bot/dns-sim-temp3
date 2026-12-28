import { useEffect, useRef, useState, type ReactNode } from "react";
import MonitorIcon from "./MonitorIcon";
import type { CallRecord } from "../../simulation-engine/simulation-types";
import type { PauseRecord } from "../../simulation-engine/SimulationProvider";
import { caller } from "./desk-model";
import { MAX_PAUSES, MAX_PAUSE_SECONDS, pausedSeconds, pauseWouldEndShift } from "./desk-text";
import type { HallReport } from "./hall-report";

/** Поверх окна остаются звонок и строка о связи: фокус ходит и по ним. */
const OUTSIDE = ".sd-call, [data-testid=link-problem]";

function Dialog({ label, className = "", onEscape, children }: { label: string; className?: string; onEscape?: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    const focusable = () => [ref.current, ...Array.from(document.querySelectorAll<HTMLElement>(OUTSIDE))].flatMap((root) =>
      root ? Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex="0"]')) : []);
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        escape.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const list = focusable();
      if (!list.length) return;
      event.preventDefault();
      const at = list.indexOf(document.activeElement as HTMLElement);
      list[at < 0 ? 0 : (at + (event.shiftKey ? -1 : 1) + list.length) % list.length].focus();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  // Кнопка бывает недоступна в первый миг (зал грузится, ответ уходит): фокус ставим, когда она оживёт.
  // У звонка и строки о связи фокус не забираем.
  useEffect(() => {
    const active = document.activeElement;
    if (ref.current?.contains(active) || active?.closest(OUTSIDE)) return;
    ref.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
  });
  return (
    <div className="sd-veil">
      <div ref={ref} className={`sd-dialog sd-glass ${className}`} role="dialog" aria-modal="true" aria-label={label}>
        <h1>{label}</h1>
        {children}
      </div>
    </div>
  );
}

/** Часы смены уже идут: зал ждём не дольше этого, дальше он догружается на первом мониторе. */
const HALL_WAIT_MS = 5000;

export function StartDialog({ progress, onStart }: { progress: number; onStart: (sound: boolean) => void }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), HALL_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const ready = progress >= 1 || late;
  return (
    <Dialog label="Два монитора, одна смена">
      <ul>
        <li><MonitorIcon n={1} /><span><b>Магазин.</b> Зал, отделы и люди. Сюда подходят лично: сотрудники и покупатели.</span></li>
        <li><MonitorIcon n={2} /><span><b>Дашборд.</b> Письма, звонки, чат и видео. Здесь принимаешь решения и видишь показатели.</span></li>
        <li><s /><span><b>Красная тень</b> вокруг монитора: там ждут твоего решения. Нажми на монитор, и он выйдет вперёд.</span></li>
      </ul>
      <p>Часы смены уже идут, срок ответа считается с прихода задачи.</p>
      {late && progress < 1 && <p>Зал ещё загружается ({Math.round(progress * 100)}%): можно начинать с дашборда.</p>}
      <div className="sd-row">
        <button type="button" className="sd-btn sd-primary" disabled={!ready} onClick={() => onStart(true)} data-testid="desk-start">
          {ready ? "К работе" : `Загружаю зал, ${Math.round(progress * 100)}%`}
        </button>
        <button type="button" className="sd-btn" disabled={!ready} onClick={() => onStart(false)}>Без звука</button>
      </div>
    </Dialog>
  );
}

/** За сколько секунд до предела начинаем предупреждать. */
const PAUSE_WARN_SECONDS = 5 * 60;
const minutes = (seconds: number) => `${Math.floor(seconds / 60)} мин ${seconds % 60} сек`;

export function PauseDialog({ pauses, simTime, readOnly, onResume }: {
  pauses: PauseRecord[];
  simTime: string;
  readOnly: boolean;
  onResume: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const total = pausedSeconds(pauses, Math.max(now, Date.now()));
  const over = pauseWouldEndShift({ isPaused: true, pauses }, Math.max(now, Date.now()));
  const left = MAX_PAUSE_SECONDS - total;
  return (
    <Dialog label="Смена на паузе" onEscape={readOnly || over ? undefined : onResume}>
      <p>Часы стоят на обоих мониторах, сроки ответов тоже. Пауза и её длительность попадут в отчёт.</p>
      <p className="sd-n">
        Точка паузы {simTime}. Пауз: {pauses.length} из {MAX_PAUSES}. Вместе: {minutes(total)} из {MAX_PAUSE_SECONDS / 60} мин.
      </p>
      {over
        ? <p className="sd-bad" role="alert">Предел пауз превышен: при продолжении смена завершится.</p>
        : left <= PAUSE_WARN_SECONDS && <p className="sd-warn" role="alert">До предела пауз {minutes(left)}. Дольше — смена завершится.</p>}
      <div className="sd-row">
        <button type="button" className="sd-btn sd-primary" disabled={readOnly} onClick={onResume} data-testid="desk-resume">
          {readOnly ? "Ожидание участника" : over ? "Завершить смену" : "Продолжить смену"}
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
    <Dialog label={kind === "pause" ? "Эта пауза завершит смену" : "Завершить смену?"} onEscape={onCancel}>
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

const AUTO_RESULTS_SECONDS = 60;

export function EndDialog({ done, total, report, calls, notice, saving, onResults }: {
  done: number;
  total: number;
  report: HallReport;
  calls: CallRecord[];
  notice?: string;
  saving: boolean;
  onResults: () => void;
}) {
  const [left, setLeft] = useState(AUTO_RESULTS_SECONDS);
  const go = useRef(onResults);
  go.current = onResults;
  // Результат уходит на сервер сам; здесь только переход, если кнопку не нажали.
  useEffect(() => {
    if (saving) return;
    const timer = window.setInterval(() => setLeft((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [saving]);
  useEffect(() => {
    if (left === 0 && !saving) go.current();
  }, [left, saving]);

  return (
    <Dialog label="Смена окончена" className="sd-summary">
      {notice && <p>{notice}</p>}
      <div className="sd-nums">
        <span><b className="sd-n">{done} из {total}</b><small>решено задач</small></span>
        <span><b className="sd-n">{report.bought}</b><small>покупок в зале</small></span>
        <span><b className="sd-n">{report.left}</b><small>ушли без помощи</small></span>
      </div>
      {/* Шапка с числами и кнопка стоят на месте, прокручиваются только списки. */}
      <div className="sd-lists" tabIndex={0} role="group" aria-label="Звонки и личные обращения">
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
      {report.log.length > 0 && (
        <div className="sd-calls" data-testid="desk-personal">
          <h3>Личные обращения</h3>
          <small>На оценку не влияет</small>
          {report.log.map((entry, index) => (
            <div key={index}>
              <span className="sd-n">{entry.time}</span>
              <span>
                <b>{entry.who}: «{entry.said}»</b>
                <small>Ты: {entry.answer}. {entry.result}</small>
              </span>
            </div>
          ))}
        </div>
      )}
      </div>
      <div className="sd-row">
        <button type="button" className="sd-btn sd-primary" disabled={saving} onClick={onResults} data-testid="desk-results">
          {saving ? "Отправляем ответ…" : "К итогу смены"}
        </button>
        {!saving && <small className="sd-n">Открою сам через {left} с</small>}
      </div>
    </Dialog>
  );
}
