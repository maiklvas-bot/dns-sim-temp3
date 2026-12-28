import { useState } from "react";
import { useLocation } from "wouter";
import { useSimulation } from "@/context/SimulationContext";
import { primeAudioPlayback } from "@/data/audio-map";
import {
  joinRemoteLiveSimulation,
  resetLiveSimulation,
  setPendingLiveSimulationState,
  setLiveSimulationRole,
} from "@/lib/live-session";
import { joinByCode } from "@/lib/join-by-code";
import { joinZrdMatch } from "@/features/zrd/zrd-match-api";
import { storeZrdSeat } from "@/features/zrd/useZrdMatch";

/** Вход по коду смены или матча ЗРД. */
export function useJoinByCode() {
  const [, navigate] = useLocation();
  const { dispatch } = useSimulation();
  const [accessCode, setAccessCode] = useState("");
  const [participantEmail, setParticipantEmail] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  const handleJoin = async () => {
    const normalizedCode = accessCode.trim().toUpperCase();
    if (!normalizedCode) {
      setJoinError("Введите код сессии, который передал оценщик.");
      return;
    }

    setJoinError(null);
    setIsJoining(true);

    try {
      await primeAudioPlayback();
      dispatch({ type: "RESET" });
      resetLiveSimulation();
      const joined = await joinByCode({
        joinZrd: () => joinZrdMatch(normalizedCode),
        joinLive: () => joinRemoteLiveSimulation(normalizedCode, participantEmail.trim() || undefined),
      });
      if (joined.kind === "zrd") {
        storeZrdSeat(joined.seat.matchId, joined.seat.seatIdx, joined.seat.token);
        navigate("/zrd");
        return;
      }
      setPendingLiveSimulationState(joined.session);
      setLiveSimulationRole("student");
      navigate("/simulation");
    } catch (error) {
      console.error("Failed to join live session", error);
      setJoinError((error as { status?: number }).status === 429 ? "Слишком много попыток. Подождите и попробуйте снова." : "Код не найден: ни живой сессии, ни матча ЗРД. Проверьте код у оценщика.");
    } finally {
      setIsJoining(false);
    }
  };

  return { accessCode, setAccessCode, participantEmail, setParticipantEmail, joinError, isJoining, handleJoin };
}
