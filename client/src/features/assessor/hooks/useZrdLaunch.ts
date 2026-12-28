/** Настройка и создание матча ЗРД: общие для старого и нового вида. */
import { useState } from "react";
import type { Difficulty } from "@shared/zrd/types";
import type { ScenarioId, WinMode, MissionMode, SwanFrequency, AiLevel, KpiId } from "@shared/zrd/match-types";
import { RRS_IDS } from "@shared/zrd/match-types";
import { SCENARIOS } from "@shared/zrd/content-scenarios";
import { createZrdMatch, type CreatedMatchSeat } from "../../zrd/zrd-match-api";
import type { SeatDraft, SeatMode } from "./zrd-types";

export function useZrdLaunch() {
  const [scenario, setScenario] = useState<ScenarioId>("conquest");
  const [difficulty, setDifficulty] = useState<Difficulty>(3);
  const [winMode, setWinMode] = useState<WinMode>("year");
  const [missionMode, setMissionMode] = useState<MissionMode>("auto");
  const [missionIds, setMissionIds] = useState<string[]>(SCENARIOS.conquest.missionIds);
  const [keyMissionId, setKeyMissionId] = useState<string>(SCENARIOS.conquest.keyMissionId);
  // «Гонка»: своя цель финиша вместо встроенного порога ключевой миссии (KPI гарантированно связан с картами — computeKpi считается из тех же ресурсов/метрик, что и все остальные миссии)
  const [customRaceTarget, setCustomRaceTarget] = useState(false);
  const [raceTargetKpi, setRaceTargetKpi] = useState<KpiId>("sales_growth");
  const [raceTargetValue, setRaceTargetValue] = useState(75);
  const [swanFrequency, setSwanFrequency] = useState<SwanFrequency>("standard");
  const [minutesPerTick, setMinutesPerTick] = useState(6);
  const [seats, setSeats] = useState<SeatDraft[]>(
    RRS_IDS.map((rrsId, i) => ({ rrsId, mode: i === 0 ? "human" : "ai", name: "", aiLevel: 3 as AiLevel })),
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: number; seats: CreatedMatchSeat[] } | null>(null);

  // выбор сценария подтягивает его дефолты (режим победы, лебеди, авто-миссии)
  const pickScenario = (id: ScenarioId) => {
    const sc = SCENARIOS[id];
    setScenario(id);
    setWinMode(sc.winModeDefault);
    setSwanFrequency(sc.swanFrequencyDefault);
    setMissionIds(sc.missionIds);
    setKeyMissionId(sc.keyMissionId);
  };

  const toggleMission = (id: string) => {
    setMissionIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (!next.includes(keyMissionId) && next.length > 0) setKeyMissionId(next[0]);
      return next;
    });
  };

  const updateSeat = (idx: number, patch: Partial<SeatDraft>) =>
    setSeats((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));

  const activeSeats = seats.filter((s) => s.mode !== "off").length;
  const humanSeats = seats.filter((s) => s.mode === "human");
  const canCreate = activeSeats >= 1
    && (missionMode === "auto" || missionIds.length > 0)
    && humanSeats.every((s) => s.name.trim().length > 0);

  const handleCreate = async () => {
    setError(null);
    setCreating(true);
    try {
      const result = await createZrdMatch({
        scenario,
        difficulty,
        winMode,
        missionMode,
        missionIds: missionMode === "manual" ? missionIds : undefined,
        keyMissionId: winMode === "race" ? keyMissionId : undefined,
        raceTargetKpi: winMode === "race" && customRaceTarget ? raceTargetKpi : undefined,
        raceTargetValue: winMode === "race" && customRaceTarget ? raceTargetValue : undefined,
        swanFrequency,
        minutesPerTick,
        seats: seats.map((s) => ({
          rrsId: s.rrsId,
          controller: s.mode,
          participantName: s.mode === "human" ? s.name.trim() : undefined,
          aiLevel: s.mode === "ai" ? s.aiLevel : undefined,
        })),
      });
      setCreated(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось создать матч");
    } finally {
      setCreating(false);
    }
  };

  /** Следующий матч начинается с тех же значений по умолчанию, что и новое окно запуска. */
  const reset = () => {
    pickScenario("conquest");
    setDifficulty(3);
    setMissionMode("auto");
    setCustomRaceTarget(false);
    setRaceTargetKpi("sales_growth");
    setRaceTargetValue(75);
    setMinutesPerTick(6);
    setSeats(RRS_IDS.map((rrsId, i) => ({ rrsId, mode: i === 0 ? "human" : "ai", name: "", aiLevel: 3 as AiLevel })));
    setError(null);
    setCreated(null);
  };

  return {
    reset,
    scenario,
    setScenario,
    difficulty,
    setDifficulty,
    winMode,
    setWinMode,
    missionMode,
    setMissionMode,
    missionIds,
    setMissionIds,
    keyMissionId,
    setKeyMissionId,
    customRaceTarget,
    setCustomRaceTarget,
    raceTargetKpi,
    setRaceTargetKpi,
    raceTargetValue,
    setRaceTargetValue,
    swanFrequency,
    setSwanFrequency,
    minutesPerTick,
    setMinutesPerTick,
    seats,
    setSeats,
    creating,
    setCreating,
    error,
    setError,
    created,
    setCreated,
    pickScenario,
    toggleMission,
    updateSeat,
    activeSeats,
    humanSeats,
    canCreate,
    handleCreate,
  };
}

export type ZrdLaunchState = ReturnType<typeof useZrdLaunch>;
