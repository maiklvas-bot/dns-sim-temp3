/**
 * Правило оценки 2 (пропущенные задачи): чистые проверки состояний, балла и компетенций.
 * Запускается из score-authority-check (входит в npm test).
 */
import assert from "node:assert/strict";
import { calculateSimulationScoreSummary } from "../shared/simulation-scoring";
import {
  classifyTask,
  ignoredDecision,
  isHonestZero,
  pickHighlights, possibleGain,
  type ShiftEnd,
  type TaskFacts,
} from "../shared/skipped-tasks";
import { createTaskReporter } from "../client/src/features/simulation-engine/persistence/task-reporter";
import { createSingleFlight } from "../client/src/features/simulation-engine/persistence/single-flight";
import { clearQueueDraft, openQueueDraft, readQueueDraft } from "../client/src/features/assessor/queue-draft";
import { savePersistedResult, updatePersistedSession } from "../client/src/features/simulation-engine/persistence/session-sync-client";

const timeUp: ShiftEnd = { reason: "time_up", finishedAt: 600_000, elapsed: 600, speed: 1 };
const manual: ShiftEnd = { ...timeUp, reason: "manual" };
const shown: TaskFacts = { answered: false, hasOptions: true, shownAt: 0, shownElapsed: 0, deadlineSeconds: 120 };

assert.equal(classifyTask({ ...shown, answered: true }, timeUp), "answered");
assert.equal(classifyTask({ ...shown, answered: true, hasOptions: false }, timeUp), "answered", "ответ засчитан всегда");
assert.equal(classifyTask(shown, timeUp), "ignored", "срок истёк");
assert.equal(classifyTask(shown, manual), "ignored");
assert.equal(classifyTask({ ...shown, deadlineSeconds: null }, manual), "ignored", "сам завершил с открытой задачей");
assert.equal(classifyTask({ ...shown, deadlineSeconds: null }, timeUp), "not_enough_time", "своего срока нет");
assert.equal(classifyTask({ ...shown, deadlineSeconds: 900 }, timeUp), "not_enough_time");
assert.equal(classifyTask(shown, { ...timeUp, reason: "pause_limit" }), "not_enough_time");
assert.equal(classifyTask(shown, { ...timeUp, reason: null }), "not_enough_time", "обрыв, причина неизвестна");
assert.equal(classifyTask({ ...shown, shownAt: null }, manual), "not_shown");
assert.equal(classifyTask({ ...shown, hasOptions: false }, manual), "error");
// Время ставит сервер: заявленное клиентом время смены только смягчает.
assert.equal(classifyTask(shown, { ...timeUp, finishedAt: 60_000 }), "not_enough_time", "по часам сервера прошла минута");
assert.equal(classifyTask(shown, { ...timeUp, elapsed: 60 }), "not_enough_time", "пауза или закрытая вкладка: смена не шла");
assert.equal(classifyTask(shown, { ...timeUp, finishedAt: 60_000, speed: 10 }), "ignored", "ускоренная смена");

// Время, когда ответ висел без связи, в срок задачи не идёт.
assert.equal(classifyTask(shown, { ...timeUp, blocked: [[50, 550]] }), "not_enough_time", "на задачу оставалось 100 с из 120");
assert.equal(classifyTask(shown, { ...timeUp, blocked: [[0, 30], [700, 900]] }), "ignored", "570 с без помех");
assert.equal(classifyTask({ ...shown, shownElapsed: 550, deadlineSeconds: 40 }, { ...timeUp, blocked: [[0, 500]] }), "ignored", "связь вернулась до показа");

