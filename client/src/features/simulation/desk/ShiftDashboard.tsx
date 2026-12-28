import type { ReactNode } from "react";
import {
  Check, Mail, MessageCircle, Package, Pause, Phone, PhoneOff, ShoppingCart, Square, Star, Store, Truck, Users, Video, Volume2, Wallet,
} from "lucide-react";
import { CASES_DATA } from "@/data/cases";
import { EMAIL_CASES } from "@/data/email-cases";
import { MESSENGER_CASES } from "@/data/messenger-cases";
import { VIDEO_CASES } from "@/data/video-cases";
import { getSignalImage } from "@/data/signal-images";
import { getStorePulse } from "@/components/metrics-panel";
import { getSimTimeFromElapsed } from "@/lib/simulation-timing";
import { BRAND_ASSETS } from "@/lib/brand-assets";
import type { ConsequenceExplanation } from "@/data/consequences";
import type { RuntimeOption } from "@shared/simulation-content";
import type { DecisionRecord } from "../../simulation-engine/SimulationProvider";
import type { RealisticMetrics } from "../../simulation-engine/simulation-types";
import { CHANNEL_LABEL, callStatus, chatLabel, deadlineView, type DeskTask, type TaskChannel } from "./desk-model";
import VideoClip from "./VideoClip";
import { clipWords, money, splitSource } from "./desk-text";
import type { TipBind } from "./Tip";

const CHANNEL_ICON = { call: Phone, mail: Mail, chat: MessageCircle, video: Video, hall: Store };

export interface SentDecision {
  task: DeskTask | null;
  text: string;
  late: boolean;
  consequences: ConsequenceExplanation[];
}

export interface DashboardProps {
  clock: string;
  remaining: string;
  share: number;
  progress: { done: number; active: number; rest: number };
  participant: string;
  status: ReactNode;
  tools: ReactNode;
  tasks: DeskTask[];
  answered: DecisionRecord[];
  filter: TaskChannel | null;
  onFilter: (channel: TaskChannel | null) => void;
  selected: DeskTask | null;
  review: DecisionRecord | null;
  onReview: (decision: DecisionRecord) => void;
  onOpen: (task: DeskTask) => void;
  onListen: (url: string) => void;
  /** muted: участник выключил звук; off: звук отключён настройками смены или это просмотр */
  listen: "on" | "muted" | "off";
  hasNext: boolean;
  sent: SentDecision | null;
  onNext: () => void;
  options: RuntimeOption[];
  picked: number;
  onPick: (index: number) => void;
  onSend: () => void;
  onLater: () => void;
  canSend: boolean;
  sendingId: string | null;
  readOnly: boolean;
  paused: boolean;
  pauseLeft: number;
  elapsed: number;
  timeLimit: number;
  metrics: RealisticMetrics;
  before: RealisticMetrics | null;
  onPause: () => void;
  onFinish: () => void;
  autoPlay: boolean;
  soundOn: boolean;
  onClipPlaying: (playing: boolean) => void;
  tip: TipBind;
}

