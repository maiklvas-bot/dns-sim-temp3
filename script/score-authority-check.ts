/**
 * Балл считает сервер: проверки на живом сервере и временной базе.
 *
 * Эталон «что показал бы клиент» намеренно повторён здесь своими словами
 * (штраф за просрочку, накопление компетенций, сводка), а не взят из кода
 * сервера: иначе сравнение сервера с самим собой ничего не доказывало бы.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  accumulateCompetencyTotals,
  calculateSimulationScoreSummary,
  type CompetencyTotals,
} from "../shared/simulation-scoring";
import nodemailer from "nodemailer";
import { reporterChecks } from "./skipped-tasks-check";
import { skippedTaskServerChecks } from "./skipped-tasks-server-check";
import * as React from "react";
import { setSimulationContentSnapshot } from "@/lib/runtime-content";
import { getLearningBenefit } from "@/components/development-plan";
import { buildPdfPayloadFromReport, buildReportFromSessionDetails, buildReportFromState } from "@/lib/report-data";
import { getComparisonCardScore } from "@/features/admin/admin-model";

// В report-data есть разметка значков, а tsx компилирует JSX по классической схеме.
(globalThis as any).React = React;

const tempDir = mkdtempSync(path.join(os.tmpdir(), "dns-score-authority-"));
process.env.SQLITE_PATH = path.join(tempDir, "score.db");

const STAFF = { username: "score-admin", password: "ScoreAdmin!12345" };

const failures: string[] = [];
let passed = 0;

async function check(name: string, fn: () => unknown | Promise<unknown>) {
  try {
    await fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${String((error as Error).message).split("\n").slice(0, 14).join("\n     ")}`);
  }
}

// ── Контент ──────────────────────────────────────────────────────────────

const effects = { queue: 0, conversion: 0, morale: 0, revenue_impact: 0, delivery_status: 0 };

function options(prefix: string, extra: Record<number, Record<string, unknown>> = {}) {
  return [1, 3, 5].map((score, index) => ({
    id: `${prefix}-o${index + 1}`,
    level: index + 1,
    text: `${prefix}: вариант ${index + 1}`,
    score,
    comment: "СЕКРЕТ: комментарий методиста",
    effects,
    competency_scores: { planning: score, ...(index ? { communication: score - 1 } : {}) },
    ...(extra[index] || {}),
  }));
}

function mainCase(id: string, cycleExtra: Array<Record<number, Record<string, unknown>>> = [{}, {}]) {
  return {
    id,
    title: id,
    description: id,
    primaryCompetencies: [],
    secondaryCompetencies: [],
    trigger: { type: "message" as const, source: "t", text: "t" },
    zones_affected: [],
    businessProblem: "СЕКРЕТ: бизнес-проблема",
    hiddenCause: "СЕКРЕТ: скрытая причина",
    dataPoints: [{ label: "СЕКРЕТ: данные" }],
    falseTrails: ["СЕКРЕТ: ложный след"],
    cycles: cycleExtra.map((extra, index) => ({
      id: `${id}-c${index + 1}`,
      cycle: index + 1,
      situation: "s",
      signal: { type: "message" as const, content: "c" },
      options: options(`${id}-c${index + 1}`, extra),
    })),
    imageAssetId: null,
    imageUrl: null,
    audioAssetId: null,
    audioUrl: null,
    sortOrder: 0,
    isActive: true,
  };
}

const channelBase = {
  arrivalMinute: 1,
  primaryCompetency: "planning",
  imageAssetId: null,
  imageUrl: null,
  audioAssetId: null,
  audioUrl: null,
  sortOrder: 0,
  isActive: true,
};

async function seed() {
  const { sqlite } = await import("../server/db");
  const { runMigrations } = await import("../server/migrations");
  runMigrations(sqlite);
  const { contentStorage } = await import("../server/content-storage");

  contentStorage.saveCase(mainCase("M1") as never);
  contentStorage.saveCase(mainCase("M2") as never);
  // Кейс с обратной ссылкой: участник законно проходит цикл 1 дважды.
  contentStorage.saveCase(mainCase("LOOP", [{}, { 0: { nextCycleId: "LOOP-c1" } }]) as never);
  for (let n = 1; n <= 12; n += 1) {
    contentStorage.saveEmailCase({
      ...channelBase, id: `E${n}`, subject: "s", from: "f", department: "d", departmentColor: "#000000",
      preview: "p", body: "b", options: options(`E${n}`),
    } as never);
    contentStorage.saveMessengerCase({
      ...channelBase, id: `G${n}`, chatId: "chat", isGroup: false, senderName: "n", senderRole: "r",
      senderAvatar: "", message: "m", options: options(`G${n}`),
    } as never);
    contentStorage.saveVideoCase({
      ...channelBase, id: `V${n}`, title: "t", sender: "s", role: "r", senderAvatar: "", duration: "1:00",
      situation: "s", videoAssetId: null, videoUrl: null, options: options(`V${n}`),
    } as never);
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
      SESSION_SECRET: "score-authority-session-secret-0000000000000",
      ADMIN_USERNAME: STAFF.username,
      ADMIN_PASSWORD: STAFF.password,
      ADMIN_DISPLAY_NAME: "Score Admin",
      EVALUATOR_USERNAME: "score-evaluator",
      EVALUATOR_PASSWORD: "ScoreEvaluator!12345",
      EVALUATOR_DISPLAY_NAME: "Score Evaluator",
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
      if ((await fetch(`${baseUrl}/api/health`)).ok) return { baseUrl, child, logs: () => output.join("") };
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

// ── Клиент ───────────────────────────────────────────────────────────────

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

type Difficulty = "easy" | "medium" | "hard";
type Channel = "main_case" | "email" | "messenger" | "video";

interface Pick {
  sourceType: Channel;
  contentId: string;
  cycle: number;
  pick: number;
  overdue?: number | null;
}

let clock = 0;

/** То же, что делает движок участника: по публичному контенту и своим настройкам. */
function playClient(content: any, difficulty: Difficulty, picks: Pick[]) {
  const settings = content.settings;
  let totals: CompetencyTotals = {};
  const decisions = picks.map((item) => {
    const list = item.sourceType === "main_case"
      ? content.cases.find((c: any) => c.id === item.contentId).cycles[item.cycle - 1].options
      : content[`${item.sourceType}Cases`].find((c: any) => c.id === item.contentId).options;
    const option = list[item.pick];
    const overdue = item.overdue ?? 0;
    const timer = item.sourceType === "email" ? null : { wasOverdue: overdue > 0, overdueSeconds: overdue };
    const penalty = timer?.wasOverdue ? Math.min(2, Math.max(1, Math.ceil(timer.overdueSeconds / 120))) : 0;
    const score = Math.max(0, Math.min(5, option.score - penalty));
    totals = accumulateCompetencyTotals(totals, option.competency_scores, item.contentId, item.sourceType, score, settings);
    clock += 1;
    return {
      sourceType: item.sourceType,
      contentId: item.contentId,
      caseId: item.contentId,
      cycle: item.cycle,
      optionId: option.id as string,
      optionText: option.text as string,
      optionLevel: option.level as number,
      score,
      competencyScores: option.competency_scores,
      timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, clock)).toISOString(),
      timer,
    };
  });
  const summary = calculateSimulationScoreSummary({ decisions, difficulty, settings, competencyTotals: totals });
  return {
    decisions,
    expected: {
      totalScore: summary.totalScore,
      averageScore: summary.averageScore,
      competencyAverages: summary.competencyAverages,
    },
  };
}

