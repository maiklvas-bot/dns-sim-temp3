// Прохождения для приёмки кабинета администратора: шесть завершённых и одно в работе.
// Пишет только в базу из SQLITE_PATH.
import { sessionStorage } from "../server/session-storage";

if (!process.env.SQLITE_PATH) throw new Error("SQLITE_PATH не задан");

const people = [
  ["Пробный Алексей", "completed", 4, { communication: 4, responsibility: 5, planning: 3 }],
  ["Пробная Карина", "completed", 3, { communication: 3, responsibility: 4 }],
  ["Пробный Борис", "completed", 2, { communication: 2 }],
  ["Пробная Вера", "completed", 5, { planning: 5 }],
  ["Пробный Глеб", "completed", 1, { communication: 1 }],
  ["Пробная Дина", "completed", 3, { responsibility: 3 }],
  ["Пробный Ульян", "in_progress", 2, { communication: 2 }],
  // Настоящий ноль: компетенция измерена и равна нулю. Начал раньше всех, чтобы не менять порядок выборки по умолчанию.
  ["Пробный Ноль", "completed", 0, { communication: 0 }],
] as const;

people.forEach(([participantName, technicalStatus, score, competencies], index) => {
  const session = sessionStorage.createSimulationSession({
    participantName,
    participantEmail: `proba${index}@example.test`,
    evaluatorName: "Оценщик",
    startedAt: `2026-12-2${score === 0 ? 0 : index + 1}T09:00:00.000Z`,
    completedAt: technicalStatus === "completed" ? `2026-12-2${score === 0 ? 0 : index + 1}T09:40:00.000Z` : null,
    technicalStatus,
  });
  sessionStorage.addSessionAnswer({
    sessionId: session.id,
    sourceType: "main_case",
    contentId: "CASE-01",
    caseTitle: "Очередь на кассе",
    optionLevel: score,
    optionText: "Открыть вторую кассу",
    score,
    detailsJson: JSON.stringify({ timerPenalty: 1, timer: { label: "Касса" }, zoneLabel: "Касса", responsibility: "Старший смены" }),
    timestamp: "2026-12-21T09:05:00.000Z",
    simTime: "09:05",
  });
  sessionStorage.upsertSessionResult({
    sessionId: session.id,
    totalScore: score,
    averageScore: score,
    competencyAveragesJson: JSON.stringify(competencies),
  });
});
