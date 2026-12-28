/**
 * Зал на первом мониторе. Модуль зала с three и людьми грузится только здесь и только
 * когда открыт вид «два монитора»: при off и на узком экране его нет ни в бандле страницы, ни в сети.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import type { HotState, StoreHall } from "@/features/store-scene";
import { emptyReport, loadReport, mergeReport, saveReport, type HallReport } from "./hall-report";

export type HallModule = typeof import("@/features/store-scene");

const NO_HOT: HotState = { zones: [], waiting: [], labels: [] };
/** Дольше этого не ждём: задачи зала переходят на дашборд, пока он не догрузится. */
const HALL_GIVE_UP_MS = 20_000;

export function useHall(container: RefObject<HTMLDivElement>, { run, seed, readOnly, onOpen }: {
  run: string;
  seed: string;
  readOnly: boolean;
  onOpen: (id: string) => void;
}) {
  const [hall, setHall] = useState<{ scene: StoreHall; module: HallModule } | null>(null);
  const [progress, setProgress] = useState(0);
  const [hot, setHot] = useState<HotState>(NO_HOT);
  const [report, setReport] = useState<HallReport>(emptyReport);
  const [failed, setFailed] = useState(false);
  const [late, setLate] = useState(false);
  const open = useRef(onOpen);
  open.current = onOpen;
  const save = useRef<() => void>(() => undefined);

  useEffect(() => {
    let gone = false;
    let scene: StoreHall | null = null;
    const base = loadReport(run);
    setReport(base);
    const current = () => (scene ? mergeReport(base, scene.summary()) : base);
    save.current = () => {
      if (!scene || readOnly) return;
      saveReport(run, current());
    };
    const onHide = () => save.current();
    window.addEventListener("pagehide", onHide);
    setFailed(false);
    setLate(false);
    setProgress(0);
    const giveUp = window.setTimeout(() => setLate(true), HALL_GIVE_UP_MS);
    import("@/features/store-scene").then((module) => {
      if (gone || !container.current) return;
      scene = new module.StoreHall(container.current, { seed, readOnly, shownPersonal: base.shown });
      scene.on("progress", setProgress);
      scene.on("ready", () => setProgress(1));
      scene.on("hot", setHot);
      scene.on("openVisitor", (id) => open.current(id));
      scene.on("personal", () => {
        setReport(current());
        save.current();
      });
      setHall({ scene, module });
    }).catch((error) => {
      // без зала смена идёт дальше: все задачи есть на дашборде
      console.warn("Зал не загрузился:", error);
      if (!gone) setFailed(true);
    });
    return () => {
      gone = true;
      window.clearTimeout(giveUp);
      window.removeEventListener("pagehide", onHide);
      save.current();
      save.current = () => undefined;
      scene?.dispose();
      setHall(null);
      setHot(NO_HOT);
    };
  }, [run, readOnly]);

  /** Записать и показать то, что зал насчитал к этой секунде. */
  const keep = () => {
    if (!hall) return;
    save.current();
    if (!readOnly) setReport(loadReport(run));
  };

  const ready = Boolean(hall) && progress >= 1;
  return { hall, ready, unavailable: failed || (late && !ready), failed, progress, hot, report, keep };
}
