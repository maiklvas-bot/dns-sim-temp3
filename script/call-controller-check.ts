/**
 * Контроллер звонка смены на двух мониторах: 10 настоящих секунд, пауза, очередь,
 * перезагрузка, просмотр оценщиком, пропуск и ответ сообщением.
 */
import assert from "node:assert/strict";
import {
  callRecord, closeCall, emptyController, listCalls, mainCallKey, stepCalls,
  type CallSourceState, type ControllerState, type StepInput,
} from "../client/src/features/simulation/desk/call-controller";

let passed = 0;
const failures: string[] = [];
function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${String((error as Error).message).split("\n").slice(0, 8).join("\n     ")}`);
  }
}

const signal = (id: string, arrivedAt: number, extra: Record<string, unknown> = {}) => ({
  id, caseId: id, cycle: 1, type: "call", arrivedAt, isExpired: false, isAcknowledged: false, ...extra,
});
const source = (extra: Partial<CallSourceState> = {}): CallSourceState => ({
  activeSignals: [], arrivedVideoIds: [], answeredVideoIds: [], openedVideoIds: [], videoSignalMeta: {}, ...extra,
});
const input = (extra: Partial<StepInput> = {}): StepInput => ({
  dtMs: 1000, frozen: false, elapsedSeconds: 0, tickSeconds: 1, ...extra,
});

/** Прогнать n секунд; возвращает, кто звонил каждую секунду, и кого пропустили. */
function run(state: ControllerState, data: CallSourceState, seconds: number, extra: Partial<StepInput> = {}) {
  const rang: (string | null)[] = [];
  const missed: string[] = [];
  for (let i = 0; i < seconds; i += 1) {
    const result = stepCalls(state, listCalls(data), input(extra));
    state = result.state;
    rang.push(result.ringing?.contentId ?? null);
    missed.push(...result.missed.map((item) => item.call.contentId));
  }
  return { state, rang, missed };
}

check("в очередь звонков попадают только звонки и неоткрытые видеообращения без записи", () => {
  const data = source({
    activeSignals: [
      signal("a", 5), signal("visitor", 1, { type: "visitor" }), signal("zone", 1, { type: "zone_signal" }),
      signal("old", 1, { isAcknowledged: true }), signal("gone", 1, { isExpired: true }), signal("logged", 1),
    ],
    arrivedVideoIds: ["v1", "v2"], openedVideoIds: ["v2"], videoSignalMeta: { v1: { arrivedAt: 3 } },
    callLog: [{ key: mainCallKey({ caseId: "logged", cycle: 1, arrivedAt: 1 }) } as never],
  });
  assert.deepEqual(listCalls(data).map((call) => call.contentId), ["v1", "a"]);
  assert.deepEqual(listCalls({ ...data, callLog: undefined }).map((call) => call.contentId), ["logged", "v1", "a"]);
});

check("звонок идёт 10 настоящих секунд, потом пропущен", () => {
  const data = source({ activeSignals: [signal("a", 0)] });
  const first = run(emptyController(), data, 1, { dtMs: 0 });
  const ringing = run(first.state, data, 9);
  assert.deepEqual([ringing.rang.at(-1), ringing.missed], ["a", []]);
  const last = run(ringing.state, data, 2);
  assert.deepEqual([last.missed, last.rang.at(-1)], [["a"], null]);
});

check("на паузе звонок стоит", () => {
  const data = source({ activeSignals: [signal("a", 0)] });
  const started = run(emptyController(), data, 4);
  const paused = run(started.state, data, 60, { frozen: true });
  assert.deepEqual([paused.rang.at(-1), paused.missed, paused.state.leftMs[mainCallKey({ caseId: "a", cycle: 1, arrivedAt: 0 })]], ["a", [], 7000]);
});

check("два звонка идут по очереди, второму достаются свои 10 секунд", () => {
  const data = source({ activeSignals: [signal("a", 0), signal("b", 0)] });
  const all = run(emptyController(), data, 25);
  assert.deepEqual(all.missed, ["a", "b"]);
  assert.equal(all.rang.filter((id) => id === "a").length, 10);
  assert.equal(all.rang.filter((id) => id === "b").length, 10);
});

check("после перезагрузки: записанный молчит, давний пропущен молча, свежий звонит остаток", () => {
  const data = source({
    activeSignals: [signal("logged", 90), signal("stale", 50), signal("fresh", 96)],
    callLog: [{ key: mainCallKey({ caseId: "logged", cycle: 1, arrivedAt: 90 }) } as never],
  });
  const first = stepCalls(emptyController(), listCalls(data), input({ elapsedSeconds: 100, dtMs: 0 }));
  assert.deepEqual(first.missed.map((item) => item.call.contentId), ["stale"]);
  assert.equal(first.ringing?.contentId, "fresh");
  assert.equal(first.state.leftMs[first.ringing!.key], 6000);
});

check("возраст звонка считается в настоящих секундах и при ускорении", () => {
  const data = source({ activeSignals: [signal("a", 100)] });
  const first = stepCalls(emptyController(), listCalls(data), input({ elapsedSeconds: 150, tickSeconds: 10, dtMs: 0 }));
  assert.deepEqual([first.ringing?.contentId, first.state.leftMs[first.ringing!.key]], ["a", 5000]);
});

check("оценщику звонки не звонят и записи не создаются", () => {
  const data = source({ activeSignals: [signal("a", 0)] });
  const seen = run(emptyController(), data, 30, { readOnly: true });
  assert.deepEqual([seen.missed, seen.rang.filter(Boolean)], [[], []]);
});

check("ответ и сообщение закрывают вызов; запись хранит кейс, этап и до трёх меток зала", () => {
  const data = source({ activeSignals: [signal("a", 0), signal("b", 0)] });
  const started = run(emptyController(), data, 3);
  const call = listCalls(data)[0];
  const record = callRecord(call, "message", {
    leftMs: started.state.leftMs[call.key], message: "Я занят", simTime: "09:05", elapsedSeconds: 3, hall: ["1", "2", "3", "4"],
  });
  assert.deepEqual(record, {
    key: "main:a:1:0", kind: "call", caseId: "a", cycle: 1, outcome: "message", message: "Я занят",
    afterSeconds: 2, simTime: "09:05", elapsed: 3, hall: ["1", "2", "3"],
  });
  const next = run(closeCall(started.state, call.key), data, 1);
  assert.deepEqual([next.rang, next.missed], [["b"], []]);
});

console.log(`\n${passed} ок, ${failures.length} с ошибкой`);
if (failures.length) process.exit(1);
