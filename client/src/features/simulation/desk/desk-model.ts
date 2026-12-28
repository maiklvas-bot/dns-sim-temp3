/** Что лежит на дашборде: задачи из состояния движка, их подписи и раскладка мониторов. */
import { CASES_DATA } from "@/data/cases";
import { EMAIL_CASES } from "@/data/email-cases";
import { CHATS, MESSENGER_CASES } from "@/data/messenger-cases";
import { VIDEO_CASES } from "@/data/video-cases";
import { formatDuration, type ScenarioDeadline } from "@/lib/simulation-timing";
import type { RuntimeOption } from "@shared/simulation-content";
import type { ActiveSignal, SimulationState } from "../../simulation-engine/SimulationProvider";
import type { CallRecord } from "../../simulation-engine/simulation-types";
import { listCalls, mainCallKey, videoCallKey } from "./call-controller";

export type TaskChannel = "call" | "mail" | "chat" | "video" | "hall";

export interface DeskTask {
  /** main:<id сигнала> или <канал>:<id> */
  id: string;
  source: "main" | "email" | "messenger" | "video";
  channel: TaskChannel;
  contentId: string;
  title: string;
  from: string;
  arrivedAt: number;
  deadline: ScenarioDeadline | null;
  options: RuntimeOption[];
  cycle: number;
  signal?: ActiveSignal;
  callKey?: string;
  record?: CallRecord;
  ringing?: boolean;
}

export const CHANNEL_LABEL: Record<TaskChannel, string> = {
  call: "Звонки", mail: "Почта", chat: "ТёркоГрамм", video: "Видео", hall: "Из зала",
};

/** Название личного чата повторяет имя отправителя: вместо повтора пишем, что он личный. */
export function chatLabel(chatId: string, sender: string) {
  const name = CHATS.find((entry) => entry.id === chatId)?.name || "Чат";
  return name === sender ? "личный чат" : name;
}

const mainChannel = (type: ActiveSignal["type"]): TaskChannel =>
  type === "call" ? "call" : type === "email" ? "mail" : type === "message" ? "chat" : "hall";

/**
 * Задачи, ждущие ответа. Вызов, который ещё стоит в очереди на звонок, не показывается:
 * он появится, когда зазвонит.
 */
export function buildTasks(state: SimulationState, ringingKey: string | null, readOnly: boolean): DeskTask[] {
  const log = new Map((state.callLog ?? []).map((item) => [item.key, item]));
  const queued = new Set(readOnly ? [] : listCalls(state).map((call) => call.key).filter((key) => key !== ringingKey));
  const call = (key: string) => ({ callKey: key, record: log.get(key), ringing: key === ringingKey });

  const main: DeskTask[] = state.activeSignals.filter((s) => !s.isExpired).map((s) => ({
    id: `main:${s.id}`, source: "main", channel: mainChannel(s.type), contentId: s.id,
    title: s.title, from: s.source, arrivedAt: s.arrivedAt, deadline: s.deadline,
    options: s.options, cycle: s.cycle, signal: s,
    ...(s.type === "call" ? call(mainCallKey(s)) : {}),
  }));

  const emails: DeskTask[] = state.arrivedEmailIds.flatMap((id) => {
    const item = EMAIL_CASES.find((entry) => entry.id === id);
    if (!item || state.answeredEmailIds.includes(id)) return [];
    return [{
      id: `email:${id}`, source: "email" as const, channel: "mail" as const, contentId: id, title: item.subject,
      from: item.from, arrivedAt: state.emailSignalMeta[id]?.arrivedAt ?? 0,
      deadline: state.emailSignalMeta[id]?.deadline ?? null, options: item.options, cycle: 1,
    }];
  });
  const chats: DeskTask[] = state.arrivedMessengerIds.flatMap((id) => {
    const item = MESSENGER_CASES.find((entry) => entry.id === id);
    if (!item || state.answeredMessengerIds.includes(id)) return [];
    const chat = chatLabel(item.chatId, item.senderName);
    return [{
      id: `messenger:${id}`, source: "messenger" as const, channel: "chat" as const, contentId: id,
      title: item.message, from: `${item.senderName}, ${chat}`, arrivedAt: state.messengerSignalMeta[id]?.arrivedAt ?? 0,
      deadline: state.messengerSignalMeta[id]?.deadline ?? null, options: item.options, cycle: 1,
    }];
  });
  const videos: DeskTask[] = state.arrivedVideoIds.flatMap((id) => {
    const item = VIDEO_CASES.find((entry) => entry.id === id);
    if (!item || state.answeredVideoIds.includes(id)) return [];
    return [{
      id: `video:${id}`, source: "video" as const, channel: "video" as const, contentId: id, title: item.title,
      from: `${item.sender}, ${item.role}`, arrivedAt: state.videoSignalMeta[id]?.arrivedAt ?? 0,
      deadline: state.videoSignalMeta[id]?.deadline ?? null, options: item.options, cycle: 1,
      ...call(videoCallKey(id)),
    }];
  });

  return [...main, ...emails, ...chats, ...videos]
    .filter((task) => !task.callKey || !queued.has(task.callKey))
    .sort((a, b) => a.arrivedAt - b.arrivedAt || a.id.localeCompare(b.id));
}

