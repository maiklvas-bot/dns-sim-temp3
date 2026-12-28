import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Maximize, Pause, Volume2, VolumeX } from "lucide-react";
import MonitorIcon from "./MonitorIcon";
import "@/styles/shift-desk.css";
import { getSimulationProgressSummary, useSimulation } from "@/context/SimulationContext";
import { holdVoice, playAudioImmediate, primeAudioPlayback, setAudioMuted, stopCurrentAudio } from "@/data/audio-map";
import { formatDuration } from "@/lib/simulation-timing";
import { CASES_DATA } from "@/data/cases";
import { orderOptionsForShift } from "../../simulation-engine/scheduling/case-scheduler";
import { getSimulationTickStep } from "../../simulation-engine/timers/timer-utils";
import type { DecisionRecord } from "../../simulation-engine/SimulationProvider";
import type { RealisticMetrics } from "../../simulation-engine/simulation-types";
import {
  callRecord, closeCall, emptyController, listCalls, stepCalls, type PendingCall,
} from "./call-controller";
import { buildTasks, deadlineView, deskLayout, mentionsQueue, pauseWouldEndShift, type DeskTask, type Front, type TaskChannel } from "./desk-model";
import { hallCustomers, hallDay, hallZone, type HallFactory, type HallHot, type HallPort } from "./hall-port";
import { createStubHall } from "./hall-stub";
import { createRinger } from "./call-sound";
import CallCard from "./CallCard";
import { EndDialog, FinishDialog, PauseDialog, StartDialog } from "./Dialogs";
import ShiftDashboard, { type SentDecision } from "./ShiftDashboard";
import { useTip } from "./Tip";

/** Настоящий зал подключается здесь. */
const createHall: HallFactory = createStubHall;
const SEEN_KEY = "dns-desk-started";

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

