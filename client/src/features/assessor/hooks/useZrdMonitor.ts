/** Коды, наблюдение и управление матчем ЗРД: общие для старого и нового вида. */
import { useEffect, useMemo, useState } from "react";
import type { RrsId } from "@shared/zrd/match-types";
import { BLACK_SWANS } from "@shared/zrd/content-swans";
import {
  fetchObserverView, triggerMatchSwan, setMatchPaused, attachZrdPlayer,
  type CreatedMatchSeat, type ObserverResponse,
} from "../../zrd/zrd-match-api";

export function joinLink(matchId: number, code: string): string {
  return `${window.location.origin}/?id=${matchId}&seat=${code}#/zrd`;
}

export function useZrdMonitor(matchId: number, seats: CreatedMatchSeat[]) {
  const [copied, setCopied] = useState<string | null>(null);
  const [obs, setObs] = useState<ObserverResponse | null>(null);
  const [swanId, setSwanId] = useState(BLACK_SWANS[0].id);
  const [swanTarget, setSwanTarget] = useState<RrsId | "all">("all");
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [attachNames, setAttachNames] = useState<Record<number, string>>({});
  const [attaching, setAttaching] = useState<number | null>(null);

  const load = async () => {
    try {
      const data = await fetchObserverView(matchId);
      setObs(data);
    } catch { /* повторим на следующем тике */ }
  };
  useEffect(() => {
    let alive = true;
    const tick = async () => { if (alive) await load(); };
    void tick();
    const t = setInterval(tick, 5000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId]);

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* clipboard недоступен */ }
  };

  // живой состав мест: после подключения игрока observer отдаёт свежие коды
  const liveSeats = obs?.seatAccess ?? seats;
  const humanSeats = useMemo(() => liveSeats.filter((s) => s.controllerKind === "human"), [liveSeats]);
  const attachableSeats = useMemo(
    () => (obs && obs.status !== "completed" ? liveSeats.filter((s) => s.controllerKind !== "human") : []),
    [liveSeats, obs],
  );

  const attach = async (seatIdx: number) => {
    const name = (attachNames[seatIdx] ?? "").trim();
    if (!name) return;
    setAttaching(seatIdx);
    setActionMsg(null);
    try {
      await attachZrdPlayer(matchId, seatIdx, name);
      await load();
      setActionMsg(`Игрок ${name} подключён — передайте ему код`);
    } catch (e) {
      setActionMsg(e instanceof Error ? e.message : "Не удалось подключить игрока");
    } finally {
      setAttaching(null);
    }
  };

  const triggerSwan = async () => {
    setActionMsg(null);
    try { await triggerMatchSwan(matchId, swanId, swanTarget); setActionMsg("Лебедь запущен"); }
    catch (e) { setActionMsg(e instanceof Error ? e.message : "Не удалось запустить"); }
  };

  const togglePause = async () => {
    if (!obs) return;
    setActionMsg(null);
    try { await setMatchPaused(matchId, !obs.paused); setActionMsg(obs.paused ? "Возобновлено" : "Пауза"); }
    catch (e) { setActionMsg(e instanceof Error ? e.message : "Не удалось переключить"); }
  };

  return {
    copied,
    setCopied,
    obs,
    setObs,
    swanId,
    setSwanId,
    swanTarget,
    setSwanTarget,
    actionMsg,
    setActionMsg,
    attachNames,
    setAttachNames,
    attaching,
    setAttaching,
    load,
    copy,
    liveSeats,
    humanSeats,
    attachableSeats,
    attach,
    triggerSwan,
    togglePause,
  };
}
