/** Новая смена: очередь участников, режим, проверка перед запуском. Всё из состояния кабинета. */
import { AlertTriangle, Check, ClipboardCheck, Loader2, Play, Save, Trash2, Users } from "lucide-react";
import { DIFFICULTY_INFO, SIMULATION_ROLE_CARDS } from "@/features/assessor/assessor-constants";
import type { AssessorWorkspaceState } from "@/features/assessor/hooks/useAssessorWorkspace";
import type { AssessorDifficulty } from "@/features/assessor/assessor-types";
import { Segmented } from "./CabDialog";
import { TipButton } from "./CabShell";
import { Switch } from "./controls";
import type { CabScreen } from "./staff-menu";

const MODES: Array<{ id: AssessorDifficulty; title: string; time: string; who: string; check: string }> = [
  { id: "easy", title: "Лёгкий", time: "около 20 минут", who: "Первый проход и знакомство с форматом.", check: "Понимание магазина и базовую реакцию." },
  { id: "medium", title: "Стандартный", time: "около 40 минут", who: "Основная оценка кандидата.", check: "Приоритеты, ответственность, коммуникацию и решения." },
  { id: "hard", title: "Сложный", time: "около 60 минут", who: "Кандидат с хорошей базой.", check: "Многозадачность, устойчивость и работу под давлением." },
];
const LOAD = [["easy", "Снизить"], ["medium", "Сбалансировать"], ["hard", "Усилить"]] as const;

