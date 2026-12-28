/** Кейсы: список с порядком и редактор — дерево, мастер, влияние и публикация. */
import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, GitBranch, ListTree, Plus, Trash2 } from "lucide-react";
import type { SimCase } from "@shared/simulation-content";
import { CabDialog, Segmented } from "@/features/cabinet/CabDialog";
import { CabTheme, TipButton, useCabTheme } from "@/features/cabinet/CabShell";
import { useDnsTheme } from "@/components/theme-toggle";
import { AdminWikiDialog } from "../components/AdminWikiDialog";
import { CaseFlowDiagram } from "../components/CaseFlowDiagram";
import { CaseCorrectionsDialog } from "../cases/CaseCorrectionsDialog";
import { CaseMaster } from "../cases/master/CaseMaster";
import { CaseRoadmap } from "../cases/master/CaseRoadmap";
import { CaseWords } from "../cases/words-context";
import { MASTER_STEP_TITLES } from "../cases/master/case-master-support";
import type { AdminWorkspaceApi } from "../hooks/useAdminWorkspace";
import ConfirmDialog from "./ConfirmDialog";
import { Legacy } from "./fields";
import { stagesText } from "./words";

type Guard = (action: () => void) => () => void;

export default function AdminCases({ admin, guard }: { admin: AdminWorkspaceApi; guard: Guard }) {
  return admin.caseEditorOpen && admin.caseDraft
    ? <Editor admin={admin} caseDraft={admin.caseDraft} />
    : <List admin={admin} guard={guard} />;
}

function List({ admin, guard }: { admin: AdminWorkspaceApi; guard: Guard }) {
  const { contentQuery, selectedCaseId, caseDraft, drafts } = admin;
  const { themeClass } = useDnsTheme();
  const cases = (contentQuery.data as any).cases as SimCase[];
  const index = cases.findIndex((item) => item.id === selectedCaseId);
  const corrected = cases.find((item) => item.id === admin.correctionsCaseId);
  const clear = () => { admin.setError(""); admin.setNotice(""); };
  const changed = drafts.case.dirty || admin.caseWeightDirty;
  const fresh = selectedCaseId === "" && caseDraft && drafts.case.dirty ? caseDraft : null;
  const select = (id: string) => () => { clear(); admin.setSelectedCaseId(id); };
  const open = (id: string) => () => {
    clear();
    admin.setSelectedCaseId(id);
    admin.setCaseEditorOpen(true);
  };

  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>Кейсы</h1><small>Всего: {cases.length}. {changed ? "Сначала сохраните изменения — тогда можно менять порядок." : "Порядок меняется у выбранного кейса."}</small></div>
        <TipButton tip="Поднять выбранный кейс выше" className="cab-btn cab-square" onClick={() => selectedCaseId && admin.reorderCase(selectedCaseId, -1)} disabled={changed || index <= 0} data-testid="adm-case-up"><ArrowUp /></TipButton>
        <TipButton tip="Опустить выбранный кейс ниже" className="cab-btn cab-square" onClick={() => selectedCaseId && admin.reorderCase(selectedCaseId, 1)} disabled={changed || index < 0 || index >= cases.length - 1} data-testid="adm-case-down"><ArrowDown /></TipButton>
        <button type="button" className="cab-btn cab-primary" onClick={guard(admin.startCaseCreation)} data-testid="adm-case-new"><Plus />Новый</button>
      </header>
      <div className="adm-cases">
        <div className="adm-case-grid" data-testid="adm-cases">
          {fresh && (
            <section className="cab-pn adm-case adm-selected" data-testid="adm-case-draft">
              <div className="adm-answer-head"><small className="cab-n">{fresh.id}</small><span className="cab-chip cab-warn">Новый, не сохранён</span></div>
              <b className="adm-case-title">{fresh.title || "Без названия"}</b>
              <button type="button" className="cab-btn adm-case-open" onClick={() => admin.setCaseEditorOpen(true)}>Открыть</button>
            </section>
          )}
          {cases.map((item, position) => {
            const unsaved = changed && caseDraft?.id === item.id;
            const title = (unsaved && caseDraft?.title.trim()) || item.title || item.id;
            const selected = selectedCaseId === item.id;
            return (
              <section key={item.id} className={`cab-pn adm-case${selected ? " adm-selected" : ""}`} data-case={item.id}>
                <div className="adm-answer-head">
                  <small className="cab-n">{position + 1} · {item.id}</small>
                  <span className={`cab-chip ${item.isActive ? "cab-ok" : ""}`}>{item.isActive ? "Опубликован" : "Черновик"}</span>
                </div>
                <button type="button" className="adm-case-title" aria-pressed={selected} onClick={() => (selected ? open(item.id)() : guard(select(item.id))())}>{title}</button>
                {unsaved && <span className="cab-chip cab-warn">не сохранено</span>}
                {item.correctionOfCaseId && (
                  <button type="button" className="cab-btn cab-text" onClick={() => admin.setCorrectionsCaseId(item.id)}>Что исправлено ({(item.corrections || []).length})</button>
                )}
                <button type="button" className="cab-btn adm-case-open" onClick={() => (selected ? open(item.id)() : guard(open(item.id))())} data-testid={`adm-case-open-${item.id}`}>Открыть</button>
              </section>
            );
          })}
        </div>
        <section className="cab-pn">
          <h2>Методическое пояснение</h2>
          <p>Кейс в этой системе моделирует управленческую ситуацию в магазине: сигнал, контекст, этап развития проблемы, варианты реакции и последствия для показателей и компетенций.</p>
          <p>Администратор настраивает саму механику кейса: что происходит, через какой канал приходит сигнал, какие ответы доступны участнику и как каждый ответ влияет на магазин и итоговый профиль.</p>
          <p>Основные компетенции задают ожидаемую зону оценки, а варианты ответа формируют фактический вклад кейса в результат участника. Чем точнее настроены развилки, тем честнее будет итоговая оценка.</p>
        </section>
      </div>
      {corrected && (
        <CaseCorrectionsDialog open onOpenChange={(next) => { if (!next) admin.setCorrectionsCaseId(null); }} correctedCase={corrected}
          originalCase={cases.find((item) => item.id === corrected.correctionOfCaseId) || null} themeClass={themeClass} />
      )}
    </>
  );
}

