import { Loader2 } from "lucide-react";
import LinkBanner from "@/components/link-banner";
import { useSimulation } from "@/context/SimulationContext";

/** Смена кончилась, а итога сервера ещё нет: чисел, PDF и Excel до него не показываем. */
export default function AwaitingResult({ cabinet = false }: { cabinet?: boolean }) {
  const { resultProblem } = useSimulation();
  return (
    <div className="flex max-w-md flex-col items-center gap-3 px-4 text-center" data-testid="awaiting-result">
      <div className="flex items-center gap-3" role="status">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
        <span className="text-base">Итог считается</span>
      </div>
      {resultProblem && <p className="text-sm" role="alert">{resultProblem}</p>}
      <LinkBanner cabinet={cabinet} />
    </div>
  );
}