function TaskList({ tasks, answered, filter, onFilter, selected, onOpen, review, onReview, elapsed, tip }: DashboardProps) {
  const shown = tasks.filter((task) => !filter || task.channel === filter);
  return (
    <section className="sd-panel sd-list" aria-label="Задачи">
      <h3>Откуда приходят задачи</h3>
      <div className="sd-channels">
        {(["call", "mail", "chat", "video"] as const).map((channel) => {
          const Icon = CHANNEL_ICON[channel];
          return (
            <button key={channel} type="button" className={filter === channel ? "sd-on" : ""} aria-pressed={filter === channel} onClick={() => onFilter(filter === channel ? null : channel)} {...tip(CHANNEL_LABEL[channel], "Показать только эти задачи", "side")}>
              <Icon />
              <b className="sd-n">{tasks.filter((task) => task.channel === channel).length}</b>
              <span>{CHANNEL_LABEL[channel]}</span>
            </button>
          );
        })}
      </div>
      <div className="sd-scroll">
        <h3>Ждут ответа</h3>
        {shown.length === 0 && <p className="sd-mute">Пока никто</p>}
        {shown.map((task) => {
          const Icon = task.record && task.record.outcome !== "answered" ? PhoneOff : CHANNEL_ICON[task.channel];
          const deadline = deadlineView(task.deadline, elapsed);
          const note = task.ringing ? "Звонит сейчас" : callStatus(task.record);
          return (
            <button key={task.id} type="button" className={`sd-task ${selected?.id === task.id ? "sd-on" : ""}`} onClick={() => onOpen(task)} data-testid={`desk-task-${task.channel}`} {...tip(clipWords(task.title, 110), `${task.from.replace(/\.$/, "")}. ${deadline ? `На ответ ${deadline.text}` : "Срока нет"}`, "side")}>
              <span className="sd-ic"><Icon /></span>
              <b>{clipWords(task.title, 60)}</b>
              <span className={`sd-n ${deadline?.bad ? "sd-bad" : ""} ${deadline ? "" : "sd-mute"}`}>{deadline ? deadline.text : "без срока"}</span>
              <small className={task.record?.outcome === "missed" ? "sd-bad" : ""}>
                {note ? `${note}. ` : ""}{task.channel === "hall" ? "Из зала. " : ""}{task.from}
              </small>
              {deadline && <span className={`sd-ln ${deadline.bad ? "sd-late" : ""}`}><i style={{ width: `${deadline.share}%` }} /></span>}
            </button>
          );
        })}
        {answered.length > 0 && <h3>Отвечено</h3>}
        {[...answered].reverse().map((decision, index) => (
          <button key={`${decision.caseId}-${decision.cycle}-${answered.length - index}`} type="button" className={`sd-task ${review === decision ? "sd-on" : ""}`} onClick={() => onReview(decision)}>
            <span className="sd-ic sd-ok"><Check /></span>
            <b>{clipWords(decision.caseTitle, 60)}</b>
            <span className="sd-n sd-mute">{decision.simTime}</span>
            <small>можно перечитать</small>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Кнопка под именем: рядом она сжимала длинное имя в столбик. */
function Who({ name, role, children }: { name: string; role: string; children?: ReactNode }) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ""].map((part) => part.charAt(0)).join("").toUpperCase();
  return (
    <>
      <div className="sd-row sd-person">
        <span className="sd-av">{initials}</span>
        <span className="sd-tr sd-grow"><b title={name}>{name}</b><small>{role}</small></span>
      </div>
      {children}
    </>
  );
}

function Listen({ url, onListen, state }: { url?: string | null; onListen: (url: string) => void; state: DashboardProps["listen"] }) {
  if (!url) return null;
  return (
    <button type="button" className="sd-btn sd-listen" disabled={state === "off"} onClick={() => onListen(url)} data-testid="desk-listen">
      <Volume2 />{state === "on" ? "Прослушать" : state === "muted" ? "Включить звук и прослушать" : "Звук смены выключен"}
    </button>
  );
}

function CallBanner({ task }: { task: DeskTask }) {
  const record = task.record;
  if (!record || record.outcome === "answered") return null;
  return (
    <div className={`sd-cst ${record.outcome === "message" ? "sd-msg" : ""}`} data-testid="desk-call-banner">
      <PhoneOff />
      <span>
        <b>{record.outcome === "missed" ? "Ты не взял трубку" : `Ты ответил: «${record.message}»`}</b>
        <small>{record.kind === "video" ? "Осталось видеосообщение" : "Осталось голосовое сообщение"}. Перезвонить нельзя, но решение нужно</small>
      </span>
    </div>
  );
}

function Event(props: DashboardProps & { task: DeskTask }) {
  const { task, onListen, elapsed, timeLimit } = props;
  const arrived = getSimTimeFromElapsed(task.arrivedAt, timeLimit * 60);
  const signal = task.signal;
  if (signal) {
    const caseData = CASES_DATA.find((item) => item.id === signal.caseId);
    const content = caseData?.cycles[signal.cycle - 1]?.signal.content;
    const { name, role } = splitSource(signal.source);
    return (
      <>
        <Who name={name} role={role || `${CHANNEL_LABEL[task.channel]}, пришло в ${arrived}`}>
          <Listen url={signal.audioUrl} onListen={onListen} state={props.listen} />
        </Who>
        <img className="sd-photo" src={getSignalImage(signal.type, caseData?.zones_affected || [], signal.title, undefined, signal.imageUrl || caseData?.imageUrl || null)} alt="" />
        <div className="sd-row sd-title"><h2>{signal.title}</h2><span className="sd-tag">этап {signal.cycle}{caseData ? ` из ${caseData.cycles.length}` : ""}</span></div>
        {content && <div className="sd-say sd-quote">{content}</div>}
        <p>{signal.fullSituation}</p>
        {caseData?.description && <><h3>Что известно</h3><p>{caseData.description}</p></>}
      </>
    );
  }
  if (task.source === "email") {
    const item = EMAIL_CASES.find((entry) => entry.id === task.contentId)!;
    return (
      <>
        <Who name={item.from} role={`${item.department}, пришло в ${arrived}`}><Listen url={item.audioUrl} onListen={onListen} state={props.listen} /></Who>
        <h2>{item.subject}</h2>
        <p className="sd-letter">{item.body}</p>
        {item.imageUrl && <img className="sd-photo" src={item.imageUrl} alt="Вложение к письму" />}
        {!task.deadline && <small>Письмо пришло без срока, балл за скорость не снижается</small>}
      </>
    );
  }
  if (task.source === "messenger") {
    const item = MESSENGER_CASES.find((entry) => entry.id === task.contentId)!;
    const chat = chatLabel(item.chatId, item.senderName);
    return (
      <>
        <Who name={item.senderName} role={`${item.senderRole}. ${chat}`}><Listen url={item.audioUrl} onListen={onListen} state={props.listen} /></Who>
        <div className="sd-say">
          {item.message}
          {item.imageUrl && <img className="sd-photo" src={item.imageUrl} alt="" />}
        </div>
        <small>{item.senderName}, {arrived}</small>
      </>
    );
  }
  const item = VIDEO_CASES.find((entry) => entry.id === task.contentId)!;
  return (
    <>
      <Who name={item.sender} role={item.role}>{!item.videoUrl && <Listen url={item.audioUrl} onListen={onListen} state={props.listen} />}</Who>
      {item.videoUrl ? (
        <VideoClip key={item.id} src={item.videoUrl} poster={item.imageUrl || undefined} autoPlay={props.autoPlay} frozen={props.paused} muted={!props.soundOn} onPlaying={props.onClipPlaying} />
      ) : item.imageUrl ? <img className="sd-photo" src={item.imageUrl} alt="" /> : null}
      <h2>{item.title}</h2>
      <div className="sd-say">{item.situation}</div>
    </>
  );
}

function Decision(props: DashboardProps & { task: DeskTask }) {
  const { task, options, picked, onPick, onSend, onLater, canSend, sendingId, readOnly, elapsed } = props;
  const deadline = deadlineView(task.deadline, elapsed);
  return (
    <section className="sd-panel sd-answer" aria-label="Решение">
      <div className="sd-row">
        <h2>{readOnly ? "Участник выбирает" : "Твоё решение"}</h2>
        <span className="sd-grow" />
        {deadline
          ? <span>на ответ <b className={`sd-n sd-due ${deadline.bad ? "sd-bad" : ""}`}>{deadline.text}</b></span>
          : <span className="sd-mute">без срока</span>}
      </div>
      {deadline && (
        <>
          <span className={`sd-ln ${deadline.bad ? "sd-late" : ""}`}><i style={{ width: `${deadline.share}%` }} /></span>
          <small>После срока решение ещё можно отправить, но балл снизится</small>
        </>
      )}
      <div className="sd-options">
        {options.map((option, index) => (
          <button key={option.id} type="button" className={`sd-option ${picked === index || sendingId === option.id ? "sd-on" : ""}`} disabled={readOnly || !canSend} aria-pressed={picked === index} onClick={() => onPick(index)} data-testid={`option-${index}`}>
            <s>{index + 1}</s>
            <span>
              {option.text}
              {sendingId === option.id && <b className="sd-sending" role="status">Отправляем…</b>}
            </span>
          </button>
        ))}
      </div>
      {readOnly ? <small>Просмотр: выбирает и отправляет только участник</small> : (
        <div className="sd-row sd-actions">
          <button type="button" className="sd-btn" onClick={onLater} {...props.tip("Отложить", "Задача останется в списке слева. Срок при этом идёт")}>Отложить</button>
          <small>срок идёт</small>
          <span className="sd-grow" />
          <small className="sd-keys">1–5, Enter</small>
          <button type="button" className="sd-btn sd-primary" disabled={picked < 0 || !canSend} onClick={onSend} data-testid="desk-send">Отправить решение</button>
        </div>
      )}
    </section>
  );
}

function Sent({ sent, onNext, hasNext, readOnly }: DashboardProps & { sent: SentDecision }) {
  return (
    <section className={`sd-panel sd-answer ${sent.task ? "" : "sd-wide"}`} aria-label="Решение отправлено" data-testid="desk-sent">
      <div className="sd-row"><Check className="sd-ok" /><h2>Решение отправлено</h2></div>
      <div className="sd-say">{sent.text}</div>
      <div className="sd-scroll">
        {sent.consequences.length ? (
          <>
            <h3>Что изменилось в магазине</h3>
            {sent.consequences.map((item, index) => (
              <div key={index} className="sd-change">
                <span className="sd-row"><b>{item.metric}</b><span className="sd-grow" /><b className={`sd-n ${item.direction === "up" ? "sd-ok" : item.direction === "down" ? "sd-bad" : ""}`}>{money(item.displayValue)}</b></span>
                <small>{item.explanation}</small>
              </div>
            ))}
          </>
        ) : <p>Решение записано. Показатели магазина оно не меняет.</p>}
        {sent.late && <p className="sd-warn">Ответ ушёл после срока, балл будет ниже.</p>}
      </div>
      <div className="sd-row">
        <small>Время смены идёт</small>
        <span className="sd-grow" />
        <button type="button" className="sd-btn sd-primary" disabled={readOnly} onClick={onNext} data-testid="desk-next">
          {hasNext ? "К следующему" : "Готово"}
        </button>
      </div>
    </section>
  );
}

function Metrics({ metrics: m, before }: { metrics: RealisticMetrics; before: RealisticMetrics | null }) {
  const level = (good: boolean, fair: boolean) => (good ? 0 : fair ? 1 : 2);
  const comma = (value: number, digits: number) => value.toFixed(digits).replace(".", ",");
  const revenue = (value: number) => (value >= 1000 ? `${comma(value / 1000, 2)} млн ₽` : `${value} тыс. ₽`);
  const rows: Array<[typeof Star, string, string, keyof RealisticMetrics, (v: number) => string, number]> = [
    [ShoppingCart, "Торговый зал", "конверсия", "conversion", (v) => `${v}%`, level(m.conversion >= 55, m.conversion >= 40)],
    [Star, "Клиенты", "оценка из 5", "nps", (v) => comma(v, 2), level(m.nps >= 4.2, m.nps >= 3.4)],
    [Truck, "Выдача", "ожидание", "pickupSpeed", (v) => `${v} мин`, level(m.pickupSpeed <= 10, m.pickupSpeed <= 18)],
    [Package, "Склад", "загрузка", "warehouseLoad", (v) => `${v}%`, level(m.warehouseLoad <= 55, m.warehouseLoad <= 72)],
    [Users, "Команда", "настрой из 10", "teamMorale", (v) => comma(v, 1), level(m.teamMorale >= 7, m.teamMorale >= 4)],
    [Wallet, "Финансы", "выручка", "dailyRevenue", revenue, level(m.dailyRevenue >= 2200, m.dailyRevenue >= 1500)],
  ];
  const tone = ["sd-ok", "sd-warn", "sd-bad"];
  const pulse = getStorePulse(m);
  return (
    <section className="sd-panel sd-metrics" aria-label="Показатели" data-testid="desk-metrics">
      <h2>Показатели</h2>
      <div className="sd-row">
        <small>Пульс смены</small>
        <span className="sd-ln sd-grow"><i style={{ width: `${Math.max(0, Math.min(100, pulse))}%` }} /></span>
        <b className="sd-n">{pulse}%</b>
      </div>
      {rows.map(([Icon, name, hint, key, format, risk]) => {
        const changed = before != null && before[key] !== m[key];
        return (
          <div key={key} className={`sd-zone ${changed ? "sd-changed" : ""}`}>
            <Icon />
            <b>{name}</b>
            <span className="sd-v sd-n">{format(m[key])}</span>
            <small>{hint}</small>
            <small className={tone[risk]}>{changed ? `было ${format(before[key])}` : ["штатно", "внимание", "риск"][risk]}</small>
          </div>
        );
      })}
      <span className="sd-grow" />
      <div className="sd-row sd-bottom">
        <span className="sd-tr"><small>Покупатели в зале</small><b className="sd-n">{m.customersInStore}</b></span>
        <span className="sd-grow" />
        <span className="sd-tr sd-end"><small>Средний чек</small><b className="sd-n">{m.avgCheck.toLocaleString("ru-RU")} ₽</b></span>
      </div>
    </section>
  );
}

export default function ShiftDashboard(props: DashboardProps) {
  const { selected, sent, review, tip, progress } = props;
  return (
    <div className="sd-dash" data-testid="desk-dashboard">
      <header className="sd-top">
        <div className="sd-clock sd-n">{props.clock}</div>
        <div className="sd-day">
          <div className="sd-row">
            <span><b className="sd-n">{props.remaining}</b> до конца смены</span>
            <span className="sd-grow" />
            <span className="sd-mute">Пройдено <b className="sd-n">{progress.done}</b>, в работе <b className="sd-n">{progress.active}</b>, впереди <b className="sd-n">{progress.rest}</b></span>
          </div>
          <span className="sd-ln"><i style={{ width: `${props.share}%` }} /></span>
        </div>
        {props.participant && <span className="sd-name">{props.participant}</span>}
        {props.status}
        {props.tools}
        {!props.readOnly && (
          <>
            <button type="button" className="sd-btn" onClick={props.onPause} data-testid="button-pause" {...tip("Пауза", `Осталось ${props.pauseLeft} из 5. Вместе не больше 30 минут, паузы видны в отчёте`)}><Pause />Пауза</button>
            <button type="button" className="sd-btn sd-danger" onClick={props.onFinish} data-testid="button-end" {...tip("Завершить раньше", "Спросим ещё раз. Итог посчитаем по принятым решениям")}><Square />Завершить</button>
          </>
        )}
      </header>
      <main className="sd-work">
        <TaskList {...props} />
        {sent ? (
          <>
            {/* Задачи под рукой нет после перезагрузки и у оценщика: тогда только итог решения. */}
            {sent.task && <section className="sd-panel sd-event"><Event {...props} task={sent.task} autoPlay={false} /></section>}
            <Sent {...props} sent={sent} />
          </>
        ) : review ? (
          <section className="sd-panel sd-wide" aria-label="Отвеченная задача">
            <h2>{review.caseTitle}</h2>
            <small>Ответ отправлен в {review.simTime}. Можно перечитать, изменить нельзя</small>
            <div className="sd-say">{review.optionText}</div>
          </section>
        ) : selected ? (
          <>
            <section className="sd-panel sd-event">
              <CallBanner task={selected} />
              <Event {...props} task={selected} />
            </section>
            <Decision {...props} task={selected} />
          </>
        ) : (
          <section className="sd-panel sd-wide sd-empty">
            <img src={BRAND_ASSETS.heroes.alienObserve} alt="" />
            <h2>{props.tasks.length ? "Выбери задачу слева" : progress.done ? "Новых событий нет" : "Смена началась"}</h2>
            <p className="sd-mute">
              {props.tasks.length
                ? "Звонки сами не включаются. Пропущенные остаются в списке, на них тоже нужно ответить"
                : "Письма, звонки, чат и видео придут сюда со звуком. Что происходит в зале, видно на первом мониторе"}
            </p>
          </section>
        )}
        <Metrics metrics={props.metrics} before={props.before} />
      </main>
    </div>
  );
}
