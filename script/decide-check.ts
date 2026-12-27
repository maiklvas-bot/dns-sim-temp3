/**
 * Ответ участника через POST /api/sessions/:id/decide: проверки на живом сервере и временной базе.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { accumulateCompetencyTotals, calculateSimulationScoreSummary, type CompetencyTotals } from "../shared/simulation-scoring";

const tempDir = mkdtempSync(path.join(os.tmpdir(), "dns-decide-"));
process.env.SQLITE_PATH = path.join(tempDir, "decide.db");

const STAFF = { username: "decide-admin", password: "DecideAdmin!12345" };
const failures: string[] = [];
let passed = 0;

async function check(name: string, fn: () => unknown | Promise<unknown>) {
  try {
    await fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${String((error as Error).message).split("\n").slice(0, 12).join("\n     ")}`);
  }
}

// ── Контент ──────────────────────────────────────────────────────────────

const effectsFor = (n: number) => ({ queue: n, conversion: n + 1, morale: n + 2, revenue_impact: n + 3, delivery_status: n + 4 });

function options(prefix: string, extra: Record<number, Record<string, unknown>> = {}) {
  return [1, 2, 3, 4, 5].map((score, index) => ({
    id: `${prefix}__option_${score}`,
    level: score,
    text: `${prefix}: вариант ${score}`,
    score,
    comment: "СЕКРЕТ: комментарий",
    effects: effectsFor(score),
    competency_scores: { planning: score },
    ...(extra[index] || {}),
  }));
}

type CycleSpec = { extra?: Record<number, Record<string, unknown>>; status?: string; isFinal?: boolean };

function mainCase(id: string, cycles: CycleSpec[] = [{}, {}]) {
  return {
    id, title: id, description: id,
    primaryCompetencies: ["planning"], secondaryCompetencies: ["communication"],
    trigger: { type: "message" as const, source: "t", text: "t" },
    zones_affected: [],
    businessProblem: "СЕКРЕТ: проблема", hiddenCause: "СЕКРЕТ: причина",
    dataPoints: [{ label: "СЕКРЕТ: данные" }], falseTrails: ["СЕКРЕТ: след"],
    cycles: cycles.map((spec, index) => ({
      id: `${id}-c${index + 1}`,
      cycle: index + 1,
      title: spec.status ? "СЕКРЕТ: неактивный цикл" : `Этап ${index + 1}`,
      situation: spec.status ? "СЕКРЕТ: неактивная ситуация" : "s",
      signal: { type: "message" as const, content: spec.status ? "СЕКРЕТ: неактивный сигнал" : "c" },
      status: spec.status || "active",
      isFinal: Boolean(spec.isFinal),
      options: options(`${id}-c${index + 1}`, spec.extra),
    })),
    imageAssetId: null, imageUrl: null, audioAssetId: null, audioUrl: null, sortOrder: 0, isActive: true,
  };
}

const channelBase = {
  arrivalMinute: 1, primaryCompetency: "planning",
  imageAssetId: null, imageUrl: null, audioAssetId: null, audioUrl: null, sortOrder: 0, isActive: true,
};

const CASE_IDS = ["M1", "BRANCH", "DONE", "FINAL", "LOOP"];

async function seed() {
  const { sqlite } = await import("../server/db");
  const { runMigrations } = await import("../server/migrations");
  runMigrations(sqlite);
  const { contentStorage } = await import("../server/content-storage");
  contentStorage.saveCase(mainCase("M1") as never);
  // Вариант 5 первого этапа ведёт сразу в третий, задержка 40 с.
  contentStorage.saveCase(mainCase("BRANCH", [
    { extra: { 4: { nextCycleId: "BRANCH-c3", nextDelaySeconds: 40 } } }, {}, {},
  ]) as never);
  contentStorage.saveCase(mainCase("DONE", [{ extra: { 0: { nextCycleId: "__complete" } } }, {}]) as never);
  contentStorage.saveCase(mainCase("FINAL", [{ isFinal: true }, {}, { status: "draft" }]) as never);
  contentStorage.saveCase(mainCase("LOOP", [{}, { extra: { 0: { nextCycleId: "LOOP-c1" } } }]) as never);
  for (const n of [1, 2]) {
    contentStorage.saveEmailCase({ ...channelBase, id: `E${n}`, subject: "s", from: "f", department: "d", departmentColor: "#000000", preview: "p", body: "b", options: options(`E${n}`) } as never);
    contentStorage.saveMessengerCase({ ...channelBase, id: `G${n}`, chatId: "chat", isGroup: false, senderName: "n", senderRole: "r", senderAvatar: "", message: "m", options: options(`G${n}`) } as never);
    contentStorage.saveVideoCase({ ...channelBase, id: `V${n}`, title: "t", sender: "s", role: "r", senderAvatar: "", duration: "1:00", situation: "s", videoAssetId: null, videoUrl: null, options: options(`V${n}`) } as never);
  }
  return { sqlite, contentStorage };
}

// ── Сервер ───────────────────────────────────────────────────────────────

async function getPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

async function startServer() {
  const port = await getPort();
  const output: string[] = [];
  const child = spawn(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "server/index.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(port),
      SESSION_SECRET: "decide-check-session-secret-000000000000000",
      ADMIN_USERNAME: STAFF.username,
      ADMIN_PASSWORD: STAFF.password,
      ADMIN_DISPLAY_NAME: "Decide Admin",
      EVALUATOR_USERNAME: "decide-evaluator",
      EVALUATOR_PASSWORD: "DecideEvaluator!12345",
      SYNC_STAFF_FROM_ENV: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout?.on("data", (chunk) => output.push(String(chunk)));
  child.stderr?.on("data", (chunk) => output.push(String(chunk)));
  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode != null) break;
    try {
      if ((await fetch(`${baseUrl}/api/health`)).ok) return { baseUrl, child };
    } catch {
      // сервер ещё поднимается
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  child.kill("SIGTERM");
  throw new Error(`Server did not start.\n${output.join("")}`);
}

function stopServer(child: ChildProcess) {
  if (child.exitCode != null) return;
  if (process.platform === "win32" && child.pid) {
    spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } else {
    child.kill("SIGTERM");
  }
}

let baseUrl = "";

async function call(method: string, pathname: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  return { status: response.status, body: raw ? JSON.parse(raw) : null, response };
}

async function main() {
  const { sqlite, contentStorage } = await seed();
  // Тест пишет в базу рядом с сервером: ждать блокировку, а не падать.
  sqlite.pragma("busy_timeout = 5000");
  const server = await startServer();
  baseUrl = server.baseUrl;

  const login = await call("POST", "/api/staff/login", { role: "admin", ...STAFF });
  assert.equal(login.status, 200);
  const staff = {
    Cookie: login.response.headers.get("set-cookie")!.split(";")[0],
    "X-CSRF-Token": login.body.csrfToken as string,
  };

  const createLive = async (extra: Record<string, unknown> = {}) => {
    const live = await call("POST", "/api/live-sessions", {
      participantName: "Участник", difficulty: "medium", selectedCaseIds: CASE_IDS, timeLimit: 60,
      enabledChannels: { audio: true, email: true, messenger: true, video: true }, ...extra,
    }, staff);
    assert.equal(live.status, 200, JSON.stringify(live.body));
    return live.body;
  };

  /** Участник без входа: смена по коду оценщика, как это делает клиент. */
  async function createShift(extra: Record<string, unknown> = {}) {
    const config = await createLive(extra);
    const live = { liveSessionId: config.liveSessionId, accessCode: config.accessCode };
    const created = await call("POST", "/api/sessions", {
      protocol: 2, live, participantName: "Участник", difficulty: config.difficulty,
      selectedCaseIds: config.selectedCaseIds, enabledChannels: config.enabledChannels,
      selectedChannelItemIds: config.selectedChannelItemIds, timeLimit: config.timeLimit,
    });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const id = created.body.id as number;
    const auth = { "X-Simulation-Token": created.body.sessionToken as string };
    return {
      id, auth, live, config,
      decide: (body: Record<string, unknown>, headers: Record<string, string> = auth) =>
        call("POST", `/api/sessions/${id}/decide`, body, headers),
      rows: () => sqlite.prepare("SELECT * FROM session_answers WHERE session_id = ? ORDER BY id").all(id) as any[],
    };
  }

  const pick = (contentId: string, cycle: number, option: number, extra: Record<string, unknown> = {}, sourceType = "main_case") => ({
    sourceType, contentId, cycle, visit: 0,
    optionId: sourceType === "main_case" ? `${contentId}-c${cycle}__option_${option}` : `${contentId}__option_${option}`,
    caseTitle: contentId, simTime: "10:00",
    details: { channelLabel: "Звонок", responsibility: "r", zoneLabel: "z", timer: null },
    ...extra,
  });
  const overdue = (seconds: number) => ({ details: { timer: { wasOverdue: true, overdueSeconds: seconds } } });
  const resetContent = () => {
    contentStorage.saveCase(mainCase("M1") as never);
    contentStorage.updateSettings({ caseWeights: {}, timeInfluenceEnabled: false });
  };

  try {
    await check("decide: балл, компетенции, эффекты и переход берутся по снимку", async () => {
      const shift = await createShift();
      const response = await shift.decide(pick("M1", 1, 4, overdue(121)));
      assert.equal(response.status, 200, JSON.stringify(response.body));
      const { timestamp, optionId, ...rest } = response.body;
      assert.ok(!Number.isNaN(Date.parse(timestamp)));
      assert.ok(optionId);
      assert.deepEqual(rest, {
        level: 4, baseScore: 4, score: 2, timerPenalty: 2, effects: effectsFor(4), competencyScores: { planning: 4 },
        nextCycleIndex: 1, nextDelaySeconds: null, timer: { wasOverdue: true, overdueSeconds: 121 },
        simTime: "10:00", optionText: "M1-c1: вариант 4",
      });
      const [row] = shift.rows();
      assert.equal(row.decision_key, "main_case:M1:1:0");
      assert.equal(row.score, 2);
      assert.equal(row.option_text, "M1-c1: вариант 4");
      assert.deepEqual(JSON.parse(row.raw_effects_json), effectsFor(4));
    });

    await check("decide: письмо без штрафа за просрочку", async () => {
      const shift = await createShift();
      const response = await shift.decide(pick("E1", 1, 5, overdue(500), "email"));
      assert.equal(response.body.score, 5);
      assert.equal(response.body.timerPenalty, 0);
    });

    await check("decide: повтор — тот же результат, одна строка, таймер первый", async () => {
      const shift = await createShift();
      const first = await shift.decide(pick("M1", 1, 3));
      const second = await shift.decide(pick("M1", 1, 3, overdue(400)));
      assert.equal(second.status, 200);
      assert.deepEqual(second.body, { ...first.body, replayed: true });
      assert.equal(shift.rows().length, 1);
    });

    await check("decide: одновременные одинаковые запросы дают одну строку", async () => {
      const shift = await createShift();
      const responses = await Promise.all(Array.from({ length: 6 }, () => shift.decide(pick("M1", 1, 3))));
      assert.deepEqual(responses.map((item) => item.status), [200, 200, 200, 200, 200, 200]);
      assert.equal(shift.rows().length, 1);
    });

    await check("decide: другой вариант — 409 и сохранённое решение", async () => {
      const shift = await createShift();
      await shift.decide(pick("M1", 1, 2));
      const response = await shift.decide(pick("M1", 1, 5));
      assert.equal(response.status, 409);
      assert.equal(response.body.code, "DECISION_ALREADY_MADE");
      assert.equal(response.body.decision.score, 2);
      assert.equal(response.body.decision.optionText, "M1-c1: вариант 2");
      assert.equal(shift.rows().length, 1);
    });

    await check("decide: без токена 401, с чужим 403", async () => {
      const [a, b] = [await createShift(), await createShift()];
      assert.equal((await a.decide(pick("M1", 1, 1), {})).status, 401);
      assert.equal((await a.decide(pick("M1", 1, 1), b.auth)).status, 403);
      assert.equal(a.rows().length, 0);
    });

    await check("decide: неизвестный вариант, чужой этап и невыбранный кейс — 404", async () => {
      const shift = await createShift({ selectedCaseIds: ["M1"], selectedChannelItemIds: { email: ["E1"], messenger: [], video: [] } });
      for (const body of [
        pick("M1", 1, 1, { optionId: "no-such" }),
        pick("M1", 2, 1, { optionId: "M1-c1__option_1" }),
        pick("M1", 9, 1),
        pick("LOOP", 1, 1),
        pick("E2", 1, 1, {}, "email"),
      ]) {
        const response = await shift.decide(body);
        assert.equal(response.status, 404, JSON.stringify(body));
        assert.equal(response.body.code, "OPTION_NOT_IN_SESSION");
      }
      assert.equal(shift.rows().length, 0);
    });

    await check("decide: ветвление, __complete, isFinal и неактивный этап", async () => {
      const shift = await createShift();
      const branch = (await shift.decide(pick("BRANCH", 1, 5))).body;
      assert.deepEqual([branch.nextCycleIndex, branch.nextDelaySeconds], [2, 40]);
      assert.equal((await shift.decide(pick("M1", 1, 1))).body.nextCycleIndex, 1);
      assert.equal((await shift.decide(pick("DONE", 1, 1))).body.nextCycleIndex, null);
      assert.equal((await shift.decide(pick("FINAL", 1, 2))).body.nextCycleIndex, null);
      assert.equal((await shift.decide(pick("FINAL", 2, 2))).body.nextCycleIndex, null);
    });

    await check("decide: петля — повторный заход только после решения, ведущего в этап", async () => {
      const shift = await createShift();
      const early = await shift.decide(pick("LOOP", 1, 1, { visit: 1 }));
      assert.equal(early.status, 409);
      assert.equal(early.body.code, "CYCLE_NOT_REACHED");
      await shift.decide(pick("LOOP", 1, 2));
      await shift.decide(pick("LOOP", 2, 1)); // ведёт назад в этап 1
      assert.equal((await shift.decide(pick("LOOP", 1, 4, { visit: 1 }))).status, 200);
      assert.equal((await shift.decide(pick("LOOP", 1, 4, { visit: 2 }))).body.code, "CYCLE_NOT_REACHED");
      assert.equal((await shift.decide(pick("M1", 1, 4, { visit: 1 }))).body.code, "CYCLE_NOT_REACHED");
      assert.equal(shift.rows().length, 3);
    });

    await check("decide: правка контента и настроек после старта не меняет ответ", async () => {
      const shift = await createShift();
      const edited = mainCase("M1", [{ extra: { 2: { score: 5, effects: effectsFor(9), nextCycleId: "__complete" } } }, {}]);
      contentStorage.saveCase(edited as never);
      try {
        const body = (await shift.decide(pick("M1", 1, 3))).body;
        assert.deepEqual([body.score, body.effects, body.nextCycleIndex], [3, effectsFor(3), 1]);
      } finally {
        resetContent();
      }
    });

    await check("decide: завершённая смена — 409, повтор уже принятого проходит", async () => {
      const shift = await createShift();
      await shift.decide(pick("M1", 1, 3));
      await call("PATCH", `/api/sessions/${shift.id}`, { technicalStatus: "completed" }, shift.auth);
      const late = await shift.decide(pick("M1", 2, 3));
      assert.equal(late.status, 409);
      assert.equal(late.body.code, "SESSION_COMPLETED");
      const replay = await shift.decide(pick("M1", 1, 3));
      assert.equal(replay.status, 200);
      assert.equal(replay.body.replayed, true);
    });

    await check("decide: предел числа решений на смену", async () => {
      const shift = await createShift();
      sqlite.prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
         INSERT INTO session_answers
           (session_id, source_type, content_id, case_title, option_level, option_text, score, timestamp, sim_time)
         SELECT ?, 'main_case', 'M1', 'M1', 1, 't', 1, '2026-01-01T00:00:00.000Z', '10:00' FROM n`,
      ).run(shift.id);
      assert.equal((await shift.decide(pick("M1", 1, 3))).body.code, "SESSION_ANSWER_LIMIT");
    });

    await check("decide на смене v1: балл из снимка, эффекты и переход из текущего контента", async () => {
      const shift = await createShift();
      const row = sqlite.prepare("SELECT scoring_snapshot_json AS json FROM simulation_sessions WHERE id = ?").get(shift.id) as any;
      const snapshot = JSON.parse(row.json);
      snapshot.version = 1;
      delete snapshot.optionOrder;
      for (const item of Object.values<any>(snapshot.items)) {
        delete item.cycleMeta;
        for (const list of item.cycles) for (const option of list) {
          delete option.publicId; delete option.effects; delete option.nextCycleId; delete option.nextDelaySeconds;
        }
      }
      sqlite.prepare("UPDATE simulation_sessions SET scoring_snapshot_json = ? WHERE id = ?").run(JSON.stringify(snapshot), shift.id);
      contentStorage.saveCase(mainCase("M1", [{ extra: { 2: { score: 5, effects: effectsFor(9) } } }, {}]) as never);
      try {
        const body = (await shift.decide(pick("M1", 1, 3))).body;
        assert.deepEqual([body.score, body.effects, body.nextCycleIndex], [3, effectsFor(9), 1]);
      } finally {
        resetContent();
      }
    });

    await check("decide: сохранённый итог равен пересчёту по тем же решениям", async () => {
      const settings = { caseWeights: { M1: 30, LOOP: 70 }, timeInfluenceEnabled: true };
      contentStorage.updateSettings(settings);
      try {
        const shift = await createShift({ difficulty: "hard" });
        let totals: CompetencyTotals = {};
        const decisions = [];
        for (const body of [
          pick("M1", 1, 4, overdue(10)), pick("LOOP", 1, 2), pick("E1", 1, 5, overdue(500), "email"),
          pick("G1", 1, 3, overdue(121), "messenger"), pick("V1", 1, 1, {}, "video"),
        ]) {
          const answer = (await shift.decide(body)).body;
          totals = accumulateCompetencyTotals(totals, answer.competencyScores, body.contentId, body.sourceType as never, answer.score, settings);
          decisions.push({ caseId: body.contentId, sourceType: body.sourceType as never, score: answer.score, competencyScores: answer.competencyScores });
        }
        const expected = calculateSimulationScoreSummary({ decisions, difficulty: "hard", settings, competencyTotals: totals });
        const saved = await call("PUT", `/api/sessions/${shift.id}/result`, {}, shift.auth);
        assert.equal(saved.status, 200);
        assert.equal(saved.body.totalScore, expected.totalScore);
        assert.equal(saved.body.averageScore, expected.averageScore);
        assert.deepEqual(JSON.parse(saved.body.competencyAveragesJson), expected.competencyAverages);
        assert.equal(saved.body.scoreSource, "server");
      } finally {
        resetContent();
      }
    });

    // ── Клиент ─────────────────────────────────────────────────────────
    // Движок тянет звуки и картинки, которые понимает только сборщик: собираем его esbuild.
    const bundle = path.join(tempDir, "engine.mjs");
    const { build } = await import("esbuild");
    await build({
      stdin: {
        resolveDir: process.cwd(),
        contents: `
          export * from "./client/src/features/simulation-engine/SimulationProviderRuntime";
          export { setSimulationContentSnapshot } from "./client/src/lib/runtime-content";
          ${existsSync("client/src/features/simulation-engine/persistence/decision-errors.ts")
            ? 'export { classifyDecisionError } from "./client/src/features/simulation-engine/persistence/decision-errors";' : ""}
          export { ApiError } from "./client/src/lib/queryClient";
        `,
      },
      outfile: bundle, bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "silent",
      tsconfig: path.resolve("tsconfig.json"),
      alias: { "@assets": path.resolve("attached_assets") },
      loader: { ".mp3": "empty", ".png": "empty", ".jpg": "empty", ".svg": "empty", ".webp": "empty", ".css": "empty" },
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    });
    const engine = await import(pathToFileURL(bundle).href) as any;
    const { setSimulationContentSnapshot } = engine;

    /** Смена в движке участника с одним открытым звонком по кейсу. */
    async function engineWithCall(caseId: string) {
      const content = (await call("GET", "/api/simulation-content")).body;
      setSimulationContentSnapshot(content, content.settings);
      let state = engine.reducer(engine.getInitialState(), {
        type: "BOOTSTRAP_SIMULATION",
        payload: {
          participantName: "e2e", selectedCaseIds: [caseId], timeLimit: 60,
          enabledChannels: { audio: false, email: false, messenger: false, video: false },
        },
      });
      state = engine.reducer({ ...state, sessionId: 1, elapsedSeconds: state.nextSignalAt }, { type: "FIRE_SIGNAL" });
      return state;
    }
    const submit = (state: any, index = 0) => engine.reducer(state, {
      type: "SUBMIT_DECISION",
      payload: {
        sourceType: "main_case", contentId: state.activeSignals[0].caseId, signal: state.activeSignals[0],
        option: state.activeSignals[0].options[index], timestamp: "2026-01-01T00:00:00.000Z",
      },
    });
    const serverAnswer = (pending: any, extra: Record<string, unknown> = {}) => ({
      optionId: pending.body.optionId, optionText: "текст", level: 4, baseScore: 4, score: 4, timerPenalty: 0,
      effects: effectsFor(1), competencyScores: { planning: 4 }, nextCycleIndex: 1, nextDelaySeconds: 30,
      timer: pending.body.details.timer, timestamp: "2026-01-02T00:00:00.000Z", simTime: "11:11", ...extra,
    });

    await check("клиент: выбор фиксирует время, ничего не считает и не принимает второй клик", async () => {
      const state = await engineWithCall("M1");
      const pending = submit(state);
      assert.equal(pending.decisions.length, 0);
      assert.deepEqual(pending.metrics, state.metrics);
      assert.equal(pending.pendingDecision.body.visit, 0);
      assert.equal(pending.pendingDecision.body.cycle, 1);
      assert.equal(pending.pendingDecision.body.optionId, state.activeSignals[0].options[0].id);
      assert.equal(pending.pendingDecision.body.simTime, state.simDateTime);
      assert.ok(!("score" in pending.pendingDecision.body));
      assert.equal(submit(pending, 1), pending);
    });

    await check("клиент: ответ сервера применяется со временем клика", async () => {
      const pending = submit(await engineWithCall("M1"));
      const later = { ...pending, elapsedSeconds: pending.elapsedSeconds + 900, simDateTime: "17:00" };
      const done = engine.reducer(later, { type: "RESOLVE_DECISION", payload: serverAnswer(pending.pendingDecision) });
      assert.equal(done.pendingDecision, null);
      const [decision] = done.decisions;
      assert.equal(decision.timestamp, "2026-01-01T00:00:00.000Z");
      assert.equal(decision.simTime, pending.simDateTime);
      assert.deepEqual(decision.timer, pending.pendingDecision.body.details.timer);
      assert.equal(decision.score, 4);
      assert.deepEqual(decision.competencyScores, { planning: 4 });
      assert.deepEqual(done.caseQueue, [1]);
      assert.equal(done.nextSignalAt, pending.pendingDecision.at.elapsedSeconds + 30);
    });

    await check("клиент: пока ответ не принят, смена сама не завершается", async () => {
      const pending = submit(await engineWithCall("DONE"));
      const emptied = { ...pending, activeSignals: [], caseQueue: [] };
      assert.equal(engine.shouldAutoCompleteSimulation(emptied), false);
      assert.equal(engine.shouldAutoCompleteSimulation({ ...emptied, pendingDecision: null }), true);
      const dropped = engine.reducer(pending, { type: "DROP_DECISION" });
      assert.equal(dropped.pendingDecision, null);
      assert.equal(dropped.activeSignals.length, 1);
    });

    await check("клиент: какие ошибки отправки повторять", async () => {
      const { classifyDecisionError, ApiError } = engine;
      assert.equal(classifyDecisionError(new TypeError("fetch failed")), "retry");
      for (const status of [408, 429, 500, 502, 503]) assert.equal(classifyDecisionError(new ApiError("x", status)), "retry", String(status));
      for (const status of [401, 403]) assert.equal(classifyDecisionError(new ApiError("x", status)), "access", String(status));
      assert.equal(classifyDecisionError(new ApiError("x", 409, { code: "DECISION_ALREADY_MADE" })), "already");
      for (const status of [400, 404, 409]) assert.equal(classifyDecisionError(new ApiError("x", status)), "drop", String(status));
    });
  } finally {
    stopServer(server.child);
    await new Promise((resolve) => setTimeout(resolve, 300));
    sqlite.close();
    rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  console.log(`\ndecide: passed ${passed}, failed ${failures.length}`);
  if (failures.length > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
