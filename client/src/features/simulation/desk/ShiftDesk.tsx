import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Maximize, Pause, Volume2, VolumeX } from "lucide-react";
import MonitorIcon from "./MonitorIcon";
import "@/styles/shift-desk.css";
import { getSimulationProgressSummary, useSimulation } from "@/context/SimulationContext";
import { holdVoice, isVoicePlaying, playAudioFile, playAudioImmediate, primeAudioPlayback, resolveChannelSoundSource, setAudioMuted, stopCurrentAudio } from "@/data/audio-map";
import { formatDuration } from "@/lib/simulation-timing";
import { getSimulationSettingsSnapshot } from "@/lib/runtime-content";
import type { SimulationRuntimeSettings } from "@shared/simulation-content";
import { CASES_DATA } from "@/data/cases";
import { orderOptionsForShift } from "../../simulation-engine/scheduling/case-scheduler";
import { getSimulationTickStep } from "../../simulation-engine/timers/timer-utils";
import type { DecisionRecord } from "../../simulation-engine/SimulationProvider";
import type { RealisticMetrics } from "../../simulation-engine/simulation-types";
import {
  callRecord, closeCall, emptyController, listCalls, stepCalls, type PendingCall,
} from "./call-controller";
import { buildTasks, deadlineView, deskLayout, type DeskTask, type Front, type TaskChannel } from "./desk-model";
import { clipWords, hallMarkZone, mentionsQueue, mentionsSecondCash, pauseStopNotice, pauseWouldEndShift, splitSource } from "./desk-text";
import { useHall } from "./use-hall";
import { createRinger } from "./call-sound";
import CallCard from "./CallCard";
import { EndDialog, FinishDialog, PauseDialog, StartDialog } from "./Dialogs";
import ShiftDashboard, { type SentDecision } from "./ShiftDashboard";
import { useTip } from "./Tip";

const SEEN_KEY = "dns-desk-started";
/** О ком из пришедших уже был звук: после перезагрузки не повторяется. */
const HEARD_KEY = "dns-desk-heard";

interface Hot { id: string; label: string; urgent: boolean }