export default function ShiftDesk({ theme, status, tools, banner, onResults }: {
  theme: "dark" | "light";
  status: ReactNode;
  tools: ReactNode;
  banner: ReactNode;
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
  const [hallHot, setHallHot] = useState<HallHot[]>([]);
  const [hallProgress, setHallProgress] = useState(0);
  const [personal, setPersonal] = useState<number | null>(null);
  const panelId = state.actionPanelSource
    ? `${state.actionPanelSource === "main_case" ? "main" : state.actionPanelSource}:${state.actionPanelContentId}`
    : null;
  const [own, setOwn] = useState<string | null>(panelId);
  const sentRef = useRef<{ task: DeskTask; late: boolean; before: RealisticMetrics } | null>(null);
  const hallLabels = useRef<string[]>([]);
  const calls = useCalls(() => hallLabels.current);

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
    if (!selected || !option || !canDecide || isReadOnly || state.isPaused) return;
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

  const next = () => {
    dispatch({ type: "DISMISS_CONSEQUENCE" });
    sentRef.current = null;
    setOwn(null);
    const task = tasks.find((item) => !item.ringing);
    if (task) open(task);
  };

  const togglePause = () => {
    if (pauseWouldEndShift(state)) return setConfirm("pause");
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
  const hallRef = useRef<HTMLDivElement>(null);
  const hall = useRef<HallPort | null>(null);
  const openVisitor = useRef<(id: string) => void>(() => undefined);
  openVisitor.current = (id) => {
    const task = tasks.find((item) => item.id === `main:${id}`);
    if (!task || isReadOnly || state.isPaused) return;
    setFront(2);
    open(task, true);
  };
  useEffect(() => {
    const port = createHall(hallRef.current!, {
      hot: setHallHot,
      openVisitor: (id) => openVisitor.current(id),
      progress: setHallProgress,
      personal: setPersonal,
    }, Number(state.sessionId) || 1);
    hall.current = port;
    return () => {
      hall.current = null;
      port.dispose();
    };
  }, []);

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
    hall.current?.update({
      elapsed: state.elapsedSeconds,
      running: running && !paused,
      clock: state.simDateTime,
      day: hallDay(state.simDateTime),
      customersTarget: hallCustomers(state.metrics.customersInStore),
      sound: soundOn,
      theme,
      scale: layout.monitors[1].scale,
      back: front === 2,
    });
  }, [state.elapsedSeconds, running, paused, state.simDateTime, state.metrics.customersInStore, soundOn, theme, layout.monitors[1].scale, front]);

  const known = useRef(new Set<string>());
  const visitors = useRef(new Set<string>());
  useEffect(() => {
    const waiting = new Set<string>();
    for (const signal of state.activeSignals) {
      if (signal.isExpired) continue;
      if (!known.current.has(signal.id)) {
        known.current.add(signal.id);
        if (mentionsQueue(`${signal.title} ${signal.fullSituation} ${signal.preview}`)) hall.current?.surge(8);
      }
      if (signal.type !== "visitor" || signal.isAcknowledged) continue;
      waiting.add(signal.id);
      const [name, ...role] = signal.source.split(",");
      const zone = caseZone(signal.caseId);
      hall.current?.visitor({ id: signal.id, name: name.trim(), role: role.join(",").trim(), text: signal.preview, zone });
    }
    visitors.current.forEach((id) => {
      if (!waiting.has(id)) hall.current?.visitorDone(id);
    });
    visitors.current = waiting;
  }, [state.activeSignals]);

  // ─── Где ждут решения ───
  const zoneNotes = tasks.filter((task) => task.signal?.type === "zone_signal");
  const hot: Record<1 | 2, Hot[]> = {
    1: [
      ...hallHot.map((item) => ({ id: item.id, label: item.label, urgent: Boolean(item.waiting) })),
      ...zoneNotes.map((task) => ({ id: task.id, label: task.title, urgent: false })),
    ],
    // Про пришедшего человека дашборд не мигает: он уже ждёт в зале.
    2: tasks
      .filter((task) => task.signal?.type !== "visitor" || task.signal.isAcknowledged)
      .map((task) => {
        const due = deadlineView(task.deadline, state.elapsedSeconds);
        return {
          id: task.id,
          urgent: Boolean(task.deadline || task.ringing),
          label: task.ringing
            ? `Звонит ${task.from}`
            : `${task.record && task.record.outcome === "missed" ? "Пропущенный: " : ""}${task.title}${due ? `. На ответ ${due.text}` : ""}`,
        };
      }),
  };
  if (state.isCompleted) hot[1] = hot[2] = [];
  hallLabels.current = hallHot.map((item) => item.label);

  const seen = useRef<Record<1 | 2, Set<string>>>({ 1: new Set(), 2: new Set() });
  for (const n of [1, 2] as const) if (front === n) hot[n].forEach((item) => seen.current[n].add(item.id));
  const alarm = (n: 1 | 2) => front !== n && hot[n].some((item) => item.urgent || !seen.current[n].has(item.id));

  // ─── Клавиши ───
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const dialog = !isReadOnly && running && !started ? "start" : confirm ?? (paused ? "paused" : state.isCompleted && !isReadOnly ? "end" : null);
  keys.current = (event) => {
    if (event.altKey && /^Digit[123]$/.test(event.code)) {
      event.preventDefault();
      setFront((Number(event.code[5]) % 3) as Front);
      return;
    }
    if (dialog || front === 1 || sent || !selected || isReadOnly || event.altKey || event.ctrlKey || event.metaKey) return;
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

      {monitor(1, (
        <>
          <div className="sd-hall-host" ref={hallRef} />
          {zoneNotes.length > 0 && (
            <div className="sd-hall-notes">
              {zoneNotes.map((task) => <span key={task.id} className="sd-glass"><b>Из зала</b> {task.title}</span>)}
            </div>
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
          banner={banner}
          tasks={tasks}
          answered={state.decisions}
          filter={filter}
          onFilter={setFilter}
          selected={selected}
          review={review}
          onReview={(decision) => { setReview(decision); setOwn(null); if (state.showConsequence) dispatch({ type: "DISMISS_CONSEQUENCE" }); }}
          onOpen={(task) => open(task)}
          onListen={(url) => { if (soundOn) playAudioImmediate(url, 1); }}
          sent={sent}
          onNext={next}
          options={options}
          picked={picked}
          onPick={setPicked}
          onSend={send}
          onLater={later}
          canSend={canDecide && !paused}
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

      {dialog === "start" && (
        <StartDialog progress={hallProgress} onStart={(withSound) => {
          setSound(withSound);
          if (withSound) void primeAudioPlayback();
          window.sessionStorage.setItem(SEEN_KEY, state.runKey);
          setStarted(true);
        }} />
      )}
      {dialog === "paused" && (
        <PauseDialog
          count={state.pauses.length}
          seconds={state.pauses.reduce((sum, p) => sum + p.durationSeconds, 0)}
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
          personal={personal}
          calls={state.callLog ?? []}
          notice={state.lastOptionText.startsWith("Симуляция остановлена") ? state.lastOptionText : undefined}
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

function caseZone(caseId: string) {
  return hallZone(CASES_DATA.find((item) => item.id === caseId)?.zones_affected);
}
