/** Тексты стола и отчёт зала: имена и роли, обрезка по словам, деньги, вторая касса, хранение итога. */
import assert from "node:assert/strict";
import { clipWords, hallMarkZone, lowerRole, mentionsSecondCash, money, pausedSeconds, pauseStopNotice, pauseWouldEndShift, splitSource } from "../client/src/features/simulation/desk/desk-text";
import { emptyReport, loadReport, mergeReport, saveReport } from "../client/src/features/simulation/desk/hall-report";

let passed = 0;
function check(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

check("имя и роль источника", () => {
  assert.deepEqual(splitSource("Старший продавец Артём Кузнецов"), { name: "Артём Кузнецов", role: "Старший продавец" });
  assert.deepEqual(splitSource("Региональный директор Кириллов Д.А."), { name: "Кириллов Д.А.", role: "Региональный директор" });
  assert.deepEqual(splitSource("Логист сети Игорь Николаевич Власов"), { name: "Игорь Николаевич Власов", role: "Логист сети" });
  assert.deepEqual(splitSource("Борис Аркадьевич Тихонов, VIP-клиент"), { name: "Борис Аркадьевич Тихонов", role: "VIP-клиент" });
  assert.deepEqual(splitSource("Руслан Батыров (наставник)"), { name: "Руслан Батыров", role: "наставник" });
  assert.deepEqual(splitSource("Книга отзывов и предложений (физическая)").role, "физическая");
  assert.equal(splitSource("Система мониторинга очереди + визуальная оценка зала").role, "");
});

check("должность после запятой со строчной, сокращения не трогаем", () => {
  assert.equal(lowerRole("Директор магазина"), "директор магазина");
  assert.equal(lowerRole("ЗУМ DNS-Тобольск"), "ЗУМ DNS-Тобольск");
});

check("обрезка только по целым словам", () => {
  const title = "Пиковая нагрузка: перераспределение людей";
  assert.equal(clipWords(title, 60), title);
  assert.equal(clipWords(title, 30), "Пиковая нагрузка…");
});

check("деньги в изменениях показателей", () => {
  assert.equal(money("+65K₽"), "+65 тыс. ₽");
  assert.equal(money("+172₽"), "+172 ₽");
  assert.equal(money("-2%"), "-2%");
});

check("вторая касса в тексте решения", () => {
  for (const text of ["Открыть вторую кассу", "Отправить Олега на кассу", "Попросить открыть кассу", "Нужен второй кассир", "Кассу откроет второй сотрудник"]) {
    assert.ok(mentionsSecondCash(text), text);
  }
  for (const text of ["Провести планёрку", "Проверить кассу вечером", "Открыть склад. Второй раз напомнить"]) assert.ok(!mentionsSecondCash(text), text);
});

check("метка только у отделов зала", () => {
  assert.equal(hallMarkZone(["склад"]), "склад");
  assert.equal(hallMarkZone(["начальство"]), null);
  assert.equal(hallMarkZone(undefined), null);
});

check("отчёт зала переживает перезагрузку и сбрасывается с новой сменой", () => {
  const map = new Map<string, string>();
  const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
  const first = mergeReport(emptyReport(), { log: [], bought: 2, left: 1, shown: { artem: 1 } });
  saveReport("a", first, store);
  const again = mergeReport(loadReport("a", store), { log: [], bought: 1, left: 0, shown: { artem: 1, client: 1 } });
  assert.deepEqual(again, { log: [], bought: 3, left: 1, shown: { artem: 1, client: 1 } });
  assert.deepEqual(loadReport("b", store), emptyReport());
  map.set("dns-desk-hall", "{");
  assert.deepEqual(loadReport("a", store), emptyReport());
});

const done = (seconds: number) => ({ startedAtUnixMs: 0, endedAtUnixMs: seconds * 1000, durationSeconds: seconds });
const running = { startedAtUnixMs: 1_000_000, endedAtUnixMs: null, durationSeconds: 0 };

check("пауза: идущая входит в сумму, предел 30 минут виден и до паузы, и на паузе", () => {
  const now = running.startedAtUnixMs + 600_000;
  assert.equal(pausedSeconds([done(100), running], now), 700);
  assert.equal(pauseWouldEndShift({ isPaused: true, pauses: [done(1200), running] }, now), false, "ровно 30 минут ещё можно");
  assert.equal(pauseWouldEndShift({ isPaused: true, pauses: [done(1201), running] }, now), true);
  assert.equal(pauseWouldEndShift({ isPaused: false, pauses: [done(1800)] }, now), true);
  assert.equal(pauseWouldEndShift({ isPaused: false, pauses: [done(1799)] }, now), false);
});

check("пауза: пять раз можно, шестое нажатие завершает смену", () => {
  const five = Array.from({ length: 5 }, () => done(1));
  assert.equal(pauseWouldEndShift({ isPaused: false, pauses: five.slice(1) }), false);
  assert.equal(pauseWouldEndShift({ isPaused: false, pauses: five }), true);
  assert.equal(pauseWouldEndShift({ isPaused: true, pauses: five }, 0), false);
});

check("причина остановки по паузам называется в обоих случаях", () => {
  const press = "Симуляция остановлена: превышены ограничения по паузам (макс. 5 пауз и 30 минут суммарно).";
  const resume = "Симуляция завершена из-за нарушения правил пауз: более 5 пауз или более 30 минут суммарно.";
  assert.equal(pauseStopNotice(press), press);
  assert.equal(pauseStopNotice(resume), resume);
  assert.equal(pauseStopNotice("Позвал второго кассира"), undefined);
});

console.log(`desk-text-check: ${passed} проверок пройдено`);