function Editor({ admin, caseDraft }: { admin: AdminWorkspaceApi; caseDraft: SimCase }) {
  const { drafts, saving, uploading, masterView, selectedCaseId, flowPreviewOpen, setFlowPreviewOpen } = admin;
  const { themeClass } = useDnsTheme();
  const look = useCabTheme();
  // Вложенные окна мастера живут порталом: получают те же классы.
  const dialogClass = `${themeClass} ${look.scope} adm-legacy adm-legacy-dialog`;
  const [asking, setAsking] = useState(false);
  const [tree, setTree] = useState(false);
  const activeStepId = masterView.kind === "step" ? masterView.stepId : null;

  return (
    <>
      <header className="cab-hd">
        <button type="button" className="cab-btn" onClick={() => admin.setCaseEditorOpen(false)} data-testid="adm-case-back"><ArrowLeft />К списку</button>
        <div className="cab-hd-title">
          <h1>{caseDraft.title || caseDraft.id || "Новый кейс"}</h1>
          <small>{drafts.case.dirty || admin.caseWeightDirty ? "Есть несохранённые изменения" : `${caseDraft.id} · ${caseDraft.isActive ? "опубликован" : "черновик"}`}</small>
        </div>
        <button type="button" className="cab-btn cab-primary" onClick={admin.saveCurrent} disabled={saving || uploading} data-testid="adm-case-save">{saving ? "Сохраняем…" : "Сохранить"}</button>
        <button type="button" className="cab-btn" onClick={admin.publishCurrentCase} disabled={saving || admin.caseSetupIssues.length > 0} data-testid="adm-case-publish">Опубликовать</button>
      </header>
      <div className="cab-row cab-wrap">
        <button type="button" className="cab-btn adm-tree-button" onClick={() => setTree(true)} data-testid="adm-case-tree"><ListTree />Дерево кейса</button>
        <button type="button" className="cab-btn" onClick={() => setFlowPreviewOpen(true)} data-testid="adm-case-flow"><GitBranch />Схема путей</button>
        <button type="button" className="cab-btn" onClick={admin.focusCaseLogicPreview} data-testid="adm-case-check">Проверить логику</button>
        <button type="button" className="cab-btn" onClick={() => admin.setAdminWikiOpen(true)} data-testid="adm-case-wiki"><BookOpen />Wiki раздела</button>
        <span className="cab-sp" />
        <button type="button" className="cab-btn cab-danger" onClick={() => setAsking(true)} disabled={!selectedCaseId} data-testid="adm-case-delete"><Trash2 />Удалить</button>
      </div>
      <div className="adm-editor">
        <aside className="cab-pn cab-diagram adm-tree">
          <Legacy><CaseRoadmap caseInput={caseDraft} activeStepId={activeStepId} scale={1.2} /></Legacy>
        </aside>
        <section className="cab-pn adm-master" data-testid="adm-case-master">
          <Legacy>
            <CaseMaster
              entity={caseDraft}
              competencies={admin.competencies}
              assets={admin.assets}
              caseSourceOptions={admin.caseSourceOptions}
              isNew={!selectedCaseId}
              onUploadAsset={admin.handleUploadAsset}
              onTogglePreviewAudio={admin.togglePreviewAudio}
              activePreviewKey={admin.activePreviewKey}
              selectedCycleIndex={admin.selectedCaseCycleIndex}
              onSelectedCycleIndexChange={admin.setSelectedCaseCycleIndex}
              onChange={admin.setCaseDraft}
              view={masterView}
              onViewChange={admin.setMasterView}
              themeClass={dialogClass}
              shortTabs
            />
          </Legacy>
        </section>
        <Impact admin={admin} caseDraft={caseDraft} />
      </div>
      {tree && (
        <CabTheme>
          <CabDialog title="Дерево кейса" description="Весь кейс целиком; текущий этап мастера подсвечен" onClose={() => setTree(false)} testId="adm-tree-dialog">
            <div className="cab-diagram adm-tree-window"><Legacy><CaseRoadmap caseInput={caseDraft} activeStepId={activeStepId} scale={1.2} /></Legacy></div>
          </CabDialog>
        </CabTheme>
      )}
      {flowPreviewOpen && (
        <CabTheme>
          <CabDialog title="Схема путей" description="Что произойдёт при каждом выборе участника и куда ведёт переход по этапам" onClose={() => setFlowPreviewOpen(false)} wide testId="adm-flow-dialog">
            <Legacy><CaseFlowDiagram caseItem={caseDraft} /></Legacy>
          </CabDialog>
        </CabTheme>
      )}
      <CaseWords.Provider value={stagesText}>
        <AdminWikiDialog open={admin.adminWikiOpen} onOpenChange={admin.setAdminWikiOpen} tab="cases" className={`${look.scope} adm-legacy adm-legacy-dialog`} />
      </CaseWords.Provider>
      {asking && (
        <ConfirmDialog title="Удалить кейс?" text={`«${caseDraft.title || caseDraft.id}» будет удалён. Это действие нельзя отменить.`} testId="adm-case-confirm"
          onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); admin.setCaseEditorOpen(false); void admin.handleDeleteCurrent(); }} />
      )}
    </>
  );
}

