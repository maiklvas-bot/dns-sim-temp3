/**
 * Смена на двух мониторах не меняет расчёт: одна и та же последовательность решений
 * по всему набору кейсов и каналов, с просрочками и паузами, даёт в старом режиме
 * и в новом (LOG_CALL: ответил, «занят», пропустил, молчаливое открытие) одно и то же.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const tempDir = mkdtempSync(path.join(os.tmpdir(), "dns-shift-view-"));
const bootstrap = JSON.parse(readFileSync("script/bootstrap-content.json", "utf8"));
const played: string[] = [];
(globalThis as any).Audio = class {
  currentTime = 0; volume = 1; loop = false; muted = false; paused = true; ended = false; currentSrc = "";
  constructor(public src: string) {}
  play() { this.paused = false; played.push(this.src); return Promise.resolve(); }
  pause() { this.paused = true; }
  addEventListener() {}
  removeEventListener() {}
};

let passed = 0;
const failures: string[] = [];
function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${String((error as Error).message).split("\n").slice(0, 14).join("\n     ")}`);
  }
}

async function main() {
  const bundle = path.join(tempDir, "engine.mjs");
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        export * from "./client/src/features/simulation-engine/SimulationProviderRuntime";
        export { setDeskViewFlag } from "./client/src/features/simulation-engine/desk-mode";
        export * from "./client/src/features/simulation/desk/call-controller";
        export { setSimulationContentSnapshot } from "./client/src/lib/runtime-content";
        export { stopCurrentAudio } from "./client/src/data/audio-map";
        export { calculateSimulationScoreSummary } from "./shared/simulation-scoring";
      `,
    },
    outfile: bundle, bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "silent",
    tsconfig: path.resolve("tsconfig.json"),
    alias: { "@assets": path.resolve("attached_assets") },
    loader: { ".mp3": "dataurl", ".png": "empty", ".jpg": "empty", ".svg": "empty", ".webp": "empty", ".css": "empty" },
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const engine = await import(pathToFileURL(bundle).href) as any;
  const content = structuredClone(bootstrap);
  // Записи голоса: проверяем, что молчаливое открытие их не играет.
  content.cases.forEach((item: any) => { item.audioUrl = `/voice/${item.id}.mp3`; });
  engine.setSimulationContentSnapshot(content, content.settings);

  const channelItems: Record<string, any[]> = {
    email: content.emailCases, messenger: content.messengerCases, video: content.videoCases,
  };
  const optionOf = (sourceType: string, contentId: string, cycle: number, id: string) => {
    const list = sourceType === "main_case"
      ? content.cases.find((c: any) => c.id === contentId).cycles[cycle - 1].options
      : channelItems[sourceType].find((c: any) => c.id === contentId).options;
    return list.find((o: any) => o.id === id);
  };

  /** answerUntil — с этой секунды участник не отвечает, а на 2400-й завершает смену сам. */
  function shift(desk: boolean, answerUntil = Infinity) {
    engine.setDeskViewFlag(desk);
    played.length = 0;
    // Пояснения к последствиям выбираются случайно: оба прогона идут с одним зерном.
    let seed = 1;
    Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let clock = Date.parse("2026-01-01T00:00:00Z");
    Date.now = () => (clock += 1);
    let state = engine.reducer(engine.getInitialState(), {
      type: "BOOTSTRAP_SIMULATION",
      payload: {
        participantName: "parity", selectedCaseIds: content.cases.map((c: any) => c.id), timeLimit: 60,
        enabledChannels: { audio: true, email: true, messenger: true, video: true },
      },
    });
    state = { ...state, sessionId: 1 };
    const act = (action: any) => { state = engine.reducer(state, action); };
    let controller = engine.emptyController();
    /** когда ответить: задача -> секунда смены */
    const due = new Map<string, number>();
    const trace: unknown[] = [];
    const deadlines = new Map<string, unknown>();
    let order = 0;
    let calls = 0;
    const plan = new Map<string, number>();

    for (let second = 0; second < 3600 && !state.isCompleted; second += 1) {
      // Паузы внутри лимита: часы смены на них стоят.
      if (second === 400 || second === 1500) {
        act({ type: "TOGGLE_PAUSE" });
        act({ type: "TICK" });
        act({ type: "TOGGLE_PAUSE" });
      }
      act({ type: "TICK" });
      act({ type: "TICK_CHANNELS" });
      if (state.elapsedSeconds >= state.nextSignalAt && state.caseQueue.length) act({ type: "FIRE_SIGNAL" });

      if (desk) {
        const result = engine.stepCalls(controller, engine.listCalls(state), {
          dtMs: 1000, frozen: false, elapsedSeconds: state.elapsedSeconds, tickSeconds: 1,
        });
        controller = result.state;
        const record = (call: any, outcome: string, leftMs: number, message?: string) => act({
          type: "LOG_CALL",
          payload: engine.callRecord(call, outcome, { leftMs, message, simTime: state.simDateTime, elapsedSeconds: state.elapsedSeconds, hall: [] }),
        });
        for (const item of result.missed) record(item.call, "missed", 0);
        const call = result.ringing;
        if (call) {
          if (!plan.has(call.key)) plan.set(call.key, calls++ % 3);
          const kind = plan.get(call.key);
          const left = controller.leftMs[call.key];
          if (kind === 0 && left <= 8000) {
            controller = engine.closeCall(controller, call.key);
            record(call, "answered", left);
            act(call.source === "main" ? { type: "SELECT_SIGNAL", payload: call.contentId } : { type: "OPEN_VIDEO", payload: call.contentId });
          } else if (kind === 1 && left <= 7000) {
            controller = engine.closeCall(controller, call.key);
            record(call, "message", left, "Я занят");
          }
        }
      }

      const tasks = [
        ...state.activeSignals.map((s: any) => ({ key: `main:${s.caseId}:${s.cycle}:${s.arrivedAt}`, sourceType: "main_case", signal: s, contentId: s.caseId, cycle: s.cycle, options: s.options, deadline: s.deadline })),
        ...(["email", "messenger", "video"] as const).flatMap((channel) => {
          const prefix = channel === "messenger" ? "Messenger" : channel === "email" ? "Email" : "Video";
          return state[`arrived${prefix}Ids`]
            .filter((id: string) => !state[`answered${prefix}Ids`].includes(id))
            .map((id: string) => ({
              key: `${channel}:${id}`, sourceType: channel, contentId: id, cycle: 1,
              options: channelItems[channel].find((c: any) => c.id === id).options,
              deadline: state[`${channel}SignalMeta`][id]?.deadline,
            }));
        }),
      ];
      for (const task of tasks) {
        deadlines.set(task.key, task.deadline ?? null);
        // Каждое третье решение уходит после срока.
        if (!due.has(task.key)) {
          const limit = task.deadline?.totalSeconds ?? 60;
          due.set(task.key, second + (order % 3 === 2 ? limit + 15 : 20 + (order % 4) * 5));
          order += 1;
        }
      }
      const ready = second < answerUntil ? tasks.find((task) => due.get(task.key)! <= second) : undefined;
      if (ready) {
        if (ready.sourceType === "main_case") act({ type: "SELECT_SIGNAL", payload: ready.signal.id, ...(desk ? { silent: true } : {}) });
        else act({ type: ready.sourceType === "email" ? "OPEN_EMAIL" : ready.sourceType === "messenger" ? "OPEN_MESSENGER" : "OPEN_VIDEO", payload: ready.contentId });
        const option = ready.options[(order + second) % ready.options.length];
        const before = state.decisions.length;
        act({ type: "SUBMIT_DECISION", payload: { sourceType: ready.sourceType, contentId: ready.contentId, signal: ready.signal, option, timestamp: new Date(Date.now()).toISOString() } });
        const full = optionOf(ready.sourceType, ready.contentId, ready.cycle, option.id);
        act({
          type: "RESOLVE_DECISION",
          payload: {
            optionId: option.id, optionText: full.text, level: full.level, baseScore: full.score, effects: full.effects,
            competencyScores: full.competency_scores, nextCycleIndex: full.nextCycleIndex, nextDelaySeconds: full.nextDelaySeconds,
            timer: state.pendingDecision.body.details.timer,
          },
        });
        assert.equal(state.decisions.length, before + 1, `решение не записано: ${ready.key}`);
        due.delete(ready.key);
        act({ type: "DISMISS_CONSEQUENCE" });
      }
      trace.push([state.elapsedSeconds, state.nextSignalAt, state.caseQueue.join(",")]);
      if (engine.shouldAutoCompleteSimulation(state)) act({ type: "COMPLETE_SIMULATION", reason: "auto" });
      if (answerUntil < Infinity && second >= 2400) act({ type: "COMPLETE_SIMULATION" });
    }
    engine.stopCurrentAudio();
    engine.setDeskViewFlag(false);
    return {
      state,
      shown: engine.buildShownTasks(state, desk).shown,
      played: [...played],
      result: {
        decisions: state.decisions.map(({ timestamp, ...rest }: any) => rest),
        competencyTotals: state.competencyTotals,
        metrics: state.metrics,
        deadlines: Array.from(deadlines.entries()),
        trace,
        summary: engine.calculateSimulationScoreSummary({
          decisions: state.decisions, difficulty: state.difficulty, settings: content.settings, competencyTotals: state.competencyTotals,
        }),
      },
    };
  }

  const old = shift(false);
  const desk = shift(true);

  check("сценарий покрывает все кейсы и каналы, просрочки и паузы", () => {
    const sources = new Set(old.state.decisions.map((d: any) => d.sourceType));
    assert.deepEqual([...sources].sort(), ["email", "main_case", "messenger", "video"]);
    assert.equal(new Set(old.state.decisions.filter((d: any) => d.sourceType === "main_case").map((d: any) => d.caseId)).size, content.cases.length);
    assert.ok(old.state.decisions.some((d: any) => d.timerPenalty > 0), "нет ни одной просрочки");
    assert.equal(old.state.pauses.length, 2);
  });
  check("в новом режиме есть ответ, сообщение и пропуск, в старом записей звонков нет", () => {
    const outcomes = new Set((desk.state.callLog ?? []).map((c: any) => c.outcome));
    assert.deepEqual([...outcomes].sort(), ["answered", "message", "missed"]);
    assert.ok((desk.state.callLog ?? []).some((c: any) => c.kind === "video"), "нет видеозвонка");
    assert.deepEqual(old.state.callLog, []);
  });
  for (const key of ["decisions", "competencyTotals", "metrics", "deadlines", "trace", "summary"] as const) {
    check(`совпадает: ${key}`, () => assert.deepStrictEqual(desk.result[key], old.result[key]));
  }
  check("с пропусками: оба вида сообщают серверу одни и те же задачи и причину конца", () => {
    const left = shift(false, 900);
    const right = shift(true, 900);
    assert.ok(left.shown.length > 3, `открытых задач ${left.shown.length}`);
    assert.deepStrictEqual(right.shown, left.shown);
    assert.deepStrictEqual(right.result.decisions, left.result.decisions);
    assert.deepStrictEqual([left.state.endReason, right.state.endReason], ["manual", "manual"]);
  });

  check("причина конца смены: по времени и по пределу пауз", () => {
    let state = engine.reducer(engine.getInitialState(), { type: "BOOTSTRAP_SIMULATION", payload: { participantName: "p", timeLimit: 1 } });
    for (let second = 0; second < 61; second += 1) state = engine.reducer(state, { type: "TICK" });
    assert.equal(state.endReason, "time_up");
    state = engine.reducer(state, { type: "START_SIMULATION" });
    assert.equal(state.endReason, null);
    for (let n = 0; n < 11 && !state.isCompleted; n += 1) state = engine.reducer(state, { type: "TOGGLE_PAUSE" });
    assert.equal(state.endReason, "pause_limit");
  });

  /** Смена на столе с двумя звонками: второй ждёт в очереди и ещё не показан. */
  function twoCalls() {
    engine.setDeskViewFlag(true);
    const started = engine.reducer(engine.getInitialState(), { type: "START_SIMULATION" });
    const signal = (caseId: string, arrivedAt: number) => ({ id: `s-${caseId}`, type: "call", caseId, cycle: 1, arrivedAt, isExpired: false, isAcknowledged: false });
    return { ...started, sessionId: 1, elapsedSeconds: 100, activeSignals: [signal("FIRST", 10), signal("QUEUED", 20)] };
  }
  const shownIds = (payload: any) => payload.shown.map((task: any) => task.contentId);

  check("показанное фиксируется в момент конца смены: уход со стола не открывает очередь звонков", () => {
    const state = engine.reducer(twoCalls(), { type: "COMPLETE_SIMULATION" });
    engine.setDeskViewFlag(false);
    assert.deepEqual(shownIds(state.endShown ?? engine.buildShownTasks(state, false)), ["FIRST"]);
  });
  check("ответ без связи: причина конца по времени не меняется, время без возможности ответить передаётся серверу", () => {
    const pending = { ...twoCalls(), pendingDecision: { body: {}, at: {} } };
    const ticked = engine.reducer(engine.reducer(pending, { type: "TICK", payload: { stepSeconds: 5 } }), { type: "TICK", payload: { stepSeconds: 5 } });
    assert.deepEqual(ticked.blockedSpans, [[100, 110]]);
    const offline = engine.reducer(ticked, { type: "LINK_LOST" });
    assert.equal(offline.linkLost, true);
    // Конец по времени: обрыв до конца и после него причину не меняет.
    const timeUp = (state: any) => engine.reducer({ ...state, timeRemaining: 5 }, { type: "TICK", payload: { stepSeconds: 5 } });
    assert.equal(timeUp(offline).endReason, "time_up");
    assert.equal(engine.reducer(timeUp(ticked), { type: "LINK_LOST" }).endReason, "time_up");
    // «Завершить» при висящем ответе без связи — отдельная причина; без обрыва — обычная.
    assert.equal(engine.reducer(offline, { type: "COMPLETE_SIMULATION" }).endReason, "link_lost");
    assert.equal(engine.reducer(ticked, { type: "COMPLETE_SIMULATION" }).endReason, "manual");
    assert.equal(engine.reducer(engine.reducer(ticked, { type: "COMPLETE_SIMULATION" }), { type: "LINK_LOST" }).endReason, "manual");
  });

  check("молчаливое открытие не играет запись, ответ на звонок играет", () => {
    const answered = (desk.state.callLog ?? []).filter((c: any) => c.outcome === "answered" && c.caseId && c.cycle === 1);
    const voices = desk.played.filter((src) => src.startsWith("/voice/"));
    assert.equal(voices.length, answered.length);
    assert.ok(old.played.filter((src) => src.startsWith("/voice/")).length > voices.length);
  });
  check("журнал звонков не повторяется, в старом черновике поля может не быть, новый старт его очищает", () => {
    const record = desk.state.callLog![0];
    const again = engine.reducer(desk.state, { type: "LOG_CALL", payload: record });
    assert.equal(again.callLog.length, desk.state.callLog!.length);
    const { callLog: _drop, ...draft } = desk.state as any;
    assert.equal(engine.reducer(draft, { type: "LOG_CALL", payload: record }).callLog.length, 1);
    assert.deepEqual(engine.reducer(desk.state, { type: "START_SIMULATION" }).callLog, []);
    assert.deepEqual(engine.getInitialState().callLog, []);
  });

  console.log(`\n${passed} ок, ${failures.length} с ошибкой`);
}

main()
  .catch((error) => {
    failures.push("запуск");
    console.log(error);
  })
  .finally(() => {
    rmSync(tempDir, { recursive: true, force: true });
    process.exit(failures.length ? 1 : 0);
  });
