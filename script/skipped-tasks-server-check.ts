/**
 * Правило оценки 2 на живом сервере: пропуски, подмена показа, прежнее правило.
 * Запускается из score-authority-check.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

type Call = (method: string, pathname: string, body?: unknown, headers?: Record<string, string>) =>
  Promise<{ status: number; body: any }>;

export async function skippedTaskServerChecks({ check, call, sqlite, contentStorage, staff, staffWrite, mainCase }: {
  check: (name: string, fn: () => Promise<void>) => Promise<void>;
  call: Call;
  sqlite: any;
  contentStorage: any;
  staff: Record<string, string>;
  staffWrite: Record<string, string>;
  mainCase: (id: string) => any;
}) {
  for (const id of ["SKIP1", "SKIP2", "SKIP3"]) {
    contentStorage.saveCase({ ...mainCase(id), primaryCompetencies: ["planning"] });
  }
  const content = (await call("GET", "/api/simulation-content")).body;
  const staffContent = (await call("GET", "/api/staff/content", undefined, staff)).body;
  /** Публичный id варианта с нужным баллом: участнику баллы не отдаются. */
  const option = (contentId: string, cycle: number, score: number) => {
    const full = staffContent.cases.find((c: any) => c.id === contentId).cycles[cycle - 1].options
      .find((o: any) => o.score === score);
    return content.cases.find((c: any) => c.id === contentId).cycles[cycle - 1].options
      .find((o: any) => o.text === full.text).id as string;
  };

  async function start(selectedCaseIds = ["SKIP1", "SKIP2", "SKIP3"]) {
    const created = await call("POST", "/api/sessions", {
      protocol: 2, participantName: "Пропуск", difficulty: "medium", selectedCaseIds,
      enabledChannels: { audio: false, email: false, messenger: false, video: false },
    }, staffWrite);
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const id = created.body.id as number;
    const auth = { "X-Simulation-Token": created.body.sessionToken as string };
    return {
      id,
      auth,
      decide: (contentId: string, cycle: number, optionId: string) => call("POST", `/api/sessions/${id}/decide`, {
        sourceType: "main_case", contentId, cycle, visit: 0, optionId, caseTitle: contentId, simTime: "10:00",
        details: { channelLabel: "Звонок", responsibility: "", zoneLabel: "", timer: null },
      }, auth),
      show: (contentId: string, cycle: number, headers: Record<string, string> = auth) =>
        call("POST", `/api/sessions/${id}/tasks`, { shown: [{ sourceType: "main_case", contentId, cycle, elapsed: 10 }] }, headers),
      finish: (endReason: string | null = "manual", elapsedSeconds = 600) =>
        call("PUT", `/api/sessions/${id}/result`, { endReason, elapsedSeconds }, auth),
      details: async () => (await call("GET", `/api/staff/results/${id}`, undefined, staff)).body,
    };
  }

  await check("правило 2: ответы, игнорированная, не показанная и ошибка — сумма и средний", async () => {
    const session = await start();
    assert.equal((await session.decide("SKIP1", 1, option("SKIP1", 1, 5))).status, 200);
    assert.equal((await session.decide("SKIP1", 2, option("SKIP1", 2, 3))).status, 200);
    assert.equal((await session.decide("SKIP2", 1, option("SKIP2", 1, 3))).status, 200);
    assert.equal((await session.show("SKIP2", 2)).body.shown, 1);
    // У SKIP3 к старту смены у этапа не осталось активных вариантов: это ошибка кейса.
    sqlite.prepare("UPDATE simulation_sessions SET scoring_snapshot_json = json_set(scoring_snapshot_json, '$.items.\"main_case:SKIP3\".cycles[0]', json('[]')) WHERE id = ?").run(session.id);
    assert.equal((await session.show("SKIP3", 1)).status, 200);
    const result = await session.finish();
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.totalScore, 11);
    assert.equal(result.body.averageScore, 2.8, "(5+3+3+0)/4");
    assert.equal(result.body.scoringRule, 2);
    assert.deepEqual(result.body.skipped, { count: 1, possibleGain: 5 });
    assert.ok(!("taskReportJson" in result.body) && !("shiftEndJson" in result.body), "участнику только числа");
    const details = await session.details();
    const states = Object.fromEntries(details.result.taskReport.tasks.map((task: any) => [task.taskKey, task.state]));
    assert.deepEqual(states, { "main_case:SKIP2:2": "ignored", "main_case:SKIP3:1": "error" });
    assert.equal(details.session.scoringRule, 2);
    const listed = (await call("GET", "/api/staff/results", undefined, staff)).body.find((row: any) => row.id === session.id);
    assert.equal(listed.scoringRule, 2);
    assert.equal(listed.ignoredCount, 1);
  });

  await check("показ: чужая смена, чужая задача, вход сотрудника без токена, повтор и показ после конца", async () => {
    const session = await start(["SKIP1"]);
    const other = await start(["SKIP2"]);
    assert.equal((await session.show("SKIP1", 1, other.auth)).status, 403);
    assert.equal((await session.show("SKIP1", 1, staffWrite)).status, 403);
    assert.equal((await session.show("SKIP2", 1)).body.shown, 0, "задачи нет в снимке смены");
    assert.equal((await session.show("SKIP1", 9)).body.shown, 0);
    await session.show("SKIP1", 1);
    const first = sqlite.prepare("SELECT created_at, shown_elapsed FROM session_task_events WHERE session_id = ?").all(session.id);
    await new Promise((resolve) => setTimeout(resolve, 15));
    await session.show("SKIP1", 1);
    assert.deepEqual(sqlite.prepare("SELECT created_at, shown_elapsed FROM session_task_events WHERE session_id = ?").all(session.id), first);
    assert.equal((await session.finish()).body.skipped.count, 1);
    assert.equal((await session.show("SKIP1", 2)).status, 409);
    assert.equal((await other.details()).result, null);
  });

  await check("выдуманный вариант или вариант другой задачи не даёт «ошибка кейса»: это пропуск", async () => {
    const forged = await start(["SKIP1"]);
    await forged.show("SKIP1", 1);
    assert.equal((await forged.decide("SKIP1", 1, "o_unknown_option_of_this")).status, 404);
    assert.deepEqual((await forged.finish()).body.skipped, { count: 1, possibleGain: 5 });
    assert.equal((await forged.details()).result.taskReport.tasks[0].state, "ignored");

    const session = await start(["SKIP1", "SKIP2"]);
    await session.show("SKIP1", 1);
    assert.equal((await session.decide("SKIP1", 1, option("SKIP2", 1, 5))).status, 404);
    assert.equal((await session.finish()).body.skipped.count, 1);
  });

  await check("срок не истёк, предел пауз и обрыв не наказываются; поздний ответ снимает пропуск", async () => {
    for (const reason of ["time_up", "pause_limit", null]) {
      const session = await start(["SKIP1"]);
      await session.show("SKIP1", 1);
      assert.deepEqual((await session.finish(reason)).body.skipped, { count: 0, possibleGain: 0 }, String(reason));
    }
    const session = await start(["SKIP1"]);
    await session.show("SKIP1", 1);
    assert.equal((await session.finish()).body.skipped.count, 1);
    assert.equal((await session.decide("SKIP1", 1, option("SKIP1", 1, 5))).status, 200);
    const details = await session.details();
    assert.equal(details.result.averageScore, 5);
    assert.equal(details.result.taskReport.ignoredCount, 0);
  });

  await check("журнал звонков сохраняется на сервере и на балл не влияет", async () => {
    const session = await start(["SKIP1"]);
    const record = { key: "main:SKIP1:1:10", kind: "call", caseId: "SKIP1", cycle: 1, outcome: "missed", afterSeconds: 10, simTime: "09:10", elapsed: 10, hall: [] };
    assert.equal((await call("POST", `/api/sessions/${session.id}/tasks`, { calls: [record, { ...record, key: "x", caseId: "NOPE" }] }, session.auth)).body.calls, 1);
    await session.decide("SKIP1", 1, option("SKIP1", 1, 3));
    assert.equal((await session.finish()).body.averageScore, 3);
    const details = await session.details();
    assert.equal(details.calls.length, 1);
    assert.equal(details.calls[0].outcome, "missed");
  });

  await check("задача без таймера: пропуск после срока, который видит администратор", async () => {
    // Задача без таймера участника: срок тот же, что видит администратор (письмо 300, чат 180, видео 240, этап 180).
    const option = { id: "o", text: "a", score: 3, competencyScores: {}, effects: {} };
    const signal = (extra: object) => ({ primaryCompetency: "planning", options: [option], subject: "s", senderName: "s", message: "m", title: "t", situation: "x", timing: null, ...extra });
    const content = {
      cases: [{
        id: "K", title: "k", description: "d", trigger: { text: "t" }, primaryCompetencies: ["planning"], timing: null,
        cycles: [{ id: "c1", cycle: 1, situation: "s", signal: { content: "c" }, timing: {}, options: [option] }],
      }],
      emailCases: [signal({ id: "E" })],
      messengerCases: [signal({ id: "M" })],
      videoCases: [signal({ id: "V", timing: { decisionDeadlineSeconds: 500 } })],
    } as any;
    const { buildScoringSnapshot } = await import("../server/session-scoring");
    const { buildTaskReport } = await import("../server/task-report");
    const snapshot = buildScoringSnapshot(content, "medium", ["K"]);
    /** Какие задачи проигнорированы, если все показаны за lead секунд смены до конца по времени. */
    const ignoredAfter = (lead: number, speed = 1) => {
      const shownElapsed = 3600 - lead;
      const events = ["main_case:K:1", "email:E:1", "messenger:M:1", "video:V:1"].map((key) => (
        { taskKey: key, kind: "shown", shownElapsed, createdAt: new Date(0).toISOString() }));
      const end: import("../shared/skipped-tasks").ShiftEnd = { reason: "time_up", finishedAt: (lead / speed) * 1000, elapsed: 3600, speed };
      return buildTaskReport(snapshot, { selectedCaseIdsJson: '["K"]', timeLimit: 60 }, [], events, end)
        .report.tasks.filter((task) => task.state === "ignored").map((task) => task.sourceType).sort();
    };
    assert.deepEqual(ignoredAfter(100), []);
    assert.deepEqual(ignoredAfter(181), ["main_case", "messenger"]);
    assert.deepEqual(ignoredAfter(301), ["email", "main_case", "messenger"]);
    assert.deepEqual(ignoredAfter(501), ["email", "main_case", "messenger", "video"]);
    assert.deepEqual(ignoredAfter(301, 2), ["email", "main_case", "messenger"], "секунды смены, а не часов");
  });

  await check("восстановленная смена: показ принимается заново, старая причина конца не остаётся", async () => {
    const session = await start(["SKIP1"]);
    await session.show("SKIP1", 1);
    assert.equal((await session.finish("pause_limit", 900)).status, 200);
    assert.equal((await session.show("SKIP1", 2)).status, 409);
    const first = () => sqlite.prepare("SELECT created_at FROM session_task_events WHERE session_id = ? AND task_key = 'main_case:SKIP1:1'").get(session.id)?.created_at;
    const before = first();
    assert.equal((await call("POST", `/api/live-sessions/recover/${session.id}`, {}, staffWrite)).status, 200);
    assert.equal(first(), undefined, "показ неотвеченной задачи удалён");
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal((await session.show("SKIP1", 1)).status, 200);
    assert.notEqual(first(), before);
    assert.equal((await session.finish("manual", 30)).body.skipped.count, 1, "причина конца — новая");
  });

  await check("журнал звонков: ключ строит сервер, на смену не больше 200 записей", async () => {
    const session = await start(["SKIP1"]);
    const record = (key: string, elapsed: number) => ({ key, kind: "call", caseId: "SKIP1", cycle: 1, outcome: "missed", afterSeconds: 1, simTime: "09:10", elapsed, hall: [] });
    const send = (calls: unknown[]) => call("POST", `/api/sessions/${session.id}/tasks`, { calls }, session.auth);
    await send([record("a", 1), record("b", 1), record("c", 1)]);
    const count = () => sqlite.prepare("SELECT COUNT(*) AS n FROM session_call_log WHERE session_id = ?").get(session.id).n;
    assert.equal(count(), 1, "тот же звонок под другими ключами клиента");
    await send(Array.from({ length: 200 }, (_, index) => record("x", index + 2)));
    await send(Array.from({ length: 200 }, (_, index) => record("x", index + 500)));
    assert.equal(count(), 200);
  });

  await check("вес кейса 0: пропуск не входит в число и баллы, оценщику — отдельная пометка", async () => {
    const session = await start(["SKIP1", "SKIP2"]);
    sqlite.prepare("UPDATE simulation_sessions SET scoring_snapshot_json = json_set(scoring_snapshot_json, '$.settings.caseWeights.SKIP2', 0) WHERE id = ?").run(session.id);
    await session.show("SKIP1", 1);
    await session.show("SKIP2", 1);
    assert.deepEqual((await session.finish()).body.skipped, { count: 1, possibleGain: 5 });
    const tasks = (await session.details()).result.taskReport.tasks;
    assert.deepEqual(tasks.map((task: any) => [task.taskKey, task.state]), [["main_case:SKIP1:1", "ignored"], ["main_case:SKIP2:1", "no_weight"]]);
  });

  await check("очистка результатов: честный ноль правила 2 остаётся, записи смены удаляются каскадом", async () => {
    const skipped = await start(["SKIP1"]);
    await skipped.show("SKIP1", 1);
    await skipped.finish();
    const zero = await start(["SKIP1"]);
    await zero.decide("SKIP1", 1, option("SKIP1", 1, 3));
    await zero.finish();
    sqlite.prepare("UPDATE session_results SET average_score = 0, total_score = 0 WHERE session_id = ?").run(zero.id);
    const empty = await start(["SKIP1"]);
    await empty.show("SKIP1", 1);
    await call("POST", `/api/sessions/${empty.id}/tasks`, { calls: [{ key: "k", kind: "call", caseId: "SKIP1", cycle: 1, outcome: "missed", afterSeconds: 1, simTime: "09:10", elapsed: 1, hall: [] }] }, empty.auth);
    await empty.finish(null);
    const script = spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "script/cleanup-results-apply.ts"], { encoding: "utf8" });
    assert.equal(script.status, 0, script.stderr);
    const rows = (table: string, column: string, id: number) =>
      sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`).get(id).n;
    assert.equal(rows("simulation_sessions", "id", skipped.id), 1, "пропуски");
    assert.equal(rows("simulation_sessions", "id", zero.id), 1, "ответы с нулём");
    assert.equal(rows("simulation_sessions", "id", empty.id), 0, "ни ответов, ни пропусков");
    for (const table of ["session_task_events", "session_call_log", "session_results"]) {
      assert.equal(rows(table, "session_id", empty.id), 0, table);
    }
  });

  await check("чтение итога: ничего не пишет, чужой токен не проходит, разбор задач не отдаётся", async () => {
    const rows = (id: number) => JSON.stringify([
      sqlite.prepare("SELECT * FROM simulation_sessions WHERE id = ?").get(id),
      sqlite.prepare("SELECT * FROM session_results WHERE session_id = ?").get(id),
      sqlite.prepare("SELECT COUNT(*) AS n FROM audit_logs").get().n,
    ]);
    const read = (id: number, headers: Record<string, string>) => call("GET", `/api/sessions/${id}/result`, undefined, headers);
    const open = await start(["SKIP1"]);
    assert.equal((await read(open.id, open.auth)).status, 404);
    for (const state of ["completed", "interrupted", "recovered"]) {
      const session = await start(["SKIP1"]);
      await session.show("SKIP1", 1);
      const saved = await session.finish(state === "completed" ? "manual" : "pause_limit");
      await call("PATCH", `/api/sessions/${session.id}`, { technicalStatus: state === "completed" ? "completed" : "interrupted", completedAt: new Date().toISOString() }, session.auth);
      if (state === "recovered") assert.equal((await call("POST", `/api/live-sessions/recover/${session.id}`, {}, staffWrite)).status, 200);
      const before = rows(session.id);
      const got = await read(session.id, session.auth);
      assert.equal(got.status, 200, state);
      assert.deepEqual(got.body, saved.body, state);
      assert.ok(!("taskReportJson" in got.body) && !("shiftEndJson" in got.body), state);
      assert.equal(rows(session.id), before, state);
      assert.equal((await read(session.id, open.auth)).status, 403, state);
    }
  });

  await check("причина конца link_lost принимается и считается по сроку", async () => {
    const session = await start(["SKIP1"]);
    await session.show("SKIP1", 1);
    const result = await session.finish("link_lost");
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.skipped.count, 0, "срок по часам сервера не вышел");
  });

  await check("смена без поля scoringRule считается по прежнему правилу", async () => {
    const session = await start(["SKIP1"]);
    sqlite.prepare("UPDATE simulation_sessions SET scoring_snapshot_json = json_remove(scoring_snapshot_json, '$.scoringRule') WHERE id = ?").run(session.id);
    assert.equal((await session.show("SKIP1", 1)).body.shown, 0);
    await session.decide("SKIP1", 1, option("SKIP1", 1, 3));
    const result = await session.finish();
    assert.equal(result.body.averageScore, 3);
    assert.equal(result.body.skipped, null);
    assert.equal((await session.details()).session.scoringRule, 1);
  });
}
