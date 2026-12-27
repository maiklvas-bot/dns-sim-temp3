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
import WebSocket from "ws";
import { accumulateCompetencyTotals, calculateSimulationScoreSummary, type CompetencyTotals } from "../shared/simulation-scoring";

const tempDir = mkdtempSync(path.join(os.tmpdir(), "dns-decide-"));
process.env.SQLITE_PATH = path.join(tempDir, "decide.db");
/** Тот же секрет, что у тестового сервера: публичные id вариантов считаются им. */
const SESSION_SECRET = "decide-check-session-secret-000000000000000";
process.env.SESSION_SECRET = SESSION_SECRET;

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
      SESSION_SECRET,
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

  const { publicOptionId } = await import("../server/option-id");
  const realId = (contentId: string, cycle: number, option: number, sourceType = "main_case") =>
    sourceType === "main_case" ? `${contentId}-c${cycle}__option_${option}` : `${contentId}__option_${option}`;
  const pick = (contentId: string, cycle: number, option: number, extra: Record<string, unknown> = {}, sourceType = "main_case") => ({
    sourceType, contentId, cycle, visit: 0,
    optionId: publicOptionId(sourceType as never, contentId, realId(contentId, cycle, option, sourceType)),
    caseTitle: contentId, simTime: "10:00",
    details: { channelLabel: "Звонок", responsibility: "r", zoneLabel: "z", timer: null },
    ...extra,
  });
  /**
   * Правка контента из теста, пока сервер пишет в ту же базу: транзакция «прочитал,
   * затем пишу» может получить SQLITE_BUSY сразу, без ожидания — повторяем.
   */
  async function saveCase(item: unknown) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        contentStorage.saveCase(item as never);
        return;
      } catch (error) {
        if (attempt >= 20 || !/database is locked/.test(String(error))) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }
  const overdue = (seconds: number) => ({ details: { timer: { wasOverdue: true, overdueSeconds: seconds } } });
  const resetContent = async () => {
    await saveCase(mainCase("M1"));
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
      await saveCase(edited);
      try {
        const body = (await shift.decide(pick("M1", 1, 3))).body;
        assert.deepEqual([body.score, body.effects, body.nextCycleIndex], [3, effectsFor(3), 1]);
      } finally {
        await resetContent();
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

    const statusOf = (id: number) =>
      sqlite.prepare("SELECT technical_status AS status, completed_at AS completedAt FROM simulation_sessions WHERE id = ?").get(id) as any;
    const toV1 = (id: number) =>
      sqlite.prepare("UPDATE simulation_sessions SET scoring_snapshot_json = json_set(scoring_snapshot_json, '$.version', 1) WHERE id = ?").run(id);

    await check("PATCH не возвращает завершённую смену в работу", async () => {
      const shift = await createShift();
      await shift.decide(pick("M1", 1, 3));
      const patch = (body: Record<string, unknown>) => call("PATCH", `/api/sessions/${shift.id}`, body, shift.auth);
      assert.equal((await patch({ technicalStatus: "completed", completedAt: "2026-01-01T10:00:00.000Z" })).status, 200);
      for (const body of [{ technicalStatus: "in_progress", completedAt: null }, { status: "in_progress" }, { technicalStatus: "cancelled" }]) {
        const response = await patch(body);
        assert.equal(response.status, 409, JSON.stringify(body));
        assert.equal(response.body.code, "SESSION_COMPLETED");
      }
      // Повторное завершение и запоздавшее прерывание ничего не меняют.
      for (const body of [{ technicalStatus: "completed" }, {}, { technicalStatus: "interrupted" }]) {
        assert.equal((await patch(body)).status, 200, JSON.stringify(body));
      }
      assert.deepEqual(statusOf(shift.id), { status: "completed", completedAt: "2026-01-01T10:00:00.000Z" });
      assert.equal((await shift.decide(pick("M1", 2, 3))).body.code, "SESSION_COMPLETED");
      assert.equal(shift.rows().length, 1);
    });

    await check("прерванная смена по-прежнему возвращается в работу", async () => {
      const shift = await createShift();
      const patch = (technicalStatus: string) => call("PATCH", `/api/sessions/${shift.id}`, { technicalStatus }, shift.auth);
      await patch("interrupted");
      assert.equal((await patch("in_progress")).status, 200);
      assert.equal(statusOf(shift.id).status, "in_progress");
      assert.equal((await shift.decide(pick("M1", 1, 3))).status, 200);
    });

    await check("/answers не дописывает ответ в завершённую смену v1", async () => {
      const shift = await createShift();
      toV1(shift.id);
      await call("PATCH", `/api/sessions/${shift.id}`, { technicalStatus: "completed" }, shift.auth);
      const response = await call("POST", `/api/sessions/${shift.id}/answers`, {
        sourceType: "main_case", contentId: "M1", cycle: 1, optionId: "M1-c1__option_5", optionText: "M1-c1: вариант 5",
      }, shift.auth);
      assert.equal(response.status, 409, JSON.stringify(response.body));
      assert.equal(response.body.code, "SESSION_COMPLETED");
      assert.equal(shift.rows().length, 0);
    });

    const resultOf = (id: number) => sqlite.prepare(
      "SELECT total_score, average_score, final_metrics_json, timers_json, pauses_json FROM session_results WHERE session_id = ?",
    ).get(id) as any;
    const metricCount = (id: number) =>
      (sqlite.prepare("SELECT COUNT(*) AS n FROM session_metrics WHERE session_id = ?").get(id) as any).n;
    const summary = (pauses: unknown[], extra: Record<string, unknown> = {}) =>
      ({ finalMetrics: { nps: 50 }, timers: [{ title: "a" }], pauses, ...extra });
    const forged = summary([], { finalMetrics: { nps: 99 }, timers: [] });

    await check("после завершения PUT /result и /metrics не меняют паузы, таймеры и показатели", async () => {
      const shift = await createShift();
      await shift.decide(pick("M1", 1, 3));
      const put = (body: unknown) => call("PUT", `/api/sessions/${shift.id}/result`, body, shift.auth);
      assert.equal((await put(summary([{ durationSeconds: 100 }]))).status, 200);
      assert.equal((await call("PATCH", `/api/sessions/${shift.id}`, { technicalStatus: "completed" }, shift.auth)).status, 200);
      assert.equal(statusOf(shift.id).status, "completed");
      const before = resultOf(shift.id);
      assert.equal((await put(forged)).status, 200);
      assert.deepEqual(resultOf(shift.id), before);
      const metrics = await call("POST", `/api/sessions/${shift.id}/metrics`, { queue: 1 }, shift.auth);
      assert.equal(metrics.status, 409);
      assert.equal(metricCount(shift.id), 0);
    });

    const sixPauses = Array.from({ length: 6 }, () => ({ durationSeconds: 1 }));
    const completedAt = "2026-01-01T10:00:00.000Z";

    await check("паузы на сервере работают как в main", async () => {
      const shift = await createShift();
      await shift.decide(pick("M1", 1, 3));
      const patch = (body: Record<string, unknown>) => call("PATCH", `/api/sessions/${shift.id}`, body, shift.auth);
      assert.equal((await call("PUT", `/api/sessions/${shift.id}/result`, summary(sixPauses), shift.auth)).status, 200);
      assert.equal(statusOf(shift.id).status, "in_progress");
      assert.equal((await patch({ technicalStatus: "interrupted", completedAt })).status, 200);
      assert.deepEqual(statusOf(shift.id), { status: "interrupted", completedAt });
      assert.equal((await patch({ technicalStatus: "in_progress", completedAt: null })).status, 200);
      assert.equal((await shift.decide(pick("M1", 2, 3))).status, 200);
    });

    await check("смена без снимка с шестью паузами продолжается после восстановления", async () => {
      const shift = await createShift();
      sqlite.prepare("UPDATE simulation_sessions SET scoring_snapshot_json = NULL WHERE id = ?").run(shift.id);
      const patch = (technicalStatus: string) => call("PATCH", `/api/sessions/${shift.id}`, { technicalStatus }, shift.auth);
      assert.equal((await call("PUT", `/api/sessions/${shift.id}/result`, summary(sixPauses), shift.auth)).status, 200);
      assert.equal((await patch("interrupted")).status, 200);
      assert.equal((await call("POST", `/api/live-sessions/recover/${shift.id}`, {}, staff)).status, 200);
      assert.equal((await patch("interrupted")).status, 200);
      assert.equal((await patch("in_progress")).status, 200);
    });

    await check("PUT /result с другими решениями на завершённой смене v1 — 409", async () => {
      const shift = await createShift();
      toV1(shift.id);
      const decision = (option: number) =>
        ({ sourceType: "main_case", contentId: "M1", cycle: 1, optionId: realId("M1", 1, option) });
      const put = (option: number) =>
        call("PUT", `/api/sessions/${shift.id}/result`, summary([], { decisions: [decision(option)] }), shift.auth);
      assert.equal((await put(2)).status, 200);
      assert.equal((await call("PATCH", `/api/sessions/${shift.id}`, { technicalStatus: "completed" }, shift.auth)).status, 200);
      const before = resultOf(shift.id);
      assert.equal((await put(2)).status, 200);
      const changed = await put(5);
      assert.equal(changed.status, 409, JSON.stringify(changed.body));
      assert.equal(changed.body.code, "SESSION_COMPLETED");
      assert.deepEqual(resultOf(shift.id), before);
    });

    await check("decide: на следующий этап ведёт только принятое решение", async () => {
      const shift = await createShift();
      const notReached = async (contentId: string, cycle: number) => {
        const response = await shift.decide(pick(contentId, cycle, 3));
        assert.equal(response.status, 409, `${contentId}:${cycle} ${JSON.stringify(response.body)}`);
        assert.equal(response.body.code, "CYCLE_NOT_REACHED");
      };
      await notReached("M1", 2);
      await shift.decide(pick("BRANCH", 1, 5)); // сразу в третий этап
      await notReached("BRANCH", 2);
      assert.equal((await shift.decide(pick("BRANCH", 3, 3))).status, 200);
      await shift.decide(pick("DONE", 1, 1)); // __complete
      await notReached("DONE", 2);
      await shift.decide(pick("FINAL", 1, 2)); // isFinal
      await notReached("FINAL", 2);
      assert.equal(shift.rows().length, 4);
    });

    await check("decide: в старой и восстановленной смене этапы не проверяются", async () => {
      const old = await createShift();
      toV1(old.id);
      assert.equal((await old.decide(pick("M1", 2, 3))).status, 200);
      // Восстановление ставит в очередь все неотвеченные этапы, и участник их увидит.
      const shift = await createShift();
      assert.equal((await call("POST", `/api/live-sessions/recover/${shift.id}`, {}, staff)).status, 200);
      assert.equal((await shift.decide(pick("M1", 2, 3))).status, 200);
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
      await saveCase(mainCase("M1", [{ extra: { 2: { score: 5, effects: effectsFor(9) } } }, {}]));
      try {
        const body = (await shift.decide(pick("M1", 1, 3))).body;
        assert.deepEqual([body.score, body.effects, body.nextCycleIndex], [3, effectsFor(9), 1]);
      } finally {
        await resetContent();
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
        const saved = await call("PUT", `/api/sessions/${shift.id}/result`, {
          totalScore: 100, averageScore: 5, competencyAverages: { planning: 5 },
          decisions: [{ sourceType: "main_case", contentId: "M1", cycle: 2, optionId: "M1-c2__option_5", optionText: "M1-c2: вариант 5" }],
        }, shift.auth);
        // Присланный список решений сервер v2 игнорирует.
        assert.equal(saved.status, 200);
        assert.equal(saved.body.totalScore, expected.totalScore);
        assert.equal(saved.body.averageScore, expected.averageScore);
        assert.deepEqual(JSON.parse(saved.body.competencyAveragesJson), expected.competencyAverages);
        assert.equal(saved.body.scoreSource, "server");
      } finally {
        await resetContent();
      }
    });

    // ── Что видит участник ─────────────────────────────────────────────
    const allOptions = (content: any): any[] => [
      ...content.cases.flatMap((item: any) => item.cycles.flatMap((cycle: any) => cycle.options)),
      ...[...content.emailCases, ...content.messengerCases, ...content.videoCases].flatMap((item: any) => item.options),
    ];

    for (const [who, headers] of [["без входа", {}], ["со входом сотрудника", staff]] as const) {
      await check(`публичный контент ${who}: у варианта только id, text, status`, async () => {
        const content = (await call("GET", "/api/simulation-content", undefined, headers)).body;
        assert.ok(!JSON.stringify(content).includes("СЕКРЕТ"));
        const list = allOptions(content);
        assert.ok(list.length > 0);
        for (const option of list) {
          assert.deepEqual(Object.keys(option).sort(), ["id", "status", "text"]);
          assert.match(option.id, /^o_[A-Za-z0-9_-]{22}$/);
        }
        assert.ok(!JSON.stringify(content).includes("option_"), "настоящий id");
        for (const item of content.cases) {
          assert.deepEqual([item.primaryCompetencies, item.secondaryCompetencies], [[], []]);
          for (const cycle of item.cycles) {
            assert.deepEqual(cycle.options.map((o: any) => o.id), cycle.options.map((o: any) => o.id).sort(), "порядок по id");
          }
        }
        for (const item of [...content.emailCases, ...content.messengerCases, ...content.videoCases]) {
          assert.equal(item.primaryCompetency, "");
          assert.deepEqual(item.options.map((o: any) => o.id), item.options.map((o: any) => o.id).sort());
        }
        // Порядок не повторяет уровни.
        const levels = allOptions(content).map((o: any) => Number(o.text.at(-1)));
        assert.ok(levels.some((level, index) => index % 5 && level < levels[index - 1]), "порядок по уровню");
        const draft = content.cases.find((item: any) => item.id === "FINAL").cycles[2];
        assert.deepEqual([draft.situation, draft.signal.content, draft.options, draft.status], ["", "", [], "draft"]);
      });
    }

    await check("/api/staff/content отдаёт полный контент", async () => {
      const content = (await call("GET", "/api/staff/content", undefined, staff)).body;
      const m1 = content.cases.find((item: any) => item.id === "M1");
      assert.equal(m1.hiddenCause, "СЕКРЕТ: причина");
      assert.deepEqual(m1.primaryCompetencies, ["planning"]);
      assert.deepEqual([m1.cycles[0].options[4].id, m1.cycles[0].options[4].score], ["M1-c1__option_5", 5]);
      assert.equal(content.emailCases[0].primaryCompetency, "planning");
      assert.equal((await call("GET", "/api/staff/content")).status, 401);
    });

    await check("decide на смене v2 не принимает настоящий id варианта", async () => {
      const shift = await createShift();
      for (const [contentId, sourceType] of [["M1", "main_case"], ["E1", "email"], ["G1", "messenger"], ["V1", "video"]]) {
        const response = await shift.decide({ ...pick(contentId, 1, 5, {}, sourceType), optionId: realId(contentId, 1, 5, sourceType) });
        assert.equal(response.status, 404, `${contentId} ${JSON.stringify(response.body)}`);
        assert.equal(response.body.code, "OPTION_NOT_IN_SESSION");
      }
      assert.equal(shift.rows().length, 0);
    });

    await check("/answers на смене v2 — 409 SESSION_USE_DECIDE", async () => {
      const shift = await createShift();
      for (const optionId of ["M1-c1__option_1", "M1-c1__option_5"]) {
        const response = await call("POST", `/api/sessions/${shift.id}/answers`,
          { sourceType: "main_case", contentId: "M1", cycle: 1, optionId }, shift.auth);
        assert.equal(response.status, 409);
        assert.equal(response.body.code, "SESSION_USE_DECIDE");
        assert.ok(!("score" in response.body));
      }
      assert.equal(shift.rows().length, 0);
    });

    await check("PUT /result с выдуманными decisions не меняет итог", async () => {
      const shift = await createShift();
      await shift.decide(pick("M1", 1, 1));
      const forged = {
        totalScore: 100, averageScore: 5,
        decisions: [1, 2].map((cycle) => ({ sourceType: "main_case", contentId: "M1", cycle, optionId: `M1-c${cycle}__option_5`, optionText: "x" })),
      };
      const saved = await call("PUT", `/api/sessions/${shift.id}/result`, forged, shift.auth);
      assert.deepEqual([saved.body.totalScore, saved.body.averageScore], [1, 1]);
      // Следующее решение досчитывает сохранённый итог.
      await shift.decide(pick("M1", 2, 3));
      const row = sqlite.prepare("SELECT total_score AS total FROM session_results WHERE session_id = ?").get(shift.id) as any;
      assert.equal(row.total, 4);
    });

    await check("без protocol: 2 смена не создаётся — 426", async () => {
      const config = await createLive();
      const before = (sqlite.prepare("SELECT count(*) AS n FROM simulation_sessions").get() as any).n;
      for (const protocol of [undefined, 1]) {
        const response = await call("POST", "/api/sessions", {
          protocol, participantName: "Участник",
          live: { liveSessionId: config.liveSessionId, accessCode: config.accessCode },
        });
        assert.equal(response.status, 426);
        assert.equal(response.body.message, "Обновите страницу");
      }
      assert.equal((sqlite.prepare("SELECT count(*) AS n FROM simulation_sessions").get() as any).n, before);
    });

    await check("сотрудник видит версию порядка вариантов, участник — нет", async () => {
      const shift = await createShift();
      const read = await call("GET", `/api/staff/results/${shift.id}`, undefined, staff);
      assert.equal(read.body.session.optionOrder, "shuffled-v1");
      sqlite.prepare("UPDATE simulation_sessions SET scoring_snapshot_json = NULL WHERE id = ?").run(shift.id);
      assert.equal((await call("GET", `/api/staff/results/${shift.id}`, undefined, staff)).body.session.optionOrder, null);
    });

    await check("старый live-снимок отдаётся без баллов", async () => {
      const config = await createLive();
      const full = (await call("GET", "/api/staff/content", undefined, staff)).body;
      const options = full.cases.find((item: any) => item.id === "M1").cycles[0].options;
      const state = { isRunning: true, decisions: [] as unknown[], activeSignals: [{ id: "s1", caseId: "M1", options }] };
      await call("POST", `/api/live-sessions/${config.liveSessionId}/student-sync`, {
        accessCode: config.accessCode, snapshot: { liveSessionId: config.liveSessionId, updatedAt: 1, state },
      });
      for (const response of [
        await call("POST", "/api/live-sessions/join", { accessCode: config.accessCode }),
        await call("GET", `/api/live-sessions/${config.liveSessionId}?accessCode=${config.accessCode}`),
      ]) {
        const [signal] = response.body.snapshot.state.activeSignals;
        assert.equal(signal.options.length, 5);
        for (const option of signal.options) assert.deepEqual(Object.keys(option).sort(), ["id", "status", "text"]);
      }
    });

    // ── Смена по коду оценщика ─────────────────────────────────────────
    const open = (config: any, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
      call("POST", "/api/sessions", {
        protocol: 2, live: { liveSessionId: config.liveSessionId, accessCode: config.accessCode }, ...extra,
      }, headers);
    const sessionCount = () => (sqlite.prepare("SELECT count(*) AS n FROM simulation_sessions").get() as any).n as number;

    await check("без кода участник смену не создаёт, сотрудник — как раньше", async () => {
      const before = sessionCount();
      const response = await call("POST", "/api/sessions", { protocol: 2, participantName: "x", selectedCaseIds: ["M1"] });
      assert.equal(response.status, 403);
      assert.equal(response.body.code, "LIVE_CODE_REQUIRED");
      assert.match(response.body.message, /по коду оценщика/);
      assert.equal(sessionCount(), before);
      assert.equal((await call("POST", "/api/sessions", { protocol: 2, selectedCaseIds: ["M1"] }, staff)).status, 200);
    });

    await check("неверный код и код чужой live-сессии — 403", async () => {
      const [a, b] = [await createLive(), await createLive()];
      for (const live of [
        { liveSessionId: a.liveSessionId, accessCode: "WRONG1" },
        { liveSessionId: a.liveSessionId, accessCode: b.accessCode },
      ]) {
        const response = await call("POST", "/api/sessions", { protocol: 2, live });
        assert.equal(response.status, 403, JSON.stringify(response.body));
        assert.equal(response.body.code, "LIVE_CODE_INVALID");
      }
    });

    await check("состав, сложность, время и имя берутся из live-сессии, а не из тела", async () => {
      const config = await createLive({
        participantName: "По коду", difficulty: "hard", selectedCaseIds: ["M1"], timeLimit: 30, assessorName: "Оценщик",
        enabledChannels: { audio: true, email: true, messenger: false, video: false },
        selectedChannelItemIds: { email: ["E1"], messenger: [], video: [] },
      });
      const created = await open(config, {
        participantName: "Подмена", difficulty: "easy", selectedCaseIds: CASE_IDS, timeLimit: 600, assessorName: "Сам себе",
        enabledChannels: { email: true, messenger: true, video: true },
        selectedChannelItemIds: { email: ["E2"], messenger: [], video: [] }, isTestMode: true, speedMultiplier: 10,
      });
      assert.equal(created.status, 200, JSON.stringify(created.body));
      const row = sqlite.prepare("SELECT * FROM simulation_sessions WHERE id = ?").get(created.body.id) as any;
      assert.deepEqual(
        [row.participant_name, row.difficulty, row.selected_case_ids_json, row.time_limit, row.evaluator_name, row.is_test_mode, row.speed_multiplier],
        ["По коду", "hard", '["M1"]', 30, "Оценщик", 0, 1],
      );
      assert.deepEqual(Object.keys(JSON.parse(row.scoring_snapshot_json).items).sort(), ["email:E1", "main_case:M1"]);
    });

    await check("два создания с одним кодом — одна смена, старый токен не работает", async () => {
      const first = await createShift();
      await first.decide(pick("M1", 1, 3));
      const before = sessionCount();
      const again = await open(first.config);
      assert.equal(again.status, 200);
      assert.equal(again.body.id, first.id);
      assert.equal(sessionCount(), before);
      assert.equal((await first.decide(pick("M1", 2, 3))).status, 403);
      const auth = { "X-Simulation-Token": again.body.sessionToken as string };
      assert.equal((await first.decide(pick("M1", 1, 3), auth)).body.replayed, true);
      assert.equal((await first.decide(pick("M1", 1, 5), auth)).body.code, "DECISION_ALREADY_MADE");
    });

    await check("привязка сохраняется на сервере и не отдаётся наружу", async () => {
      const shift = await createShift();
      await new Promise((resolve) => setTimeout(resolve, 400));
      const stored = sqlite.prepare("SELECT payload FROM app_live_sessions WHERE live_session_id = ?").get(shift.live.liveSessionId) as any;
      assert.equal(JSON.parse(stored.payload).runtimeSessionId, shift.id);
      for (const response of [
        await call("POST", "/api/live-sessions/join", { accessCode: shift.live.accessCode }),
        await call("GET", `/api/live-sessions/${shift.live.liveSessionId}?accessCode=${shift.live.accessCode}`),
        await call("GET", `/api/live-sessions/${shift.live.liveSessionId}`, undefined, staff),
      ]) {
        assert.equal(response.status, 200);
        assert.ok(!JSON.stringify(response.body).includes("runtimeSessionId"));
      }
    });

    await check("reset оценщика очищает привязку", async () => {
      const shift = await createShift();
      const url = `${baseUrl.replace("http", "ws")}/ws/live?liveSessionId=${shift.live.liveSessionId}&role=assessor`;
      const socket = new WebSocket(url, { headers: { Cookie: staff.Cookie } });
      await new Promise((resolve, reject) => { socket.once("message", resolve); socket.once("error", reject); });
      const reset = new Promise<void>((resolve) => socket.on("message", (raw) => {
        if (JSON.parse(String(raw)).type === "reset") resolve();
      }));
      socket.send(JSON.stringify({ type: "reset" }));
      await reset;
      socket.close();
      const next = await open(shift.config);
      assert.equal(next.status, 200);
      assert.notEqual(next.body.id, shift.id);
    });

    await check("восстановленная live-сессия отдаёт ту же смену", async () => {
      const shift = await createShift();
      await shift.decide(pick("M1", 1, 3));
      const recovered = await call("POST", `/api/live-sessions/recover/${shift.id}`, {}, staff);
      assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
      assert.ok(!JSON.stringify(recovered.body).includes("runtimeSessionId"));
      assert.ok(!("runtimeSessionId" in recovered.body.config));
      const reopened = await open(recovered.body.config);
      assert.equal(reopened.body.id, shift.id);
      assert.equal(shift.rows().length, 1);
    });

    await check("создание и чтение смены участником не отдают настоящий id и порядок вариантов", async () => {
      const config = await createLive();
      const created = await open(config);
      const auth = { "X-Simulation-Token": created.body.sessionToken as string };
      const read = await call("GET", `/api/sessions/${created.body.id}`, undefined, auth);
      const content = await call("GET", "/api/simulation-content");
      const responses = [
        [created, 200],
        [read, 200],
        [await call("POST", "/api/live-sessions/join", { accessCode: config.accessCode }), 200],
        [await call("GET", `/api/live-sessions/${config.liveSessionId}?accessCode=${config.accessCode}`), 200],
        [content, 200],
        [await call("POST", `/api/sessions/${created.body.id}/decide`, { ...pick("M1", 1, 5), optionId: "o_unknown" }, auth), 404],
      ] as const;
      for (const [response, status] of responses) {
        const text = JSON.stringify(response.body);
        assert.equal(response.status, status, text.slice(0, 300));
        assert.ok(!text.includes("__option_"), text.slice(0, 300));
        assert.ok(!text.includes("optionOrder") && !text.includes("shuffled"), text.slice(0, 300));
      }
      assert.equal(responses[5][0].body.code, "OPTION_NOT_IN_SESSION");
      assert.equal(read.body.id, created.body.id);
      assert.ok(content.body.cases.length > 0);
    });

    await check("код доступа не зависит от Math.random", async () => {
      const { LiveSessionService } = await import("../server/live-session-service");
      const Database = (await import("better-sqlite3")).default;
      const service = new LiveSessionService({ sqlite: new Database(":memory:"), storePath: path.join(tempDir, "live.json") });
      const random = Math.random;
      let calls = 0;
      // Постоянное значение в пределах кода: прежний генератор дал бы коды из одной буквы.
      Math.random = () => (Math.floor(calls++ / 6) % 30) / 32;
      try {
        const codes = Array.from({ length: 5 }, () => service.createSession({ participantName: "x" } as never).accessCode);
        assert.ok(codes.every((code) => /^[A-HJ-NP-Z2-9]{6}$/.test(code)), codes.join());
        assert.ok(codes.some((code) => new Set(code).size > 1), codes.join());
      } finally {
        Math.random = random;
        service.flushPersistence();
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
          export * from "./client/src/features/simulation-engine/scheduling/case-scheduler";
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

    await check("клиент: порядок вариантов не меняется при перезагрузке и различается между сменами", () => {
      const list = [1, 2, 3, 4, 5].map((n) => ({ id: `o_${n}abcdefgh`, text: String(n) }));
      const order = (sessionId: number, options = list) =>
        engine.orderOptionsForShift(options, sessionId, "M1", 1).map((o: any) => o.text).join("");
      assert.equal(order(7), order(7, [...list].reverse()));
      const orders = Array.from({ length: 40 }, (_, n) => order(n + 1));
      assert.ok(new Set(orders).size > 20, `разных порядков ${new Set(orders).size}`);
      for (let place = 0; place < 5; place += 1) {
        assert.equal(new Set(orders.map((item) => item[place])).size, 5, `на месте ${place + 1} бывают все варианты`);
      }
    });

    await check("клиент: какие ошибки отправки повторять", async () => {
      const { classifyDecisionError, ApiError } = engine;
      assert.equal(classifyDecisionError(new TypeError("fetch failed")), "retry");
      for (const status of [408, 429, 500, 502, 503]) assert.equal(classifyDecisionError(new ApiError("x", status)), "retry", String(status));
      for (const status of [401, 403]) assert.equal(classifyDecisionError(new ApiError("x", status)), "access", String(status));
      assert.equal(classifyDecisionError(new ApiError("x", 409, { code: "DECISION_ALREADY_MADE" })), "already");
      for (const status of [400, 404, 409]) assert.equal(classifyDecisionError(new ApiError("x", status)), "drop", String(status));
    });

    await check("клиент: потерянный ответ повторяется тем же телом и даёт одну запись", async () => {
      const { startDecisionSending } = await import("../client/src/features/simulation-engine/persistence/decision-sender");
      const { ApiError } = engine;
      const shift = await createShift();
      const sent: string[] = [];
      const offline: number[] = [];
      const saved = await new Promise<any>((resolve, reject) => {
        startDecisionSending({
          body: pick("M1", 1, 4) as never,
          send: async (body) => {
            sent.push(JSON.stringify(body));
            const response = await shift.decide(body as never);
            // Сервер ответ принял и записал, а до клиента он не дошёл.
            if (sent.length === 1) throw new TypeError("fetch failed");
            if (response.status !== 200) throw new ApiError(response.body.message, response.status, response.body);
            return response.body;
          },
          delayMs: () => 1,
          onOffline: () => offline.push(sent.length),
          onSaved: resolve,
          onRejected: (message) => reject(new Error(message)),
          onAccessLost: () => reject(new Error("access")),
        });
      });
      assert.equal(sent.length, 2);
      assert.equal(sent[0], sent[1]);
      assert.deepEqual(offline, [1]);
      assert.equal(saved.replayed, true);
      assert.deepEqual(shift.rows().map((row) => row.decision_key), ["main_case:M1:1:0"]);
    });

    await check("клиент: опрос входа останавливается после 404 и 429, при обрыве сети продолжается", async () => {
      const { startJoinPolling } = await import("../client/src/features/simulation-engine/persistence/join-polling");
      const run = async (error: unknown) => {
        let calls = 0;
        const messages: string[] = [];
        const stop = startJoinPolling({
          join: async () => { calls += 1; throw error; },
          onSession: () => {}, isDone: () => false, onStop: (message) => messages.push(message), intervalMs: 5,
        });
        await new Promise((resolve) => setTimeout(resolve, 60));
        stop();
        return { calls, messages };
      };
      for (const status of [404, 429]) {
        const result = await run(Object.assign(new Error("x"), { status }));
        assert.equal(result.calls, 1, String(status));
        assert.equal(result.messages.length, 1, String(status));
      }
      const network = await run(new TypeError("fetch failed"));
      assert.ok(network.calls > 2);
      assert.deepEqual(network.messages, []);
    });

    await check("клиент: код матча ЗРД не тратит попытку live-входа", async () => {
      const { joinByCode } = await import("../client/src/lib/join-by-code");
      const calls: string[] = [];
      const notFound = Object.assign(new Error("x"), { status: 404 });
      const zrd = await joinByCode({ joinZrd: async () => { calls.push("zrd"); return "seat"; }, joinLive: async () => { calls.push("live"); return "s"; } });
      assert.deepEqual([zrd, calls], [{ kind: "zrd", seat: "seat" }, ["zrd"]]);
      const live = await joinByCode({ joinZrd: async () => { throw notFound; }, joinLive: async () => "s" });
      assert.deepEqual(live, { kind: "live", session: "s" });
      const limited = Object.assign(new Error("x"), { status: 429 });
      await assert.rejects(joinByCode({ joinZrd: async () => { throw notFound; }, joinLive: async () => { throw limited; } }), (error) => error === limited);
    });

    // Коды для проверки лимита заводим до того, как он исчерпан.
    const accepted = await createLive();
    const fresh = await createLive();
    assert.equal((await call("POST", "/api/live-sessions/join", { accessCode: accepted.accessCode })).status, 200);

    // Последним: после него лимит исчерпан.
    await check("неудачные попытки кода ограничены отдельно для join и создания", async () => {
      const config = await createLive();
      for (const [pathname, body] of [
        ["/api/live-sessions/join", { accessCode: "WRONG1" }],
        ["/api/sessions", { protocol: 2, live: { liveSessionId: config.liveSessionId, accessCode: "WRONG1" } }],
      ] as const) {
        let status = 0;
        for (let attempt = 0; attempt < 110 && status !== 429; attempt += 1) status = (await call("POST", pathname, body)).status;
        assert.equal(status, 429, pathname);
      }
    });

    await check("опрос уже принятого кода попыткой не считается", async () => {
      // Лимит входа уже исчерпан предыдущей проверкой.
      const join = (accessCode: string) => call("POST", "/api/live-sessions/join", { accessCode });
      assert.equal((await join(accepted.accessCode)).status, 200);
      assert.equal((await join(fresh.accessCode)).status, 429);
      await call("DELETE", `/api/live-sessions/${accepted.liveSessionId}`, undefined, staff);
      assert.equal((await join(accepted.accessCode)).status, 404);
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