// Сбой в самом конце не трогает задачи, ждавшие дольше срока.
assert.equal(classifyTask(shown, { ...timeUp, blocked: [[595, 600]] }), "ignored");
// Пересекающиеся отрезки [0,100] и [50,150] дают 150 с, а не 200.
const overlapped: ShiftEnd = { ...timeUp, finishedAt: 300_000, elapsed: 300, blocked: [[50, 150], [0, 100]] };
assert.equal(classifyTask({ ...shown, deadlineSeconds: 149 }, overlapped), "ignored");
assert.equal(classifyTask({ ...shown, deadlineSeconds: 150 }, overlapped), "not_enough_time");
// Показ дошёл до сервера на 100-й секунде после обрыва [0,100]: из серверного времени обрыв не вычитается дважды.
assert.equal(classifyTask({ ...shown, shownAt: 100_000 }, { ...timeUp, finishedAt: 230_000, elapsed: 230, blocked: [[0, 100]] }), "ignored");
// «Завершить» без связи считается по сроку.
const linkLost: ShiftEnd = { ...timeUp, reason: "link_lost", blocked: [[500, 600]] };
assert.equal(classifyTask(shown, linkLost), "ignored");
assert.equal(classifyTask({ ...shown, shownAt: 550_000, shownElapsed: 550 }, linkLost), "not_enough_time");

// Очистка результатов: у правила 2 ноль при ответах или пропусках — настоящий итог.
const rule2 = (ignoredCount: number, averageScore = 0) => ({ scoringRule: 2, averageScore, taskReportJson: JSON.stringify({ ignoredCount }) });
assert.equal(isHonestZero(rule2(1), 0), true);
assert.equal(isHonestZero(rule2(0), 3), true, "ответы есть, все с нулём");
assert.equal(isHonestZero(rule2(0), 0), false);
assert.equal(isHonestZero(rule2(0, 4), 1), false, "обычный отбор по доле ответов остаётся");
assert.equal(isHonestZero({ ...rule2(1), scoringRule: 1 }, 3), false);

// Ответы 5, 3, 4, одна игнорирована, одна не показана, одна с ошибкой → сумма 12, средний 3,0.
const answered = [5, 3, 4].map((score, index) => ({
  caseId: `M${index}`, sourceType: "main_case", score, competencyScores: { planning: score },
}));
const facts: Record<string, TaskFacts> = { skip: shown, unseen: { ...shown, shownAt: null }, broken: { ...shown, hasOptions: false } };
const skipped = Object.entries(facts)
  .filter(([, task]) => classifyTask(task, timeUp) === "ignored")
  .map(([id]) => ignoredDecision({
    contentId: id, sourceType: "main_case",
    primaryCompetencies: ["planning", "delegation", "communication"],
    options: [{ score: 5, competencyScores: { planning: 5, communication: 3, stress_resistance: 2 } }],
  }));
const summary = calculateSimulationScoreSummary({ decisions: [...answered, ...skipped], difficulty: "medium" });
assert.equal(summary.totalScore, 12);
assert.equal(summary.averageScore, 3);
assert.equal(summary.competencyAverages.planning, 3);
assert.equal(summary.competencyAverages.communication, 0, "первичная и измеряется вариантом: честный ноль");
assert.ok(!("delegation" in summary.competencyAverages), "вариантами не измеряется");
assert.ok(!("stress_resistance" in summary.competencyAverages), "не первичная");

// Вес 0 не влияет никуда.
const weightless = calculateSimulationScoreSummary({
  decisions: [...answered, ...skipped], difficulty: "medium", settings: { caseWeights: { skip: 0 } },
});
assert.equal(weightless.averageScore, 4);
assert.ok(!("communication" in weightless.competencyAverages));

assert.equal(possibleGain(
  [{ contentId: "a", sourceType: "main_case", options: [{ score: 2 }, { score: 4 }] }, { contentId: "b", sourceType: "email", options: [{ score: 5 }] }],
  { difficulty: "medium", settings: { caseWeights: { a: 50 } } },
), 7);

