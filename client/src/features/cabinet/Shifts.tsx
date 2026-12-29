/** «Смены» и «Результаты»: таблицы, фильтры, коды, переход к наблюдению и отчёту. */
import { completedSolo, type StaffResultRow } from "@/hooks/useStaffShifts";
import { hasResultScore } from "@/lib/result-rules";
import { ruleLabel, SCORING_RULE } from "@shared/skipped-tasks";
import { ClipboardCheck, Eye, FileText, Plus, Trash2 } from "lucide-react";
import type { AssessorWorkspaceState } from "@/features/assessor/hooks/useAssessorWorkspace";
import type { EvaluatorCabState } from "@/hooks/useEvaluatorCab";
import { SCENARIOS } from "@shared/zrd/content-scenarios";
import type { LiveSimulationMonitorSummary } from "@shared/live-session";
import { CabDialog, Segmented } from "./CabDialog";
import { TipButton } from "./CabShell";
import { CodeButton } from "./controls";
import type { CabScreen } from "./staff-menu";

type Match = AssessorWorkspaceState["monitorZrdMatches"][number];
interface Props { workspace: AssessorWorkspaceState; cab: EvaluatorCabState; go: (screen: CabScreen) => void }

const DIFFICULTY: Record<string, string> = { easy: "Лёгкий", medium: "Средний", hard: "Сложный" };
const difficultyLabel = (value: unknown) => (typeof value === "string" ? DIFFICULTY[value] ?? value : "нет данных");
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const day = (value: string | number | null | undefined) => (value ? new Date(value).toLocaleDateString("ru-RU") : "нет данных");

const matches = (name: string, search: string) => name.toLowerCase().includes(search.trim().toLowerCase());
const humans = (match: Match) => match.seats.filter((seat) => seat.controllerKind === "human");
const matchName = (match: Match) => humans(match).map((seat) => seat.participantName).join(", ") || "только ИИ";

function nextCopy(workspace: AssessorWorkspaceState, go: (screen: CabScreen) => void) {
  workspace.addParticipantSetup("copy");
  go("new");
}

