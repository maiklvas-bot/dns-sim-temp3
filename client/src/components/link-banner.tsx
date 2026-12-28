import { useLocation } from "wouter";
import { useSimulation } from "@/context/SimulationContext";

/** Связь с сервером во время смены: что случилось и что можно сделать. */
export default function LinkBanner({ className = "", cabinet = false }: { className?: string; cabinet?: boolean }) {
  const { linkProblem, retryLink, isReadOnly } = useSimulation();
  const [, navigate] = useLocation();

  if (!linkProblem || isReadOnly) {
    return null;
  }

  const action = {
    offline: { label: "Повторить", run: retryLink },
    start: { label: "Повторить", run: retryLink },
    access: { label: "Продолжить здесь", run: retryLink },
    refused: { label: "Ввести код", run: () => navigate("/student") },
    outdated: { label: "Обновить", run: () => window.location.reload() },
    rejected: null,
    join: { label: "Повторить", run: retryLink },
  }[linkProblem.kind];

  return (
    <div
      className={cabinet
        ? `cab-note cab-wrap ${className}`
        : `flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary bg-card px-3 py-2 text-sm text-foreground ${className}`}
      role="alert"
      data-testid="link-problem"
    >
      <span>{linkProblem.message}</span>
      {action && (
        <button
          type="button"
          onClick={action.run}
          className="min-h-11 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground md:min-h-0"
          data-testid="link-problem-action"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
