/** Кабинет оценщика в новом виде: меню и пять экранов. Состояние и действия приходят из страницы. */
import { SCENARIOS } from "@shared/zrd/content-scenarios";
import type { AssessorWorkspaceState } from "@/features/assessor/hooks/useAssessorWorkspace";
import type { EvaluatorCabState } from "@/hooks/useEvaluatorCab";
import type { StaffExit } from "@/hooks/useStaffExit";
import StaffServiceDialogs from "./StaffServiceDialogs";
import { CabDialog } from "./CabDialog";
import { CabShell, CabTheme } from "./CabShell";
import ManualSetup from "./ManualSetup";
import NewShift from "./NewShift";
import { ConfirmDelete, ResultsScreen, ShiftsScreen } from "./Shifts";
import { staffMenu } from "./staff-menu";
import { ZrdMatch, ZrdSetup } from "./ZrdScreens";
import { completedSolo } from "@/hooks/useStaffShifts";

interface Props { workspace: AssessorWorkspaceState; cab: EvaluatorCabState }

export default function EvaluatorCab({ workspace, cab, exit }: Props & { exit: StaffExit }) {
  const w = workspace;
  const zrdCount = w.monitorSessions.filter((item) => item.status !== "completed").length + w.activeZrdMatchCount;
  const completed = completedSolo(w.monitorSessions, cab.staffResults.data ?? []);
  const zrdDone = w.monitorZrdMatches.filter((item) => item.status === "completed").length;
  const menu = staffMenu({
    screen: cab.screen,
    counts: { shifts: zrdCount, results: completed.live.length + completed.stored.length + zrdDone },
    user: w.staffPrincipalQuery.data?.displayName,
    go: cab.go,
    onHelp: () => cab.service.setHelpOpen(true),
    onFeedback: () => cab.service.setFeedbackOpen(true),
    onRoles: () => w.navigate("/"),
    exit,
  });
  return (
    <CabShell menu={menu}>
      <main className="cab-main" data-testid={`cab-screen-${cab.screen}`}>
        {cab.screen === "new" && <NewShift workspace={w} go={cab.go} />}
        {cab.screen === "manual" && <ManualSetup workspace={w} go={cab.go} />}
        {cab.screen === "zrd" && (cab.zrd.created ? (
          <>
            <header className="cab-hd">
              <div className="cab-hd-title"><h1>Матч ЗРД создан</h1><small>Передайте участникам коды</small></div>
              <button type="button" className="cab-btn" onClick={cab.zrd.reset}>Настроить ещё матч</button>
              <button type="button" className="cab-btn cab-primary" onClick={() => { cab.zrd.reset(); cab.go("shifts"); }}>Готово</button>
            </header>
            <section className="cab-pn"><ZrdMatch matchId={cab.zrd.created.id} seats={cab.zrd.created.seats} knownNames={w.knownParticipantNames} /></section>
          </>
        ) : <ZrdSetup zrd={cab.zrd} knownNames={w.knownParticipantNames} />)}
        {cab.screen === "shifts" && <ShiftsScreen workspace={w} cab={cab} go={cab.go} />}
        {cab.screen === "results" && <ResultsScreen workspace={w} cab={cab} go={cab.go} />}
      </main>
    </CabShell>
  );
}

/** Окна стоят рядом с видом: смена ширины их не закрывает. */
export function EvaluatorDialogs({ workspace, cab, exit, wide }: Props & { exit: StaffExit; wide: boolean }) {
  const match = workspace.monitorZrdMatches.find((item) => item.id === cab.matchId);
  const about = match ? ` · ${SCENARIOS[match.scenario]?.title ?? match.scenario} · месяц ${match.tick}/12` : "";
  return (
    <CabTheme>
      {cab.matchId !== null && (
        <CabDialog title={`Матч ЗРД #${cab.matchId}${about}`} onClose={() => cab.setMatchId(null)} wide testId="match-dialog">
          <ZrdMatch key={cab.matchId} matchId={cab.matchId} seats={(match?.seats ?? []).map((seat) => ({ ...seat, aiLevel: null }))} knownNames={workspace.knownParticipantNames} />
        </CabDialog>
      )}
      <ConfirmDelete workspace={workspace} cab={cab} />
      <StaffServiceDialogs service={cab.service} exit={exit} screen={cab.screen} showAdmin={wide} />
    </CabTheme>
  );
}