type Played = ReturnType<typeof playClient>;

const wireDecisions = (played: Played) => played.decisions.map((d) => ({
  sourceType: d.sourceType,
  contentId: d.contentId,
  cycle: d.cycle,
  optionId: d.optionId,
  optionText: d.optionText,
  timestamp: d.timestamp,
  timer: d.timer,
}));

const FORGED = { totalScore: 100, averageScore: 5, competencyAverages: { planning: 5 } };

/**
 * Схема экспорта и сам генератор. Маршрут /api/export-pdf здесь не вызывается:
 * на dev-сервере (ESM) он падает на __dirname, рабочая сборка — cjs.
 */
async function buildPdf(decision: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const { pdfExportSchema } = await import("../server/middleware/validation");
  const { generatePdfBuffer } = await import("../server/pdf-export");
  const payload = pdfExportSchema.parse({ participantName: "Участник", decisions: [decision], ...extra });
  return generatePdfBuffer(payload, path.resolve("server/generate_pdf.py"));
}

async function main() {
  const { sqlite, contentStorage } = await seed();
  const server = await startServer();
  baseUrl = server.baseUrl;

  let staffCookie = "";
  // Без кода смену создаёт только сотрудник.
  let staffWrite: Record<string, string> = {};
  // Эталону нужны баллы: участнику их больше не отдают.
  const getContent = async () => (await call("GET", "/api/staff/content", undefined, { Cookie: staffCookie })).body;

  async function createSession(
    difficulty: Difficulty = "medium",
    selectedCaseIds = ["M1", "M2", "LOOP"],
    extra: Record<string, unknown> = {},
  ) {
    const created = await call("POST", "/api/sessions", { protocol: 2, participantName: "Участник", difficulty, selectedCaseIds, ...extra }, staffWrite);
    assert.equal(created.status, 200);
    const id = created.body.id as number;
    // Ниже проверяются /answers и PUT с decisions — так живут смены, начатые до /decide (v1).
    sqlite.prepare(
      "UPDATE simulation_sessions SET scoring_snapshot_json = json_set(scoring_snapshot_json, '$.version', 1, '$.resultFromAnswers', json('false')) WHERE id = ?",
    ).run(id);
    const auth = { "X-Simulation-Token": created.body.sessionToken as string };
    return {
      id,
      created: created.body,
      auth,
      putResult: (body: Record<string, unknown>) => call("PUT", `/api/sessions/${id}/result`, body, auth),
      answer: (body: Record<string, unknown>) => call("POST", `/api/sessions/${id}/answers`, body, auth),
    };
  }

  const stored = (sessionId: number) => {
    const row = sqlite.prepare("SELECT * FROM session_results WHERE session_id = ?").get(sessionId) as any;
    assert.ok(row, `нет результата для сессии ${sessionId}`);
    return {
      totalScore: row.total_score,
      averageScore: row.average_score,
      competencyAverages: JSON.parse(row.competency_averages_json),
      source: row.score_source as string | null | undefined,
    };
  };

  const assertStored = (sessionId: number, expected: Played["expected"], source = "server") => {
    const { source: actualSource, ...actual } = stored(sessionId);
    assert.deepEqual(actual, expected);
    assert.equal(actualSource, source, "score_source");
  };

  const zero = { totalScore: 0, averageScore: 0, competencyAverages: {} };

  const answerBody = (d: Played["decisions"][number], extra: Record<string, unknown> = {}) => ({
    sourceType: d.sourceType,
    contentId: d.contentId,
    caseTitle: d.contentId,
    cycle: d.cycle,
    optionId: d.optionId,
    optionLevel: d.optionLevel,
    optionText: d.optionText,
    score: d.score,
    rawEffects: effects,
    competencyScores: d.competencyScores,
    timestamp: d.timestamp,
    simTime: "10:00",
    details: { timer: d.timer },
    ...extra,
  });

  try {
    const login = await call("POST", "/api/staff/login", { role: "admin", ...STAFF });
    assert.equal(login.status, 200);
    const staffHeaders = { Cookie: login.response.headers.get("set-cookie")!.split(";")[0] };
    staffCookie = staffHeaders.Cookie;
    staffWrite = { ...staffHeaders, "X-CSRF-Token": login.body.csrfToken };
    const baseContent = await getContent();
    const basePicks: Pick[] = [
      { sourceType: "main_case", contentId: "M1", cycle: 1, pick: 0 },
      { sourceType: "email", contentId: "E1", cycle: 1, pick: 1 },
    ];

    await check("PUT 100/5 при нуле ответов сохраняет 0", async () => {
      const session = await createSession();
      const response = await session.putResult({ ...FORGED, decisions: [] });
      assert.equal(response.status, 200);
      assertStored(session.id, zero);
    });

    await check("/answers с score=5 у слабого варианта сохраняет балл варианта", async () => {
      const session = await createSession();
      const [weak] = playClient(baseContent, "medium", [basePicks[0]]).decisions;
      const response = await session.answer(answerBody(weak, {
        score: 5, optionLevel: 99, competencyScores: { planning: 5 },
      }));
      assert.equal(response.status, 200);
      assert.equal(response.body.score, 1);
      assert.equal(response.body.optionLevel, 1);
      assert.deepEqual(JSON.parse(response.body.competencyScoresJson), { planning: 1 });
    });

    await check("/answers применяет штраф просрочки к баллу варианта", async () => {
      const session = await createSession();
      const [late] = playClient(baseContent, "medium", [
        { sourceType: "video", contentId: "V1", cycle: 1, pick: 2, overdue: 121 },
      ]).decisions;
      const response = await session.answer(answerBody(late, { score: 5 }));
      assert.equal(response.body.score, 3);
    });

    await check("клиентская сводка равна серверной: сложности × веса × время × просрочки × каналы", async () => {
      const overdues = [0, 1, 120, 121];
      const mismatches: string[] = [];
      let combos = 0;
      for (const difficulty of ["easy", "medium", "hard"] as const) {
        for (const caseWeights of [{}, { M1: 30, M2: 70 }] as Array<Record<string, number>>) {
          for (const timeInfluenceEnabled of [false, true]) {
            contentStorage.updateSettings({ caseWeights, timeInfluenceEnabled });
            const picks: Pick[] = overdues.flatMap((overdue, n) => [
              { sourceType: "main_case" as const, contentId: n < 2 ? "M1" : "M2", cycle: (n % 2) + 1, pick: (n + 2) % 3, overdue },
              { sourceType: "email" as const, contentId: `E${n + 1}`, cycle: 1, pick: n % 3 },
              { sourceType: "messenger" as const, contentId: `G${n + 1}`, cycle: 1, pick: (n + 1) % 3, overdue },
              { sourceType: "video" as const, contentId: `V${n + 1}`, cycle: 1, pick: 2, overdue },
            ]);
            const played = playClient(await getContent(), difficulty, picks);
            const session = await createSession(difficulty);
            const response = await session.putResult({ ...FORGED, decisions: wireDecisions(played) });
            assert.equal(response.status, 200);
            combos += 1;
            try {
              assertStored(session.id, played.expected);
            } catch (error) {
              mismatches.push(`${difficulty} ${JSON.stringify(caseWeights)} time=${timeInfluenceEnabled}: ${(error as Error).message.split("\n").slice(0, 8).join(" ")}`);
            }
          }
        }
      }
      assert.equal(combos, 12);
      assert.equal(mismatches.length, 0, `${mismatches.length}/12 расхождений; первое: ${mismatches[0]}`);
    });
    contentStorage.updateSettings({ caseWeights: {}, timeInfluenceEnabled: false });

    await check("штраф на письма не действует, даже если прислан таймер", async () => {
      const played = playClient(baseContent, "medium", [{ sourceType: "email", contentId: "E1", cycle: 1, pick: 2 }]);
      const session = await createSession();
      const decisions = wireDecisions(played).map((d) => ({ ...d, timer: { wasOverdue: true, overdueSeconds: 500 } }));
      await session.putResult({ ...FORGED, decisions });
      assertStored(session.id, played.expected);
    });

    await check("результат раньше ответов даёт тот же балл", async () => {
      const played = playClient(baseContent, "medium", basePicks);
      const session = await createSession();
      await session.putResult({ ...played.expected, decisions: wireDecisions(played) });
      assertStored(session.id, played.expected);
      for (const d of played.decisions) await session.answer(answerBody(d));
      assertStored(session.id, played.expected);
    });

    await check("старая вкладка (PUT без decisions) досчитывается по приходящим ответам", async () => {
      const played = playClient(baseContent, "medium", basePicks);
      const session = await createSession();
      const { optionId: _a, ...first } = answerBody(played.decisions[0]);
      const { optionId: _b, ...second } = answerBody(played.decisions[1]);
      await session.answer(first);
      await session.putResult(FORGED);
      await session.answer(second);
      assertStored(session.id, played.expected);
    });

    await check("без optionId вариант находится по тексту внутри кейса и цикла", async () => {
      const played = playClient(baseContent, "medium", basePicks);
      const session = await createSession();
      const decisions = wireDecisions(played).map(({ optionId: _omit, ...d }) => d);
      await session.putResult({ ...FORGED, decisions });
      assertStored(session.id, played.expected);
    });

    await check("optionText длиннее 1000 принимается (ответ и результат)", async () => {
      const played = playClient(baseContent, "medium", [basePicks[0]]);
      const session = await createSession();
      const optionText = "я".repeat(4_500);
      const answer = await session.answer(answerBody(played.decisions[0], { optionText }));
      assert.equal(answer.status, 200);
      const result = await session.putResult({
        ...FORGED,
        decisions: wireDecisions(played).map((d) => ({ ...d, optionText })),
      });
      assert.equal(result.status, 200);
      assertStored(session.id, played.expected);
    });

    await check("правка балла варианта и веса после старта не меняет балл смены", async () => {
      contentStorage.updateSettings({ caseWeights: { M1: 50 }, timeInfluenceEnabled: false });
      const played = playClient(await getContent(), "medium", basePicks);
      const session = await createSession();
      const edited = mainCase("M1");
      edited.cycles[0].options[0].score = 5;
      edited.cycles[0].options[0].competency_scores = { planning: 5 };
      contentStorage.saveCase(edited as never);
      contentStorage.updateSettings({ caseWeights: { M1: 100 }, timeInfluenceEnabled: true });
      try {
        await session.putResult({ ...FORGED, decisions: wireDecisions(played) });
        assertStored(session.id, played.expected);
      } finally {
        contentStorage.saveCase(mainCase("M1") as never);
        contentStorage.updateSettings({ caseWeights: {}, timeInfluenceEnabled: false });
      }
    });

    await check("чужой вариант, чужой кейс и несуществующий optionId не дают баллов", async () => {
      const [good] = wireDecisions(playClient(baseContent, "medium", [
        { sourceType: "main_case", contentId: "M2", cycle: 1, pick: 2 },
      ]));
      const session = await createSession("medium", ["M1"]);
      await session.putResult({
        ...FORGED,
        decisions: [
          { ...good, contentId: "M1" }, // вариант M2 под видом M1
          { ...good }, // кейс, не выбранный для смены
          { ...good, contentId: "M1", optionId: "no-such", optionText: "нет такого" },
          { ...good, contentId: "NOPE" },
        ],
      });
      assertStored(session.id, zero, "unverified");
    });

    await check("повтор одного и того же решения не удваивает балл", async () => {
      const played = playClient(baseContent, "medium", basePicks);
      const session = await createSession();
      const decisions = wireDecisions(played);
      const retimed = decisions.map((d) => ({ ...d, timestamp: new Date().toISOString() }));
      await session.putResult({ ...FORGED, decisions: [...decisions, ...decisions, ...retimed] });
      assertStored(session.id, played.expected);
    });

    await check("законный повторный заход в цикл по обратной ссылке считается", async () => {
      const played = playClient(baseContent, "medium", [
        { sourceType: "main_case", contentId: "LOOP", cycle: 1, pick: 2 },
        { sourceType: "main_case", contentId: "LOOP", cycle: 2, pick: 0 },
        { sourceType: "main_case", contentId: "LOOP", cycle: 1, pick: 1 },
      ]);
      const session = await createSession();
      const decisions = wireDecisions(played);
      await session.putResult({ ...FORGED, decisions: [...decisions, decisions[0]] });
      assertStored(session.id, played.expected);
    });

    /** Тело результата с теми же полями и значениями, что шлёт клиент, — без подмен. */
    const clientResult = (played: Played) => ({
      ...played.expected,
      finalMetrics: { customersInStore: 10, conversion: 40, nps: 4.1, teamMorale: 7, dailyRevenue: 100 },
      timers: [],
      pauses: [],
      decisions: wireDecisions(played),
    });

    const longShift: Pick[] = [
      ...["M1", "M2", "LOOP"].flatMap((contentId) => [1, 2].map((cycle) => (
        { sourceType: "main_case" as const, contentId, cycle, pick: 2 }))),
      ...Array.from({ length: 12 }, (_, n) => [
        { sourceType: "email" as const, contentId: `E${n + 1}`, cycle: 1, pick: 2 },
        { sourceType: "messenger" as const, contentId: `G${n + 1}`, cycle: 1, pick: 2 },
        { sourceType: "video" as const, contentId: `V${n + 1}`, cycle: 1, pick: 2 },
      ]).flat(),
    ];

    await check("честная длинная смена: итог больше 100 сохраняется, смена завершается", async () => {
      const played = playClient(await getContent(), "medium", longShift);
      assert.ok(played.expected.totalScore > 100, `итог клиента ${played.expected.totalScore}`);
      const session = await createSession();
      for (const d of played.decisions) assert.equal((await session.answer(answerBody(d))).status, 200);
      const response = await session.putResult(clientResult(played));
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assertStored(session.id, played.expected);
      const patched = await call("PATCH", `/api/sessions/${session.id}`, {
        technicalStatus: "completed", completedAt: new Date().toISOString(),
      }, session.auth);
      assert.equal(patched.status, 200);
      assert.equal(patched.body.technicalStatus, "completed");
    });

    await check("итог больше 100 принимается и у смены без снимка", async () => {
      const session = await createSession();
      sqlite.prepare("UPDATE simulation_sessions SET scoring_snapshot_json = NULL WHERE id = ?").run(session.id);
      const response = await session.putResult({ totalScore: 108, averageScore: 3.2 });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(stored(session.id).totalScore, 108);
    });

    await check("мусорный итог (миллиард) отклоняется", async () => {
      const session = await createSession();
      assert.equal((await session.putResult({ totalScore: 1_000_000_000, decisions: [] })).status, 400);
    });

    await check("экспорт XLSX принимает итог больше 100", async () => {
      const session = await createSession();
      const response = await fetch(`${baseUrl}/api/export-xlsx`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...session.auth },
        body: JSON.stringify({ sessionId: session.id, sheets: [{ name: "Итог", rows: [["Итоговый балл", 210]] }] }),
      });
      assert.equal(response.status, 200);
    });

    const onePerChannel: Pick[] = [
      { sourceType: "main_case", contentId: "M1", cycle: 1, pick: 2 },
      { sourceType: "email", contentId: "E1", cycle: 1, pick: 2 },
      { sourceType: "messenger", contentId: "G1", cycle: 1, pick: 2 },
      { sourceType: "video", contentId: "V1", cycle: 1, pick: 2 },
    ];

    /** Смена с настройкой каналов: ответ по всем каналам, в балл идут только перечисленные в `counted`. */
    async function assertChannels(extra: Record<string, unknown>, picks: Pick[], counted: Pick[]) {
      const content = await getContent();
      const session = await createSession("medium", ["M1"], extra);
      const response = await session.putResult({ ...FORGED, decisions: wireDecisions(playClient(content, "medium", picks)) });
      assert.equal(response.status, 200);
      assertStored(
        session.id,
        playClient(content, "medium", counted).expected,
        counted.length === picks.length ? "server" : "unverified",
      );
    }

    await check("выключенный канал не попадает в снимок", async () => {
      await assertChannels(
        { enabledChannels: { audio: true, email: false, messenger: true, video: false } },
        onePerChannel,
        [onePerChannel[0], onePerChannel[2]],
      );
    });

    await check("пустой enabledChannels и отсутствующий ключ — канал включён", async () => {
      await assertChannels({}, onePerChannel, onePerChannel);
      await assertChannels({ enabledChannels: {} }, onePerChannel, onePerChannel);
      await assertChannels({ enabledChannels: { email: true } }, onePerChannel, onePerChannel);
    });

    await check("невыбранный элемент канала не попадает в снимок, пустой список — все", async () => {
      const second: Pick = { sourceType: "email", contentId: "E2", cycle: 1, pick: 2 };
      await assertChannels(
        { selectedChannelItemIds: { email: ["E1"], messenger: [], video: [] } },
        [...onePerChannel, second],
        onePerChannel,
      );
    });

    await check("старая сессия без снимка и её результат читаются без изменений", async () => {
      const now = new Date().toISOString();
      const id = Number(sqlite.prepare(
        "INSERT INTO simulation_sessions (participant_name, started_at, created_at, updated_at) VALUES ('Старый', ?, ?, ?)",
      ).run(now, now, now).lastInsertRowid);
      sqlite.prepare(
        "INSERT INTO session_results (session_id, total_score, average_score, competency_averages_json) VALUES (?, 17, 3.4, '{\"planning\":3.4}')",
      ).run(id);
      const before = sqlite.prepare("SELECT * FROM session_results WHERE session_id = ?").get(id);
      const read = await call("GET", `/api/staff/results/${id}`, undefined, staffHeaders);
      assert.equal(read.status, 200);
      assert.equal(read.body.result.totalScore, 17);
      assert.equal(read.body.result.averageScore, 3.4);
      assert.deepEqual(read.body.result.competencyAverages, { planning: 3.4 });
      assert.equal(read.body.result.scoreSource, null);
      assert.deepEqual(sqlite.prepare("SELECT * FROM session_results WHERE session_id = ?").get(id), before);
    });

    await check("сессия без снимка пишется по прежней ветке с score_source=unverified", async () => {
      const session = await createSession();
      sqlite.prepare("UPDATE simulation_sessions SET scoring_snapshot_json = NULL WHERE id = ?").run(session.id);
      const answer = await session.answer(answerBody(playClient(baseContent, "medium", [basePicks[0]]).decisions[0], { score: 4 }));
      assert.equal(answer.body.score, 4);
      await session.putResult({ totalScore: 9, averageScore: 4, competencyAverages: { planning: 4 } });
      assertStored(session.id, { totalScore: 9, averageScore: 4, competencyAverages: { planning: 4 } }, "unverified");
    });

    await check("снимок баллов не уходит наружу", async () => {
      const session = await createSession();
      assert.ok(!("scoringSnapshotJson" in session.created));
      const own = await call("GET", `/api/sessions/${session.id}`, undefined, session.auth);
      assert.ok(!("scoringSnapshotJson" in own.body));
      const patched = await call("PATCH", `/api/sessions/${session.id}`, { technicalStatus: "completed" }, session.auth);
      assert.ok(!("scoringSnapshotJson" in patched.body));
      const staffRead = await call("GET", `/api/staff/results/${session.id}`, undefined, staffHeaders);
      assert.ok(!("scoringSnapshotJson" in staffRead.body.session));
    });

    await check("восстановленная live-смена получает тот же набор элементов каналов", async () => {
      const selectedChannelItemIds = { email: ["E1"], messenger: ["G2"], video: [] };
      const session = await createSession("medium", ["M1"], { selectedChannelItemIds });
      const recovered = await call("POST", `/api/live-sessions/recover/${session.id}`, {}, {
        ...staffHeaders, "X-CSRF-Token": login.body.csrfToken,
      });
      assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
      assert.deepEqual(recovered.body.snapshot.state.selectedChannelItemIds, selectedChannelItemIds);
      assert.deepEqual(recovered.body.config.selectedChannelItemIds, selectedChannelItemIds);
    });

    /** Все ключи объекта на любой глубине, включая JSON, лежащий строкой. */
    const deepKeys = (value: unknown, keys = new Set<string>()) => {
      // Журнал пишет «[REDACTED]» на месте секретов — это не JSON.
      if (typeof value === "string" && /^[[{]/.test(value) && value !== "[REDACTED]") {
        deepKeys(JSON.parse(value), keys);
      } else if (value && typeof value === "object") {
        for (const [key, nested] of Object.entries(value)) {
          keys.add(key);
          deepKeys(nested, keys);
        }
      }
      return keys;
    };
    const assertNoSnapshot = (value: unknown, where: string) => {
      const keys = deepKeys(value);
      for (const key of ["scoringSnapshotJson", "items"]) assert.ok(!keys.has(key), `${where}: ${key}`);
    };

    await check("после восстановления снимка нет ни в ответе join, ни в журнале аудита", async () => {
      const session = await createSession("medium", ["M1"]);
      const recovered = await call("POST", `/api/live-sessions/recover/${session.id}`, {}, {
        ...staffHeaders, "X-CSRF-Token": login.body.csrfToken,
      });
      assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
      const joined = await call("POST", "/api/live-sessions/join", { accessCode: recovered.body.config.accessCode });
      assert.equal(joined.status, 200, JSON.stringify(joined.body));
      assert.ok(joined.body.snapshot, "join вернул восстановленное состояние");
      assertNoSnapshot(joined.body, "join");

      const rows = sqlite.prepare("SELECT action, before_json, after_json, metadata_json FROM audit_logs").all() as any[];
      for (const action of ["simulation_session_created", "simulation_session_updated", "live_session_recovered"]) {
        assert.ok(rows.some((row) => row.action === action), `в журнале нет ${action}`);
      }
      for (const row of rows) assertNoSnapshot(row, `аудит ${row.action}`);
    });

    await check("служебное чтение снимка смены не отмечает оценщика присутствующим", async () => {
      const session = await createSession("medium", ["M1"]);
      const recovered = await call("POST", `/api/live-sessions/recover/${session.id}`, {}, {
        ...staffHeaders, "X-CSRF-Token": login.body.csrfToken,
      });
      const id = recovered.body.config.liveSessionId;
      // Присутствие держится 5 секунд после отметки: само восстановление его уже поставило.
      await new Promise((resolve) => setTimeout(resolve, 5200));
      const quiet = await call("GET", `/api/staff/live-sessions/${id}`, undefined, staffHeaders);
      assert.equal(quiet.status, 200, JSON.stringify(quiet.body));
      assert.equal(quiet.body.config.liveSessionId, id);
      assert.equal(quiet.body.presence.assessorConnected, false);
      assert.equal((await call("GET", `/api/staff/live-sessions/${id}`)).status, 401);
      // Наблюдение идёт прежним маршрутом и присутствие отмечает, как раньше.
      const observed = await call("GET", `/api/live-sessions/${id}`, undefined, staffHeaders);
      assert.equal(observed.body.presence.assessorConnected, true);
    });

    await check("details и rawEffects ответа: большой честный проходит, мусорный отклоняется", async () => {
      const [d] = playClient(baseContent, "medium", [basePicks[0]]).decisions;
      const session = await createSession();
      const long = "я".repeat(300);
      const honest = { timer: d.timer, channelLabel: long, responsibility: long, zoneLabel: long, title: long };
      assert.equal((await session.answer(answerBody(d, { details: honest }))).status, 200);
      for (const extra of [{ details: { junk: "x".repeat(25_000) } }, { rawEffects: { junk: "x".repeat(25_000) } }]) {
        assert.equal((await session.answer(answerBody(d, extra))).status, 400, Object.keys(extra)[0]);
      }
    });

    await check("число ответов на смену ограничено: 2000-й проходит, 2001-й отклоняется", async () => {
      const [d] = playClient(baseContent, "medium", [basePicks[0]]).decisions;
      const session = await createSession();
      sqlite.prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1999)
         INSERT INTO session_answers
           (session_id, source_type, content_id, case_title, option_level, option_text, score, timestamp, sim_time)
         SELECT ?, 'main_case', 'M1', 'M1', 1, 't', 1, '2026-01-01T00:00:00.000Z', '10:00' FROM n`,
      ).run(session.id);
      assert.equal((await session.answer(answerBody(d))).status, 200);
      const over = await session.answer(answerBody(d));
      assert.equal(over.status, 409);
      assert.equal(over.body.code, "SESSION_ANSWER_LIMIT");
    });

    await check("статус interrupted принимается в PATCH и в фильтре результатов", async () => {
      for (const field of ["technicalStatus", "status"]) {
        const session = await createSession();
        const patched = await call("PATCH", `/api/sessions/${session.id}`, {
          [field]: "interrupted", completedAt: new Date().toISOString(),
        }, session.auth);
        assert.equal(patched.status, 200, JSON.stringify(patched.body));
        assert.equal(patched.body.technicalStatus, "interrupted");
        const list = await call("GET", "/api/staff/results?status=interrupted", undefined, staffHeaders);
        assert.equal(list.status, 200, JSON.stringify(list.body));
        assert.ok(list.body.some((row: any) => row.id === session.id && row.technicalStatus === "interrupted"));
      }
    });

    await check("завершённая смена не становится прерванной", async () => {
      const session = await createSession();
      const completedAt = "2026-01-01T10:00:00.000Z";
      await call("PATCH", `/api/sessions/${session.id}`, { technicalStatus: "completed", completedAt }, session.auth);
      const late = await call("PATCH", `/api/sessions/${session.id}`, {
        technicalStatus: "interrupted", completedAt: new Date().toISOString(),
      }, session.auth);
      assert.equal(late.status, 200, JSON.stringify(late.body));
      assert.equal(late.body.technicalStatus, "completed");
      assert.equal(late.body.completedAt, completedAt);
    });

    /** Отчёт по записи: ответы с ненулевыми баллами, а в итоге сохранён ноль. */
    const reportWithZeroResult = (scoreSource: string | null) => buildReportFromSessionDetails({
      session: { id: 1, difficulty: "medium" },
      answers: playClient(baseContent, "medium", basePicks).decisions,
      result: { totalScore: 0, averageScore: 0, competencyAverages: {}, scoreSource },
    }, baseContent.settings);

    await check("отчёт показывает сохранённый сервером нулевой итог, а не пересчёт по ответам", async () => {
      const report = reportWithZeroResult("server");
      assert.equal(report.totalScore, 0);
      assert.equal(report.avgScore, 0);
      assert.equal(report.overallAvg, 0);
      assert.ok(Object.values(report.compScoresMap).every((value) => value === 0));
    });

    await check("старые записи отчёт досчитывает по ответам, как раньше", async () => {
      for (const source of [null, "unverified"]) {
        const report = reportWithZeroResult(source);
        assert.deepEqual([report.totalScore, report.avgScore], [4, 2], String(source));
      }
    });

    /** Итог одной смены двумя путями: участник считает по состоянию, оценщик по записи сервера. */
    const twoReports = () => {
      // Список компетенций отчёт берёт из контента: без него обе стороны пусты и сравнивать нечего.
      const bootstrap = JSON.parse(readFileSync("script/bootstrap-content.json", "utf8"));
      setSimulationContentSnapshot({ competencies: bootstrap.competencies, cases: [], emailCases: [], messengerCases: [], messengerChats: [], videoCases: [], assets: [] });
      // planning и communication измерены; control измерен нулём; остальные критичные не измерялись.
      const decisions = [
        { caseId: "CASE-1", caseTitle: "Один", score: 3, competencyScores: { planning: 1, communication: 4, control: 0 }, rawEffects: {} },
        { caseId: "CASE-2", caseTitle: "Два", score: 4, competencyScores: { communication: 5 }, rawEffects: {} },
      ];
      const competencyTotals = { planning: { total: 1, count: 1 }, communication: { total: 9, count: 2 }, control: { total: 0, count: 1 } };
      const averages = calculateSimulationScoreSummary({ decisions, difficulty: "medium", settings: baseContent.settings, competencyTotals }).competencyAverages;
      const state = {
        decisions, competencyTotals, difficulty: "medium", timeLimit: 30, timeRemaining: 1500, pauses: [], metrics: {},
        participantName: "Участник", assessorName: "Оценщик", isTestMode: false, sessionId: 1,
      };
      return {
        participant: buildReportFromState(state as never, (id) => averages[id] ?? 0, baseContent.settings),
        assessor: buildReportFromSessionDetails({
          session: { id: 1, difficulty: "medium", participantName: "Участник", evaluatorName: "Оценщик" },
          answers: decisions,
          result: { totalScore: 7, averageScore: 3.5, competencyAverages: averages, scoreSource: "server" },
        }, baseContent.settings),
      };
    };

    await check("неизмеренная критичная компетенция не попадает в красные флаги ни на экране, ни в PDF — у участника", () => {
      const report = twoReports().participant;
      const expected = [{ id: "planning", score: 1 }, { id: "control", score: 0 }];
      assert.deepEqual(report.redFlags, expected);
      assert.deepEqual(buildPdfPayloadFromReport(report).redFlags, expected);
    });

    await check("итог участника и оценщика по одной смене совпадает: флаги, компетенции, балл, вердикт, PDF", () => {
      const { participant, assessor } = twoReports();
      const pick = (report: typeof participant | typeof assessor) => {
        const pdf = buildPdfPayloadFromReport(report);
        return {
          redFlags: report.redFlags, overallAvg: report.overallAvg, verdict: report.verdict.level,
          compScores: report.compScoresMap, strengths: report.strengths.map((item) => item.id),
          weaknesses: report.weaknesses.map((item) => item.id), weakForPlan: report.weakForPlan.map((item) => item.id),
          pdfFlags: pdf.redFlags, pdfScores: pdf.competencyScores,
        };
      };
      assert.deepEqual(pick(participant), pick(assessor));
    });

    await check("ответ по кейсу с весом 0 не даёт красный флаг 0.0 ни участнику, ни оценщику", () => {
      twoReports(); // ставит список компетенций
      const settings = { ...baseContent.settings, caseWeights: { "CASE-0": 0 } };
      const decisions = [
        { caseId: "CASE-1", sourceType: "main_case", caseTitle: "Один", score: 3, competencyScores: { communication: 4 }, rawEffects: {} },
        { caseId: "CASE-0", sourceType: "main_case", caseTitle: "Без веса", score: 1, competencyScores: { responsibility: 1 }, rawEffects: {} },
      ];
      const averages = calculateSimulationScoreSummary({ decisions, difficulty: "medium", settings }).competencyAverages;
      assert.ok(!("responsibility" in averages));
      const state = {
        decisions, competencyTotals: {}, difficulty: "medium", timeLimit: 30, timeRemaining: 1500, pauses: [], metrics: {},
        participantName: "Участник", assessorName: "Оценщик", isTestMode: false, sessionId: 1,
      };
      const participant = buildReportFromState(state as never, (id) => averages[id] ?? 0, settings);
      const assessor = buildReportFromSessionDetails({
        session: { id: 1, difficulty: "medium" },
        answers: decisions,
        result: { totalScore: 3, averageScore: 3, competencyAverages: averages, scoreSource: "server" },
      }, settings);
      assert.deepEqual(participant.redFlags, []);
      assert.deepEqual(assessor.redFlags, []);
    });

    await check("пока сервер не посчитал итог, отчёт участника помечен как ожидающий", () => {
      const state = {
        decisions: [], competencyTotals: {}, difficulty: "medium", timeLimit: 30, timeRemaining: 0, pauses: [], metrics: {},
        sessionId: 1, isCompleted: true,
      };
      const waiting = (extra: object) => buildReportFromState({ ...state, ...extra } as never, () => 0, baseContent.settings).awaitingServer;
      assert.equal(waiting({}), true);
      assert.equal(waiting({ serverResult: { scoringRule: 2 } }), false);
      assert.equal(waiting({ sessionId: null }), false);
    });

    await check("правило 2 без измеренных компетенций: крупный балл и PDF показывают средний, как вердикт", () => {
      const report = buildReportFromSessionDetails({
        session: { id: 1, difficulty: "medium" },
        answers: [{ caseId: "CASE-1", sourceType: "main_case", caseTitle: "Один", score: 3, competencyScores: {}, rawEffects: {} }],
        result: { totalScore: 3, averageScore: 3, competencyAverages: {}, scoreSource: "server", scoringRule: 2 },
      }, baseContent.settings);
      assert.equal(report.overallAvg, 3);
      assert.equal(buildPdfPayloadFromReport(report).avgScore, 3);
    });

    await check("карточки сравнения: у правила 1 нулевая сводка уступает среднему баллу, как раньше", () => {
      const row = (scoringRule: number, overallAvg: number, measuredIds: string[]) =>
        ({ averageScore: 3, report: { scoringRule, overallAvg, measuredIds } }) as never;
      assert.equal(getComparisonCardScore(row(1, 0, [])), 3);
      assert.equal(getComparisonCardScore(row(2, 0, ["planning"])), 0);
      assert.equal(getComparisonCardScore(row(2, 0, [])), 3);
    });

    await check("«Что даст» в плане развития не опускает аббревиатуры в нижний регистр", () => {
      const text = getLearningBenefit("legal_basics", "Без своего описания", "Знание ЗоЗПП, ТК РФ и регламентов DNS.");
      assert.equal(text, "Поддержит развитие компетенции: знание ЗоЗПП, ТК РФ и регламентов DNS.");
      assert.equal(getLearningBenefit("x", "y", "KPI магазина и DNS."), "Поддержит развитие компетенции: KPI магазина и DNS.");
    });

    await check("название письма в 300 знаков с префиксом принимается в ответе и экспорте PDF", async () => {
      const [d] = playClient(baseContent, "medium", [basePicks[1]]).decisions;
      const session = await createSession();
      const caseTitle = `Письмо: ${"т".repeat(300)}`;
      const answer = await session.answer(answerBody(d, { caseTitle }));
      assert.equal(answer.status, 200, JSON.stringify(answer.body));
      const pdf = await buildPdf({ caseTitle, optionText: "вариант" });
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      assert.equal((await session.answer(answerBody(d, { caseTitle: "т".repeat(401) }))).status, 400);
    });

    await check("PDF строится при полном журнале звонков", async () => {
      const calls = Array.from({ length: 200 }, (_, index) => ({ time: "09:10", title: `Звонок: кейс ${index}`, outcome: "Пропущен" }));
      const pdf = await buildPdf({ caseTitle: "Кейс", optionText: "вариант" }, { scoringRule: 2, calls });
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    });

    await check("PDF строится с вариантом в 5000 знаков", async () => {
      for (const optionText of ["я".repeat(5_000), "слово ".repeat(834).slice(0, 5_000)]) {
        const pdf = await buildPdf(
          { caseTitle: "Кейс", optionText },
          { impactfulDecisions: [{ caseTitle: "Кейс", optionText }] },
        );
        assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
        assert.ok(pdf.subarray(-1024).toString().includes("%%EOF"));
      }
    });

    await check("replyTo ставится только для одиночного корректного адреса, письмо не отправляется", async () => {
      const sent: any[] = [];
      const realCreate = nodemailer.createTransport;
      const saved = { host: process.env.FEEDBACK_SMTP_HOST, from: process.env.FEEDBACK_FROM };
      (nodemailer as any).createTransport = () => ({ sendMail: async (mail: unknown) => { sent.push(mail); } });
      process.env.FEEDBACK_SMTP_HOST = "smtp.invalid";
      process.env.FEEDBACK_FROM = "sim@example.invalid";
      try {
        const { sendFeedbackMail } = await import("../server/mail");
        const deliver = async (contact: string) => {
          await sendFeedbackMail({ category: "c", message: "сообщение", contact });
          return sent[sent.length - 1];
        };
        assert.equal((await deliver("  Ivan.Petrov+sim@dns-shop.ru ")).replyTo, "Ivan.Petrov+sim@dns-shop.ru");
        for (const contact of [
          "a@example.com, b@example.com",
          "a@example.com;b@example.com",
          "Имя <a@example.com>",
          "группа: a@example.com, b@example.com;",
          "a@example.com\r\nBcc: b@example.com",
          "a@example.com b@example.com",
          "звоните, почта a@example.com",
          "@login",
        ]) {
          const mail = await deliver(contact);
          assert.equal(mail.replyTo, undefined, contact);
          assert.ok(mail.text.includes(`Контакт для ответа: ${contact}`), contact);
        }
      } finally {
        (nodemailer as any).createTransport = realCreate;
        if (saved.host === undefined) delete process.env.FEEDBACK_SMTP_HOST; else process.env.FEEDBACK_SMTP_HOST = saved.host;
        if (saved.from === undefined) delete process.env.FEEDBACK_FROM; else process.env.FEEDBACK_FROM = saved.from;
      }
    });

    await skippedTaskServerChecks({ check, call, sqlite, contentStorage, staff: staffHeaders, staffWrite, mainCase });
  } finally {
    stopServer(server.child);
    await new Promise((resolve) => setTimeout(resolve, 300));
    sqlite.close();
    rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  await reporterChecks;
  console.log(`\nscore authority: passed ${passed}, failed ${failures.length}`);
  if (failures.length > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