export default function NewShift({ workspace, go }: { workspace: AssessorWorkspaceState; go: (screen: CabScreen) => void }) {
  const w = workspace;
  const ready = w.readyParticipantSetups.length;
  const zrd = w.simulationRole === "regional-deputy";
  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>Новая смена</h1><small>Участники, режим и запуск</small></div>
        <label className="cab-label cab-inline">
          <span>ФИО оценщика</span>
          <input className="cab-field" value={w.assessorName} onChange={(event) => w.setAssessorName(event.target.value)} placeholder="Иванов И.И." data-testid="input-assessor-name" />
        </label>
      </header>
      <div className="cab-three cab-new">
        <section className="cab-pn">
          <h2>Участники</h2>
          <small>{ready} из {w.visibleParticipantSetups.length} готовы. Настройки у каждого свои.</small>
          {w.visibleParticipantSetups.map((item, index) => {
            const active = item.id === w.activeParticipantId;
            const done = w.isSetupReadyToLaunch(item);
            return (
              <div key={item.id} className="cab-row">
                <button type="button" className={`cab-tile cab-sp${active ? " cab-on" : ""}`} aria-pressed={active} onClick={() => w.switchParticipantSetup(item.id)} data-testid="queue-participant">
                  <b>{index + 1}. {item.name.trim() || `Участник ${index + 1}`}</b>
                  <small className={done ? "cab-ok" : "cab-warn"}>{done ? "готов к запуску" : item.name.trim() ? "нужно завершить настройку" : "укажите ФИО"}</small>
                  <small>{w.getCasesForSetup(item).length} кейсов · {DIFFICULTY_INFO[item.difficulty].label}</small>
                </button>
                {w.visibleParticipantSetups.length > 1 && (
                  <TipButton tip="Убрать из очереди" className="cab-btn cab-square" aria-label="Удалить участника" disabled={w.isStarting} onClick={() => w.removeParticipantSetup(item.id)}><Trash2 /></TipButton>
                )}
              </div>
            );
          })}
          <div className="cab-row cab-wrap">
            <button type="button" className="cab-btn" onClick={() => w.addParticipantSetup("copy")}><ClipboardCheck />Скопировать</button>
            <button type="button" className="cab-btn" onClick={() => w.addParticipantSetup("blank")}><Users />Пустой</button>
          </div>
        </section>

        <section className="cab-pn">
          <label className="cab-label">
            <span>ФИО участника</span>
            <input className="cab-field" value={w.participantName} onChange={(event) => w.setParticipantName(event.target.value)} placeholder="Петров П.П." data-testid="input-participant-name" />
          </label>
          <h3>Тип симуляции</h3>
          <div className="cab-equal cab-col2">
            {SIMULATION_ROLE_CARDS.map((item) => (
              <button key={item.id} type="button" className={`cab-tile${w.simulationRole === item.id ? " cab-on" : ""}`} aria-pressed={w.simulationRole === item.id} disabled={!item.available}
                onClick={() => { w.setSimulationRole(item.id); if (item.id === "regional-deputy") go("zrd"); }}>
                <b>{item.title}</b>
                <small>{item.available ? item.description : "В разработке"}</small>
              </button>
            ))}
          </div>
          <h3>Режим</h3>
          <div className="cab-equal cab-col2">
            {MODES.map((mode) => {
              const active = w.difficulty === mode.id && !w.manualSelection;
              return (
                <button key={mode.id} type="button" className={`cab-tile${active ? " cab-on" : ""}`} aria-pressed={active} onClick={() => w.applyScenario(mode.id)} data-testid={`mode-${mode.id}`}>
                  <b>{mode.title}</b>
                  <span>{mode.who}</span>
                  <small>{mode.check}</small>
                  <small>{mode.time}</small>
                </button>
              );
            })}
            <button type="button" className={`cab-tile${w.manualSelection ? " cab-on" : ""}`} aria-pressed={w.manualSelection} onClick={() => { w.applyScenario("medium", true); go("manual"); }} data-testid="mode-expert">
              <b>Экспертный</b>
              <span>Методист или опытный оценщик.</span>
              <small>Кейсы, каналы и параметры выбираются вручную.</small>
              <small>свой состав</small>
            </button>
          </div>
          <div className="cab-row cab-wrap">
            <h3>Нагрузка</h3>
            <Segmented label="Нагрузка" value={w.difficulty} options={LOAD} onChange={(value) => w.applyScenario(value, w.manualSelection)} />
            <small>меняет число кейсов и каналов внутри режима</small>
          </div>
          <div className="cab-row">
            <span className="cab-pair cab-sp">
              <b>Разбор вместе с оценщиком</b>
              <small>{w.debriefJoint ? "После смены участник объясняет решения, вы задаёте вопросы. Нужны обе стороны на связи." : "Участник разберёт решения сам. Ответы и план действий — в результатах."}</small>
            </span>
            <Switch label="Разбор вместе с оценщиком" checked={w.debriefJoint} onChange={w.setDebriefJoint} />
          </div>
          <div className="cab-row">
            <span className="cab-pair cab-sp"><b>Настроить состав вручную</b><small>Кейсы, события каналов, стартовые показатели, скорость для теста</small></span>
            <button type="button" className="cab-btn" onClick={() => go("manual")}>Открыть</button>
          </div>
        </section>

        <section className="cab-pn" data-testid="launch-check">
          <div className="cab-check-body">
            <h2>Проверка перед запуском</h2>
            {w.activeSetupValidation.issues.length > 0 && (
              <div className="cab-note cab-stack">
                <b>Нужно исправить</b>
                {w.activeSetupValidation.issues.map((issue) => <span key={issue} className="cab-row"><AlertTriangle className="cab-warn" />{issue}</span>)}
              </div>
            )}
            {w.reviewItems.filter((item) => item.done).map((item) => (
              <div key={item.title} className="cab-row" style={{ alignItems: "flex-start" }}>
                <Check className="cab-ok" />
                <span className="cab-pair"><b>{item.title}</b><small className="cab-extra">{item.detail}</small></span>
              </div>
            ))}
            <div className="cab-nums">
              <span className="cab-pair"><b className="cab-n">{w.estimatedTimeLimit}</b><small>минут</small></span>
              <span className="cab-pair"><b className="cab-n">{w.activeCaseCount}</b><small>кейсов</small></span>
              <span className="cab-pair"><b className="cab-n">{w.enabledChannelLabels.length}</b><small>каналов</small></span>
              <span className="cab-pair"><b className="cab-n">{w.selectedChannelSignalCount}</b><small>событий</small></span>
            </div>
            <small className="cab-extra">{w.enabledChannelLabels.join(", ") || "Каналы выключены"}</small>
          </div>
          <div className="cab-check-actions">
            {w.startError && <p className="cab-bad" role="alert"><b>{w.startError}</b></p>}
            <button type="button" className="cab-btn" onClick={() => { w.saveActiveParticipantSetup(); }}><Save />Сохранить настройку</button>
            {zrd ? (
              <button type="button" className="cab-btn cab-primary" onClick={() => go("zrd")} data-testid="button-start"><Play />Настроить матч ЗРД</button>
            ) : (
              <button type="button" className="cab-btn cab-primary" onClick={w.handleStart} disabled={ready === 0 || w.isStarting} data-testid="button-start">
                {w.isStarting ? <><Loader2 className="cab-spin" />Запускаем...</> : <><Play />{ready > 1 ? `Запустить готовых: ${ready}` : "Запустить симуляцию"}</>}
              </button>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