// Правило 2: измеренный ноль не бывает сильной стороной, компетенция не стоит в обоих списках.
const picked = (values: number[], count = 3) => {
  const { strengths, weaknesses } = pickHighlights(values.map((avg, id) => ({ id, avg })), count, 4);
  return [strengths.map((item) => item.avg), weaknesses.map((item) => item.avg)];
};
assert.deepEqual(picked([0, 0, 0, 0]), [[], [0, 0, 0]]);
assert.deepEqual(picked([3, 3, 3]), [[], [3, 3, 3]]);
assert.deepEqual(picked([5, 0]), [[5], [0]]);
assert.deepEqual(picked([5, 4.5, 4]), [[5, 4.5, 4], []]);
assert.deepEqual(picked([5, 4, 3, 2, 1, 0]), [[5, 4, 3], [0, 1, 2]]);
assert.deepEqual(picked([3, 0], 2), [[], [0, 3]]);
// Равные баллы не делятся: сильная сторона строго выше каждой из зон развития.
assert.deepEqual(picked([3, 3, 3], 2), [[], [3, 3]]);
assert.deepEqual(picked([4.5, 3, 3, 3], 3), [[4.5], [3, 3, 3]]);

// Повторный запуск во время отправки не теряется.
const flight = createSingleFlight();
assert.equal(flight.start(), true);
assert.equal(flight.finish(), false, "никто не просил повторить");
assert.equal(flight.start(), true);
assert.equal(flight.start(), false);
assert.equal(flight.finish(), true, "просили во время отправки");
assert.equal(flight.start(), true);
assert.equal(flight.finish(), false);

// Кабинет, оставшийся на экране после выхода, не записывает ФИО заново.
const mounted = openQueueDraft();
mounted.save({ setups: [], activeId: "a" });
clearQueueDraft();
mounted.save({ setups: [], activeId: "a" });
assert.equal(readQueueDraft(), null, "запись после выхода");
const next = openQueueDraft();
next.save({ setups: [], activeId: "b" });
assert.equal(readQueueDraft()?.activeId, "b");
clearQueueDraft();

// Отправка итога и статуса не висит бесконечно.
async function requestTimeouts() {
  const original = globalThis.fetch;
  const limited: boolean[] = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    limited.push(Boolean(init?.signal));
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    await savePersistedResult(1, {});
    await updatePersistedSession(1, {});
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(limited, [true, true], "PUT итога и PATCH статуса с таймаутом");
}

// Очередь показа: при обрыве то же уходит ещё раз, повторы не дублируются, отказ по существу не повторяется.
export const reporterChecks = (async () => {
  await requestTimeouts();
  const sent: string[][] = [];
  let failures: Array<{ status?: number }> = [{}, { status: 503 }];
  const reporter = createTaskReporter(async (payload) => {
    const failure = failures.shift();
    if (failure) throw failure;
    sent.push(payload.shown.map((task) => task.contentId));
  }, () => 1);
  const task = { sourceType: "main_case" as const, contentId: "a", cycle: 1, elapsed: 1 };
  reporter.add({ shown: [task], calls: [] });
  reporter.add({ shown: [task, { ...task, contentId: "b" }], calls: [] });
  // Пока связи нет, ждущий узнаёт об этом сразу; очередь и повтор остаются.
  await assert.rejects(reporter.drained());
  await assert.rejects(reporter.drained(), { status: 503 });
  await reporter.drained();
  assert.deepEqual(sent.flat(), ["a", "b"]);
  failures = [{ status: 409 }];
  reporter.add({ shown: [{ ...task, contentId: "c" }], calls: [] });
  await reporter.drained();
  assert.deepEqual(sent.flat(), ["a", "b"]);
  // Доступ потерян: очередь остаётся и уходит после нового токена.
  failures = [{ status: 401 }];
  reporter.add({ shown: [{ ...task, contentId: "d" }], calls: [] });
  await assert.rejects(reporter.drained(), { status: 401 });
  assert.deepEqual(sent.flat(), ["a", "b"]);
  reporter.add({ shown: [{ ...task, contentId: "d" }], calls: [] });
  await reporter.drained();
  assert.deepEqual(sent.flat(), ["a", "b", "d"]);
  reporter.stop();
  console.log("skipped-tasks: проверки правила и очереди пройдены");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