const IMPACT_TABS = [["impact", "Влияние"], ["routes", "Переходы"], ["issues", "Заполнение"]] as const;

function Impact({ admin, caseDraft }: { admin: AdminWorkspaceApi; caseDraft: SimCase }) {
  const { caseImpactTab, caseRouteRows, caseSetupIssues, caseDraftWeight, caseCompletionPercent } = admin;
  const count = { impact: 0, routes: caseRouteRows.length, issues: caseSetupIssues.length };
  const rows = (admin.caseDraftBarData as any[]).filter((row) => row.aggregate > 0 || row.selected > 0);

  return (
    <aside className="cab-pn adm-impact" id="admin-case-logic-preview" data-testid="adm-case-impact">
      <Segmented label="Раздел разбора кейса" value={caseImpactTab} onChange={admin.setCaseImpactTab}
        options={IMPACT_TABS.map(([id, label]) => [id, count[id] ? `${label} ${count[id]}` : label] as const)} />
      {caseImpactTab === "impact" && (
        <>
          <label className="cab-label">
            <span>Вес кейса в симуляции: <b className="cab-n">{caseDraftWeight}%</b></span>
            <input type="range" className="adm-range" min={0} max={100} step={10} value={caseDraftWeight} onChange={(event) => admin.updateCaseWeight(caseDraft.id, Number(event.target.value))} data-testid="adm-case-weight" />
            <small>Чем выше вес, тем сильнее этот кейс влияет на итоговый портрет кандидата.</small>
          </label>
          {rows.length === 0 && <p className="cab-mute">В вариантах ответа компетенции не заполнены.</p>}
          {rows.map((row) => (
            <div key={row.competencyId ?? row.competency ?? row.name} className="adm-comp">
              <span>{row.competency ?? row.name}</span>
              <span className="cab-ln">
                <i style={{ width: `${Math.min(100, row.selected * 20)}%` }} />
                <u style={{ left: `${Math.min(99, row.aggregate * 20)}%` }} />
              </span>
              <b className="cab-n">{row.selected > 0 ? Number(row.selected).toFixed(1) : "—"}</b>
            </div>
          ))}
          {rows.length > 0 && <small>Черта — профиль кейса, полоса — вклад с учётом веса.</small>}
        </>
      )}
      {caseImpactTab === "routes" && (
        <>
          <small>Куда ведёт каждый ответ — без запуска смены.</small>
          {caseRouteRows.length === 0 && <p className="cab-mute">Добавьте активные варианты ответа, чтобы увидеть переходы.</p>}
          {caseRouteRows.map((row) => (
            <div key={row.id} className="cab-tile">
              <b>{stagesText(row.from)} → {stagesText(row.targetLabel)}</b>
              <small className="adm-clamp">{row.text}</small>
              {row.delay > 0 && <small>Задержка: {row.delay} сек.</small>}
            </div>
          ))}
        </>
      )}
      {caseImpactTab === "issues" && (
        caseSetupIssues.length === 0 ? <p className="cab-note cab-note-ok">Всё необходимое заполнено — кейс можно публиковать.</p> : (
          <>
            <small>Нажмите на строку — откроется этап, где это заполняется.</small>
            {caseSetupIssues.map((issue, position) => (
              <button key={`${issue.step}-${position}`} type="button" className="cab-tile adm-issue" onClick={() => admin.setMasterView({ kind: "step", stepId: issue.step })}>
                <small>{MASTER_STEP_TITLES[issue.step]}</small>
                <span>{stagesText(issue.text)}</span>
              </button>
            ))}
          </>
        )
      )}
      <div className="adm-status">
        <div className="adm-answer-head">
          <b>{caseDraft.isActive ? "Опубликован" : "Черновик"}</b>
          <b className="cab-n">{caseCompletionPercent}%</b>
        </div>
        <span className="cab-ln" aria-label={`Заполненность кейса ${caseCompletionPercent}%`}><i style={{ width: `${caseCompletionPercent}%` }} /></span>
        <small>этапов: {caseDraft.cycles?.length || 0} · переходов: {caseRouteRows.length} · не заполнено: {caseSetupIssues.length}</small>
      </div>
    </aside>
  );
}