/** Кто звонит: имя и должность для карточки вызова и итога смены. */
export function caller(record: { caseId?: string; cycle?: number; contentId?: string }) {
  // У вызова движка contentId — это id сигнала, поэтому сначала кейс.
  if (!record.caseId && record.contentId) {
    const video = VIDEO_CASES.find((item) => item.id === record.contentId);
    return { name: video?.sender || "Видеообращение", role: video?.role || "" };
  }
  const caseData = CASES_DATA.find((item) => item.id === record.caseId);
  const source = caseData?.cycles[(record.cycle || 1) - 1]?.source || caseData?.trigger.source || "Звонок";
  const [name, ...rest] = source.split(",");
  return { name: name.trim(), role: rest.join(",").trim() };
}

export function callStatus(record: CallRecord | undefined) {
  if (!record) return "";
  return record.outcome === "missed" ? "Пропущенный" : record.outcome === "message" ? `Ты ответил: «${record.message}»` : "";
}

export function deadlineView(deadline: ScenarioDeadline | null, elapsed: number) {
  if (!deadline) return null;
  const left = deadline.dueAtElapsed - elapsed;
  return {
    text: left > 0 ? formatDuration(left) : "срок вышел",
    share: Math.max(0, Math.min(100, (left / deadline.totalSeconds) * 100)),
    bad: left <= Math.min(60, deadline.totalSeconds / 4),
  };
}

export function mentionsQueue(text: string) {
  return /очеред|касс/i.test(text);
}

/** Перед этим нажатием паузы движок завершит смену: лимит 5 раз и 30 минут. */
export function pauseWouldEndShift(state: Pick<SimulationState, "isPaused" | "pauses">) {
  const total = state.pauses.reduce((sum, p) => sum + Math.max(0, p.durationSeconds || 0), 0);
  return !state.isPaused && (state.pauses.length >= 5 || total >= 30 * 60);
}

export type Front = 0 | 1 | 2;
type Box = { x: number; y: number; scale: number };
type Cap = { x: number; y: number; width: number; height: number };

/** Раскладка как в принятом образце: общий стол или один монитор впереди, второй колонкой. */
export function deskLayout(width: number, height: number, front: Front, barWidth: number, barHeight: number) {
  const monitors = {} as Record<1 | 2, Box>;
  const caps = {} as Record<1 | 2, Cap>;
  let bar: { x: number; y: number };
  if (!front) {
    const cap = width < 1200 ? 44 : 54;
    const scale = Math.min((width - 14) / 3890, (height - cap - 20 - Math.max(100, width * 0.12)) / 1104);
    const w = 1944 * scale;
    const x = (width - 2 * w - 2) / 2;
    const y = Math.max(cap + 18, (height - width * 0.15 - 1104 * scale) * 0.6 + 20);
    monitors[1] = { x, y, scale };
    monitors[2] = { x: x + w + 2, y, scale };
    for (const n of [1, 2] as const) caps[n] = { x: monitors[n].x + 4, y: y - cap - 10, width: w - 8, height: cap };
    bar = { x: (width - barWidth) / 2, y: height - barHeight - 12 };
  } else {
    const side = Math.max(176, width * 0.115);
    const scale = Math.min((height - 12) / 1104, (width - side - 18) / 1944);
    const w = 1944 * scale;
    const rest = Math.min(width - w - 18, 460);
    const x = (width - w - rest - 6) / 2;
    const y = (height - 1104 * scale) / 2;
    const small = (rest - 6) / 1944;
    const frontX = front === 1 ? x : x + rest + 6;
    const sideX = front === 1 ? x + w + 6 : x;
    const barY = height - barHeight - 10;
    const sideY = barY - 1104 * small - 16 - 150 * small;
    const cap = rest < 230 ? 112 : 96;
    const other = front === 1 ? 2 : 1;
    monitors[front] = { x: frontX, y, scale };
    monitors[other] = { x: sideX + 3, y: sideY, scale: small };
    caps[other] = { x: sideX + 5, y: Math.max(8, sideY - cap - 14), width: rest - 10, height: cap };
    caps[front] = { x: frontX + 20, y: y + 20, width: w - 40, height: cap };
    bar = { x: sideX + (rest - barWidth) / 2, y: barY };
  }
  return { monitors, caps, bar };
}