function useViewport() {
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    const update = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

/** Звонки по очереди: 10 настоящих секунд на каждый, на паузе часы стоят. */
function useCalls(hallLabels: () => string[]) {
  const { state, dispatch, isReadOnly } = useSimulation();
  const [view, setView] = useState<{ call: PendingCall | null; leftMs: number }>({ call: null, leftMs: 0 });
  const controller = useRef(emptyController());
  const latest = useRef({ state, isReadOnly, hallLabels });
  latest.current = { state, isReadOnly, hallLabels };
  const hallAtRing = useRef<Record<string, string[]>>({});
  const run = useRef(state.runKey);
  const last = useRef(performance.now());

  const step = () => {
    const { state, isReadOnly, hallLabels } = latest.current;
    const now = performance.now();
    const dtMs = now - last.current;
    last.current = now;
    if (run.current !== state.runKey) {
      run.current = state.runKey;
      controller.current = emptyController();
    }
    const result = stepCalls(controller.current, state.isCompleted ? [] : listCalls(state), {
      dtMs,
      frozen: state.isPaused || !state.isRunning,
      elapsedSeconds: state.elapsedSeconds,
      tickSeconds: getSimulationTickStep(state.speedMultiplier),
      readOnly: isReadOnly,
    });
    controller.current = result.state;
    for (const { call, leftMs } of result.missed) {
      dispatch({
        type: "LOG_CALL",
        payload: callRecord(call, "missed", {
          leftMs, simTime: state.simDateTime, elapsedSeconds: state.elapsedSeconds, hall: hallAtRing.current[call.key] ?? [],
        }),
      });
    }
    const call = result.ringing;
    if (call && !hallAtRing.current[call.key]) hallAtRing.current[call.key] = hallLabels();
    const leftMs = call ? result.state.leftMs[call.key] : 0;
    setView((current) => (current.call?.key === call?.key && current.leftMs === leftMs ? current : { call, leftMs }));
  };

  useEffect(() => {
    const timer = window.setInterval(step, 100);
    return () => window.clearInterval(timer);
  }, []);
  // Пауза, новый вызов и ответ видны сразу, не дожидаясь такта.
  useEffect(step, [state.activeSignals, state.arrivedVideoIds, state.isPaused, state.isCompleted, state.runKey]);

  /** Записать исход звонка, который идёт сейчас. */
  const finish = (outcome: "answered" | "message", message?: string) => {
    const { call, leftMs } = view;
    if (!call || controller.current.done[call.key] || state.isPaused || isReadOnly) return null;
    controller.current = closeCall(controller.current, call.key);
    dispatch({
      type: "LOG_CALL",
      payload: callRecord(call, outcome, {
        leftMs, message, simTime: state.simDateTime, elapsedSeconds: state.elapsedSeconds, hall: hallAtRing.current[call.key] ?? [],
      }),
    });
    setView({ call: null, leftMs: 0 });
    return call;
  };

  return { ...view, finish };
}

export default function ShiftDesk({ theme, status, tools, onResults }: {
  theme: "dark" | "light";
  status: ReactNode;
  tools: ReactNode;
  onResults: () => void;
}) {
  const { state, dispatch, isReadOnly, submitDecision, canDecide, setDeskView } = useSimulation();
  const size = useViewport();
  const tip = useTip();
  const [front, setFront] = useState<Front>(isReadOnly ? 2 : 0);
  const [sound, setSound] = useState(true);
  const [picked, setPicked] = useState(-1);
  const [filter, setFilter] = useState<TaskChannel | null>(null);
  const [confirm, setConfirm] = useState<"finish" | "pause" | null>(null);
  const [review, setReview] = useState<DecisionRecord | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);
  const [clipPlaying, setClipPlaying] = useState(false);
  const [started, setStarted] = useState(() => window.sessionStorage.getItem(SEEN_KEY) === state.runKey);
  const panelId = state.actionPanelSource
    ? `${state.actionPanelSource === "main_case" ? "main" : state.actionPanelSource}:${state.actionPanelContentId}`
    : null;
  const [own, setOwn] = useState<string | null>(panelId);
  const sentRef = useRef<{ task: DeskTask; late: boolean; before: RealisticMetrics } | null>(null);
  const hallRef = useRef<HTMLDivElement>(null);
  const openFromHall = useRef<(id: string) => void>(() => undefined);
  const hall = useHall(hallRef, {
    run: state.runKey,
    seed: String(state.sessionId || state.runKey),
    readOnly: isReadOnly,
    onOpen: (id) => openFromHall.current(id),
  });
  const scene = hall.hall?.scene ?? null;
  const calls = useCalls(() => scene?.hot().labels ?? []);

  useLayoutEffect(() => {
    setDeskView(true);
    return () => setDeskView(false);
  }, [setDeskView]);

  const tasks = buildTasks(state, calls.call?.key ?? null, isReadOnly);
  const selectedId = isReadOnly ? panelId : own;
  const selected = tasks.find((task) => task.id === selectedId && !task.ringing) ?? null;
  const sending = state.pendingDecision?.body.optionId ?? null;
  const sent: SentDecision | null = state.showConsequence
    ? {
        task: sentRef.current?.task ?? null,
        text: state.lastOptionText,
        late: sentRef.current?.late ?? false,
        consequences: state.lastConsequences,
      }
    : null;
  const options = selected
    ? orderOptionsForShift(selected.options, state.sessionId, selected.signal?.caseId ?? selected.contentId, selected.cycle)
    : [];
  const progress = getSimulationProgressSummary(state);
  const paused = state.isPaused && !state.isCompleted;
  const running = state.isRunning && !state.isCompleted;
  const soundOn = sound && state.enabledChannels.audio && !isReadOnly;

  /** Открыть задачу. withSound: участник только что ответил на вызов или выслушал человека. */
  const open = (task: DeskTask, withSound = false) => {
    if (task.ringing) return answer();
    setReview(null);
    setPicked(-1);
    if (isReadOnly) return;
    if (state.showConsequence) dispatch({ type: "DISMISS_CONSEQUENCE" });
    setAutoPlay(withSound);
    setOwn(task.id);
    if (task.source === "main") dispatch({ type: "SELECT_SIGNAL", payload: task.contentId, silent: !withSound });
    else if (task.source === "email") dispatch({ type: "OPEN_EMAIL", payload: task.contentId });
    else if (task.source === "messenger") dispatch({ type: "OPEN_MESSENGER", payload: task.contentId });
    else dispatch({ type: "OPEN_VIDEO", payload: task.contentId });
  };

  const answer = () => {
    const call = calls.finish("answered");
    if (!call) return;
    setReview(null);
    setPicked(-1);
    if (state.showConsequence) dispatch({ type: "DISMISS_CONSEQUENCE" });
    setAutoPlay(true);
    setFront(2);
    setOwn(`${call.source}:${call.contentId}`);
    if (call.source === "main") dispatch({ type: "SELECT_SIGNAL", payload: call.contentId });
    else dispatch({ type: "OPEN_VIDEO", payload: call.contentId });
  };

  const later = () => {
    setOwn(null);
    setPicked(-1);
    dispatch({ type: "CLEAR_ACTION_PANEL" });
  };

  const send = () => {
    const option = options[picked];
    if (!selected || !option || !canDecide || isReadOnly || state.isPaused || state.isCompleted) return;
    sentRef.current = {
      task: selected,
      late: Boolean(selected.deadline && state.elapsedSeconds > selected.deadline.dueAtElapsed),
      before: state.metrics,
    };
    submitDecision({
      sourceType: selected.source === "main" ? "main_case" : selected.source,
      contentId: selected.signal?.caseId ?? selected.contentId,
      option,
      signal: selected.signal,
    });
  };


  const togglePause = () => {
    if (!state.isPaused && pauseWouldEndShift(state)) return setConfirm("pause");
    dispatch({ type: "TOGGLE_PAUSE" });
  };

  // ─── Звук ───
  useEffect(() => {
    setAudioMuted(!sound);
    return () => setAudioMuted(false);
  }, [sound]);
  useEffect(() => (paused ? holdVoice() : undefined), [paused]);
  const ringer = useRef(createRinger());
  useEffect(() => {
    ringer.current.sync(calls.call?.kind ?? null, soundOn && running && !paused && !clipPlaying);
  }, [calls.call, calls.leftMs, soundOn, running, paused, clipPlaying]);
  useEffect(() => () => {
    ringer.current.stop();
    stopCurrentAudio();
  }, []);

  // ─── Зал ───
  openFromHall.current = (id) => {
    const task = tasks.find((item) => item.id === `main:${id}`);
    if (!task || isReadOnly || state.isPaused) return;
    setFront(2);
    open(task, true);
  };

  // Высота панели кнопок меряется: от неё зависит место малого монитора.
  const barRef = useRef<HTMLDivElement>(null);
  const [barSize, setBarSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (bar && (bar.offsetWidth !== barSize.width || bar.offsetHeight !== barSize.height)) {
      setBarSize({ width: bar.offsetWidth, height: bar.offsetHeight });
    }
  });
  const layout = deskLayout(size.width, size.height, front, barSize.width, barSize.height);

  useEffect(() => {
    if (!hall.hall) return;
    const { scene, module } = hall.hall;
    scene.update({
      elapsed: state.elapsedSeconds,
      running: running && !paused,
      clock: state.simDateTime,
      day: module.daypartOf(state.simDateTime),
      customersTarget: module.crowdTarget(state.metrics.customersInStore),
      busy: Boolean(calls.call) || clipPlaying || isVoicePlaying(),
      sound: soundOn,
      theme,
      scale: layout.monitors[1].scale,
      back: front === 2,
      left: state.timeRemaining,
      total: state.timeLimit * 60,
    });
    hall.keep();
  }, [hall.hall, state.elapsedSeconds, running, paused, state.simDateTime, state.metrics.customersInStore, calls.call, clipPlaying, soundOn, theme, layout.monitors[1].scale, front]);

  // Кто ждёт в зале и какие метки висят: пока задачу не открыли, о ней говорит только магазин.
  const heard = useRef(new Set<string>());
  const inHall = useRef(new Map<string, "visitor" | "mark">());
  useEffect(() => {
    inHall.current = new Map();
  }, [scene]);
  useEffect(() => {
    if (!scene) return;
    const now = new Map<string, "visitor" | "mark">();
    for (const signal of state.activeSignals) {
      if (signal.isExpired) continue;
      if (!heard.current.has(signal.id)) {
        heard.current.add(signal.id);
        if (mentionsQueue(`${signal.title} ${signal.fullSituation} ${signal.preview}`)) scene.surge(8);
      }
      if (signal.isAcknowledged || !hall.ready) continue;
      const zone = hallMarkZone(CASES_DATA.find((item) => item.id === signal.caseId)?.zones_affected);
      if (signal.type === "visitor") {
        now.set(signal.id, "visitor");
        const { name, role } = splitSource(signal.source);
        scene.visitor({ id: signal.id, name, role, text: signal.preview, zone });
      } else if (signal.type === "zone_signal" && zone) {
        now.set(signal.id, "mark");
        scene.mark(signal.id, zone, clipWords(signal.title, 48));
      }
    }
    inHall.current.forEach((kind, id) => {
      if (now.has(id)) return;
      if (kind === "visitor") scene.visitorDone(id);
      else scene.unmark(id);
    });
    inHall.current = now;
  }, [scene, hall.ready, state.activeSignals]);

  // Пришедший человек слышен один раз: сигнал и шаги, не поверх звонка, ролика и речи.
  useEffect(() => {
    if (!soundOn || !running || paused || !started || calls.call || clipPlaying || isVoicePlaying()) return;
    const stored = JSON.parse(window.sessionStorage.getItem(HEARD_KEY) || "{}");
    const done: string[] = stored.run === state.runKey ? stored.ids : [];
    const came = state.activeSignals.filter((s) => s.type === "visitor" && !s.isExpired && !s.isAcknowledged && !done.includes(s.id));
    if (!came.length) return;
    const settings = getSimulationSettingsSnapshot<SimulationRuntimeSettings>();
    playAudioFile(resolveChannelSoundSource(settings?.messengerSoundAssetId, "messenger"), 0.55);
    scene?.steps();
    window.sessionStorage.setItem(HEARD_KEY, JSON.stringify({ run: state.runKey, ids: [...done, ...came.map((s) => s.id)] }));
  }, [state.activeSignals, state.elapsedSeconds, soundOn, running, paused, started, calls.call, clipPlaying, scene]);

  // Решили поставить на кассу второго — в зале к кассе идёт человек.
  const decided = useRef(state.decisions.length);
  useEffect(() => {
    if (state.decisions.length > decided.current && mentionsSecondCash(state.decisions[state.decisions.length - 1].optionText)) {
      scene?.sendToCash();
    }
    decided.current = state.decisions.length;
  }, [state.decisions.length]);

  // ─── Где ждут решения ───
  /** Сигнал, о котором пока говорит только зал: человек пришёл или у отдела метка. */
  const onlyHall = (task: DeskTask) => {
    const signal = task.signal;
    // Зала нет (грузится или не загрузился): о таком сигнале говорит дашборд.
    if (!hall.ready || !signal || signal.isAcknowledged) return false;
    return signal.type === "visitor"
      || (signal.type === "zone_signal" && Boolean(hallMarkZone(CASES_DATA.find((item) => item.id === signal.caseId)?.zones_affected)));
  };
  const hot: Record<1 | 2, Hot[]> = {
    1: [
      ...tasks.filter(onlyHall).map((task) => ({
        id: task.id,
        label: task.signal!.type === "visitor" ? `${splitSource(task.from).name} ждёт ответа` : clipWords(task.title, 48),
        urgent: true,
      })),
      ...hall.hot.zones.map((zone) => ({ id: `zone:${zone.dept}`, label: `${zone.name}: ${zone.text[0].toLowerCase()}${zone.text.slice(1)}`, urgent: false })),
    ],
    2: tasks.filter((task) => !onlyHall(task)).map((task) => {
      const due = deadlineView(task.deadline, state.elapsedSeconds);
      return {
        id: task.id,
        urgent: Boolean(task.deadline || task.ringing),
        label: task.ringing
          ? `Звонит ${splitSource(task.from).name}`
          : `${task.record && task.record.outcome === "missed" ? "Пропущенный: " : ""}${clipWords(task.title, 40)}${due ? `${/[.…!?]$/.test(clipWords(task.title, 40)) ? "" : "."} На ответ ${due.text}` : ""}`,
      };
    }),
  };
  if (state.isCompleted) hot[1] = hot[2] = [];

  const seen = useRef<Record<1 | 2, Set<string>>>({ 1: new Set(), 2: new Set() });
  for (const n of [1, 2] as const) if (front === n) hot[n].forEach((item) => seen.current[n].add(item.id));
  const alarm = (n: 1 | 2) => front !== n && hot[n].some((item) => item.urgent || !seen.current[n].has(item.id));

  /** «К следующему» не открывает само того, кто ждёт в зале, и звонящего. */
  const following = tasks.find((task) => !task.ringing && !onlyHall(task));
  const next = () => {
    dispatch({ type: "DISMISS_CONSEQUENCE" });
    sentRef.current = null;
    setOwn(null);
    if (following) open(following);
  };

  // ─── Клавиши ───
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const dialog = !isReadOnly && running && !started ? "start" : confirm ?? (paused ? "paused" : state.isCompleted && !isReadOnly ? "end" : null);
  const dialogOpen = useRef(false);
  dialogOpen.current = Boolean(dialog);
  // Под окном цифры не доходят до карточек зала.
  useEffect(() => {
    const block = (event: KeyboardEvent) => {
      if (dialogOpen.current && /^[1-9]$/.test(event.key)) event.stopPropagation();
    };
    document.addEventListener("keydown", block, true);
    return () => document.removeEventListener("keydown", block, true);
  }, []);
  keys.current = (event) => {
    if (dialog) return;
    if (event.altKey && /^Digit[123]$/.test(event.code)) {
      event.preventDefault();
      setFront((Number(event.code[5]) % 3) as Front);
      return;
    }
    if (front !== 2 || sent || !selected || isReadOnly || event.altKey || event.ctrlKey || event.metaKey) return;
    if (/^[1-5]$/.test(event.key) && Number(event.key) <= options.length) setPicked(Number(event.key) - 1);
    // Enter на кнопке действия нажимает саму кнопку; на задаче и варианте — отправляет выбранное.
    else if (event.key === "Enter" && picked >= 0 && !(event.target instanceof HTMLButtonElement && !event.target.matches(".sd-option, .sd-task"))) {
      event.preventDefault();
      send();
    }
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // ─── Раскладка ───
  const bodies = useRef<Record<number, HTMLDivElement | null>>({});
  useLayoutEffect(() => {
    // Монитор позади и под общим столом не принимает ни мышь, ни клавиши.
    for (const n of [1, 2]) bodies.current[n]?.toggleAttribute("inert", front !== n);
  }, [front]);

  // Под окном всё остальное не принимает ни мышь, ни клавиши; звонок и строка о связи остаются.
  const stageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    stageRef.current?.toggleAttribute("inert", Boolean(dialog));
  }, [dialog]);

  const clock = state.simDateTime;
  const remaining = formatDuration(state.timeRemaining);
  const names = { 1: "Магазин", 2: "Дашборд" } as const;
  const monitor = (n: 1 | 2, children: ReactNode) => {
    const box = layout.monitors[n];
    const back = front !== 0 && front !== n;
    return (
      <div className={`sd-mon ${front === n ? "sd-front" : ""} ${alarm(n) ? "sd-hot" : ""}`} data-testid={`desk-monitor-${n}`} style={{ transform: `translate(${box.x}px, ${box.y}px) scale(${box.scale})`, ["--u" as string]: 1 / box.scale }}>
        <div className="sd-stand" />
        <div className="sd-foot" />
        <div className="sd-shadow" />
        <div className="sd-body" style={{ transformOrigin: n === 1 ? "100% 50%" : "0 50%", transform: back ? `perspective(5200px) rotateY(${n === 1 ? 8 : -8}deg) scale(0.95)` : "none" }}>
          <div className="sd-screen" ref={(node) => { bodies.current[n] = node; }}>{children}</div>
          {front !== n && <button type="button" className="sd-cover" aria-label={`Вывести вперёд: ${names[n].toLowerCase()}`} onClick={() => setFront(n)} data-testid={`desk-cover-${n}`} />}
        </div>
      </div>
    );
  };

  return (
    <div className={`sd ${theme === "light" ? "sd-light" : ""} ${front ? "sd-one" : ""}`} data-testid="shift-desk">
      <div className="sd-scene sd-scene-split" />
      <div className="sd-scene sd-scene-front" />

      <div className="sd-stage" ref={stageRef}>
      {monitor(1, (
        <>
          <div className="sd-hall-host" ref={hallRef} />
          {hall.unavailable ? (
            <div className="sd-hall-wait sd-glass" data-testid="desk-hall-failed" role="alert">
              <b>{hall.failed ? "Зал не загрузился" : "Зал загружается дольше обычного"}, задачи приходят на дашборд</b>
              {/* Неудачную загрузку модуля браузер запоминает до перезагрузки; смена восстановится из черновика. */}
              <button type="button" className="sd-btn sd-primary" onClick={() => window.location.reload()}>Повторить</button>
            </div>
          ) : !hall.ready && (
            <div className="sd-hall-wait sd-glass" role="status">Загружаю зал, {Math.round(hall.progress * 100)}%</div>
          )}
        </>
      ))}
      {monitor(2, (
        <ShiftDashboard
          clock={clock}
          remaining={remaining}
          share={Math.max(1, Math.min(100, (state.elapsedSeconds / Math.max(1, state.timeLimit * 60)) * 100))}
          progress={{ done: progress.completed, active: progress.active, rest: progress.futureMain + progress.futureChannels }}
          participant={state.participantName}
          status={status}
          tools={tools}
          tasks={tasks}
          answered={state.decisions}
          filter={filter}
          onFilter={setFilter}
          selected={selected}
          review={review}
          onReview={(decision) => { setReview(decision); setOwn(null); if (state.showConsequence) dispatch({ type: "DISMISS_CONSEQUENCE" }); }}
          onOpen={(task) => open(task)}
          onListen={(url) => {
            setSound(true);
            setAudioMuted(false);
            playAudioImmediate(url, 1);
          }}
          listen={isReadOnly || !state.enabledChannels.audio ? "off" : sound ? "on" : "muted"}
          hasNext={Boolean(following)}
          sent={sent}
          onNext={next}
          options={options}
          picked={picked}
          onPick={setPicked}
          onSend={send}
          onLater={later}
          canSend={canDecide && !paused && !state.isCompleted}
          sendingId={sending}
          readOnly={isReadOnly}
          paused={paused}
          pauseLeft={Math.max(0, 5 - state.pauses.length)}
          elapsed={state.elapsedSeconds}
          timeLimit={state.timeLimit}
          metrics={state.metrics}
          before={sent ? sentRef.current?.before ?? null : null}
          onPause={togglePause}
          onFinish={() => setConfirm("finish")}
          autoPlay={autoPlay}
          soundOn={soundOn}
          onClipPlaying={setClipPlaying}
          tip={tip.bind}
        />
      ))}

      {([1, 2] as const).map((n) => {
        const box = layout.caps[n];
        const list = hot[n];
        const first = list.find((item) => item.urgent) ?? list[0];
        const text = first ? `${first.label}${list.length > 1 ? `. И ещё ${list.length - 1}` : ""}` : n === 1 ? "Спокойно, решений не ждут" : "Новых событий нет";
        return (
          <button key={n} type="button" className={`sd-cap sd-glass ${front === n ? "sd-gone" : ""} ${list.length ? "sd-busy" : ""}`} style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.width, height: box.height }} onClick={() => setFront(n)} title={text} data-testid={`desk-cap-${n}`}>
            <b><i />{names[n]}</b>
            <span>{text}</span>
          </button>
        );
      })}

      <div ref={barRef} className="sd-dock sd-glass" role="toolbar" aria-label="Мониторы" style={{ transform: `translate(${layout.bar.x}px, ${layout.bar.y}px)` }}>
        {([1, 2, 0] as const).map((n) => (
          <button key={n} type="button" className={`${front === n ? "sd-on" : ""} ${n && alarm(n) ? "sd-hot" : ""}`} aria-pressed={front === n} aria-label={n ? `Монитор ${n}: ${names[n].toLowerCase()}` : "Общий стол: оба монитора"} onClick={() => setFront(n)} data-testid={`desk-front-${n}`} {...tip.bind(n ? `Монитор ${n}: ${names[n].toLowerCase()}` : "Общий стол", `Alt+${n || 3}`)}>
            <MonitorIcon n={n} />
            <u />
          </button>
        ))}
        <span className="sd-sep" />
        <button type="button" aria-label="Звук" aria-pressed={sound} disabled={isReadOnly} onClick={() => { setSound((value) => !value); void primeAudioPlayback(); }} data-testid="desk-sound" {...tip.bind(sound ? "Выключить звук" : "Включить звук")}>
          {sound ? <Volume2 /> : <VolumeX />}
        </button>
        <button type="button" aria-label="Пауза" disabled={isReadOnly || !running} onClick={togglePause} data-testid="desk-dock-pause" {...tip.bind("Пауза")}><Pause /></button>
        {document.fullscreenEnabled && (
          <button type="button" aria-label="Во весь экран" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => undefined); }} {...tip.bind("Во весь экран")}><Maximize /></button>
        )}
      </div>
      </div>

      {dialog === "start" && (
        <StartDialog progress={hall.unavailable ? 1 : hall.progress} onStart={(withSound) => {
          setSound(withSound);
          if (withSound) void primeAudioPlayback();
          window.sessionStorage.setItem(SEEN_KEY, state.runKey);
          setStarted(true);
        }} />
      )}
      {dialog === "paused" && (
        <PauseDialog
          pauses={state.pauses}
          simTime={state.simDateTime}
          readOnly={isReadOnly}
          onResume={() => dispatch({ type: "TOGGLE_PAUSE" })}
        />
      )}
      {(dialog === "finish" || dialog === "pause") && !state.isCompleted && (
        <FinishDialog
          kind={dialog}
          waiting={tasks.length}
          rest={progress.futureMain + progress.futureChannels}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            dispatch({ type: dialog === "pause" ? "TOGGLE_PAUSE" : "COMPLETE_SIMULATION" });
          }}
        />
      )}
      {state.isCompleted && !isReadOnly && (
        <EndDialog
          done={progress.completed}
          total={progress.total}
          report={hall.report}
          calls={state.callLog ?? []}
          notice={pauseStopNotice(state.lastOptionText)}
          saving={Boolean(state.pendingDecision)}
          onResults={onResults}
        />
      )}

      {calls.call && !isReadOnly && !state.isCompleted && (
        <CallCard call={calls.call} leftMs={calls.leftMs} frozen={paused} onAnswer={answer} onMessage={(message) => { calls.finish("message", message); }} />
      )}
      {tip.node}
    </div>
  );
}