function MatchTable({ rows, workspace, cab }: { rows: Match[] } & Pick<Props, "workspace" | "cab">) {
  if (rows.length === 0) return null;
  return (
    <section className="cab-pn">
      <h2>Матчи ЗРД</h2>
      <div className="cab-tbl-wrap">
        <table data-testid="zrd-table">
          <thead><tr><th>Матч и участники</th><th>Состояние</th><th>Коды</th><th>Ход</th><th>Сложность</th><th aria-label="Действия" /></tr></thead>
          <tbody>
            {rows.map((match) => (
              <tr key={match.id}>
                <td><span className="cab-pair"><b>#{match.id} · {matchName(match)}</b><small>Оценщик: {match.evaluatorName || "—"} · {SCENARIOS[match.scenario]?.title ?? match.scenario}</small></span></td>
                <td>{match.paused ? "Пауза" : workspace.getStatusLabel(match.status === "in_progress" ? "running" : match.status).label}</td>
                <td><div className="cab-row cab-wrap">
                  {humans(match).length === 0 && <span className="cab-mute">—</span>}
                  {humans(match).map((seat) => <CodeButton key={seat.seatIdx} code={seat.accessCode ?? ""} copied={workspace.copiedAccessCode === seat.accessCode} onCopy={() => workspace.copyAccessCode(seat.accessCode ?? "")} />)}
                </div></td>
                <td className="cab-n">Мес {match.tick}/12 · Кв {match.quarter}</td>
                <td className="cab-n">{match.difficulty} из 5</td>
                <td><div className="cab-row cab-end"><button type="button" className="cab-btn" onClick={() => cab.setMatchId(match.id)}><Eye />Открыть матч</button></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DeleteButton({ session, cab, workspace }: { session: LiveSimulationMonitorSummary } & Pick<Props, "workspace" | "cab">) {
  return (
    <TipButton tip="Удалить" className="cab-btn cab-square cab-danger-icon" aria-label={`Удалить смену: ${session.participantName}`} disabled={workspace.removeLoadingId === session.liveSessionId}
      onClick={() => cab.setPendingDelete({ id: session.liveSessionId, name: session.participantName, completed: session.status === "completed" })}>
      <Trash2 />
    </TipButton>
  );
}

export function ConfirmDelete({ workspace, cab }: Pick<Props, "workspace" | "cab">) {
  const target = cab.pendingDelete;
  if (!target) return null;
  return (
    <CabDialog title="Удалить смену?" onClose={() => cab.setPendingDelete(null)} testId="delete-dialog"
      description={`${target.name} — ${target.completed ? "смена уйдёт из списка; сохранённый отчёт останется в «Результатах»." : "участник потеряет доступ к смене, код перестанет действовать."}`}>
      <div className="cab-row cab-end">
        <button type="button" className="cab-btn" onClick={() => cab.setPendingDelete(null)}>Отмена</button>
        <button type="button" className="cab-btn cab-danger" onClick={() => { cab.setPendingDelete(null); void workspace.removeLiveSession(target.id); }} data-testid="confirm-delete">Удалить</button>
      </div>
    </CabDialog>
  );
}

export function ShiftsScreen({ workspace, cab, go }: Props) {
  const w = workspace;
  const sessions = w.monitorSessions;
  const zrd = w.monitorZrdMatches;
  const count = (status: string) => sessions.filter((item) => item.status === status).length;
  const filters = [
    ["all", `Все ${sessions.length + zrd.length}`],
    ["running", `Идут ${count("running")}`],
    ["waiting", `Ждут входа ${count("waiting")}`],
    ["zrd", `Матчи ЗРД ${zrd.length}`],
    ["completed", `Завершены ${count("completed")}`],
  ] as const;
  const rows = cab.filter === "zrd" ? [] : sessions.filter((item) => (cab.filter === "all" || item.status === cab.filter) && matches(item.participantName, cab.search));
  const zrdRows = zrd.filter((item) => (cab.filter === "all" || cab.filter === "zrd" || (cab.filter === "completed" && item.status === "completed") || (cab.filter === "running" && item.status === "in_progress")) && matches(matchName(item), cab.search));
  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>Смены</h1><small>Список обновляется сам</small></div>
        <input className="cab-field cab-search" value={cab.search} onChange={(event) => cab.setSearch(event.target.value)} placeholder="Найти участника" aria-label="Найти участника" />
        <button type="button" className="cab-btn" onClick={() => nextCopy(w, go)}><ClipboardCheck />Следующий с копией</button>
        <button type="button" className="cab-btn cab-primary" onClick={() => { w.addParticipantSetup("blank"); go("new"); }}><Plus />Новая смена</button>
      </header>
      <Segmented label="Фильтр смен" value={cab.filter} options={filters} onChange={cab.setFilter} />
      {w.startError && <div className="cab-note cab-note-bad" role="alert">{w.startError}</div>}
      {w.launchResults.length > 0 && (
        <section className="cab-pn" data-testid="last-launch">
          <h2>Последний запуск</h2>
          <div className="cab-equal cab-col4">
            {w.launchResults.map((item) => (
              <div key={item.liveSessionId} className="cab-tile">
                <b>{item.participantName}</b>
                <CodeButton code={item.accessCode} copied={w.copiedAccessCode === item.accessCode} onCopy={() => w.copyAccessCode(item.accessCode)} />
              </div>
            ))}
          </div>
        </section>
      )}
      {cab.filter !== "zrd" && (
        <section className="cab-pn">
          {rows.length === 0 ? <p className="cab-mute">{sessions.length === 0 ? "Смен пока нет. После запуска участники появятся здесь." : "Под фильтр ничего не попало."}</p> : (
            <div className="cab-tbl-wrap">
              <table data-testid="shifts-table">
                <thead><tr><th>Участник</th><th>Состояние</th><th>Код</th><th>Ход</th><th>Осталось</th><th>Средний балл</th><th aria-label="Действия" /></tr></thead>
                <tbody>
                  {rows.map((session) => (
                    <tr key={session.liveSessionId}>
                      <td><span className="cab-pair"><b>{session.participantName}</b><small>Оценщик: {session.assessorName || "—"}</small></span></td>
                      <td><span className="cab-pair"><span>{session.isPaused && session.status !== "completed" ? "Пауза" : w.getStatusLabel(session.status).label}</span>{session.status !== "completed" && <small>{session.presence.studentConnected ? "участник на связи" : "участника нет"}</small>}</span></td>
                      <td><CodeButton code={session.accessCode} copied={w.copiedAccessCode === session.accessCode} onCopy={() => w.copyAccessCode(session.accessCode)} /></td>
                      <td className="cab-n"><span className="cab-pair"><span>{Math.round(session.progressPercent)}%</span><small>{session.decisionsCount} решений</small></span></td>
                      <td className="cab-n">{session.status === "running" ? clock(Math.max(0, session.timeLimitMinutes * 60 - session.elapsedSeconds)) : "—"}</td>
                      <td className="cab-n"><b>{session.decisionsCount > 0 ? session.currentAverageScore.toFixed(1) : "—"}</b></td>
                      <td><div className="cab-row cab-end">
                        {session.status === "completed" && session.runtimeSessionId ? (
                          <button type="button" className="cab-btn" onClick={() => w.navigate(`/results/${session.runtimeSessionId}`)}><FileText />Отчёт</button>
                        ) : (
                          <button type="button" className="cab-btn" onClick={() => w.observeLiveSession(session.liveSessionId)} disabled={w.observeLoadingId === session.liveSessionId}>
                            <Eye />{w.observeLoadingId === session.liveSessionId ? "Открытие..." : "Наблюдать"}
                          </button>
                        )}
                        <DeleteButton session={session} cab={cab} workspace={w} />
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <MatchTable rows={zrdRows} workspace={w} cab={cab} />
      {cab.filter === "zrd" && zrdRows.length === 0 && <p className="cab-mute">Матчей ЗРД нет.</p>}
    </>
  );
}

/** Сохранённый балл правила 2, в том числе нулевой; иначе null — действует прежний показ. */
const storedScore = (item: StaffResultRow | undefined) =>
  (item?.scoringRule === SCORING_RULE && hasResultScore(item) ? item.averageScore.toFixed(1) : null);

export function ResultsScreen({ workspace, cab, go }: Props) {
  const w = workspace;
  // Завершённые смены из памяти сервера и сохранённые отчёты из базы; одна смена — одна строка.
  const stored = cab.staffResults.data ?? [];
  const completed = completedSolo(w.monitorSessions, stored);
  const storedById = new Map(stored.map((item) => [item.id, item]));
  const rows = [
    // У завершённой смены верен сохранённый итог: монитор не знает о пропусках.
    ...completed.live.map((item) => ({
      rule: storedById.get(item.runtimeSessionId ?? -1)?.scoringRule,
      key: item.liveSessionId, name: item.participantName, date: storedById.get(item.runtimeSessionId ?? -1)?.completedAt ?? item.endedAt,
      mode: difficultyLabel(item.difficulty), decisions: String(item.decisionsCount),
      score: storedScore(storedById.get(item.runtimeSessionId ?? -1))
        ?? (item.decisionsCount > 0 ? item.currentAverageScore.toFixed(1) : "—"),
      assessor: item.assessorName, reportId: item.runtimeSessionId, session: item as LiveSimulationMonitorSummary | null,
    })),
    ...completed.stored.map((item) => ({
      key: `saved-${item.id}`, name: item.participantName, date: item.completedAt ?? item.startedAt,
      mode: difficultyLabel(item.difficulty), decisions: "нет данных",
      score: storedScore(item) ?? (item.averageScore ? item.averageScore.toFixed(1) : "—"),
      rule: item.scoringRule,
      assessor: item.evaluatorName ?? "", reportId: item.id as number | null, session: null as LiveSimulationMonitorSummary | null,
    })),
  ].filter((row) => matches(row.name, cab.search));
  const zrdRows = w.monitorZrdMatches.filter((item) => item.status === "completed" && matches(matchName(item), cab.search));
  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>Результаты</h1><small>Отчёты по завершённым сменам; PDF и Excel — внутри отчёта</small></div>
        <input className="cab-field cab-search" value={cab.search} onChange={(event) => cab.setSearch(event.target.value)} placeholder="Найти участника" aria-label="Найти участника" />
        <button type="button" className="cab-btn" onClick={() => go("shifts")}><Eye />Идущие смены</button>
        <button type="button" className="cab-btn" onClick={() => nextCopy(w, go)}><ClipboardCheck />Следующий с копией</button>
      </header>
      <Segmented label="Вид результатов" value={cab.resultsKind} options={[["solo", "Космонавт"], ["zrd", "Матчи ЗРД"]] as const} onChange={cab.setResultsKind} />
      {cab.staffResults.isError && (
        <div className="cab-note cab-note-bad" role="alert">
          <span className="cab-sp">Не удалось загрузить сохранённые отчёты.</span>
          <button type="button" className="cab-btn" onClick={() => cab.staffResults.refetch()}>Повторить</button>
        </div>
      )}
      {cab.resultsKind === "zrd" ? (
        zrdRows.length === 0 ? <p className="cab-mute">Завершённых матчей ЗРД пока нет.</p> : <MatchTable rows={zrdRows} workspace={w} cab={cab} />
      ) : (
        <section className="cab-pn">
          {rows.length === 0 ? <p className="cab-mute">{cab.search ? "Никого не нашли." : "Завершённых прохождений пока нет."}</p> : (
            <div className="cab-tbl-wrap">
              <table data-testid="staff-results-table">
                <thead><tr><th>Участник</th><th>Дата</th><th>Режим</th><th>Решений</th><th>Средний балл</th><th>Правило</th><th>Оценщик</th><th aria-label="Действия" /></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td><b>{row.name}</b></td>
                      <td className="cab-n">{day(row.date)}</td>
                      <td>{row.mode}</td>
                      <td className="cab-n">{row.decisions}</td>
                      <td className="cab-n"><b>{row.score}</b></td>
                      <td>{row.rule ? ruleLabel(row.rule) : "—"}</td>
                      <td>{row.assessor || "—"}</td>
                      <td><div className="cab-row cab-end">
                        {row.reportId != null && <button type="button" className="cab-btn" onClick={() => w.navigate(`/results/${row.reportId}`)}><FileText />Открыть отчёт</button>}
                        {row.session && <DeleteButton session={row.session} cab={cab} workspace={w} />}
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
