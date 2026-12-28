/** Ручной состав выбранного участника: кейсы, каналы и события, магазин на старте. */
import { ArrowLeft } from "lucide-react";
import { CASES_DATA } from "@/data/cases";
import type { RealisticMetrics } from "@/context/SimulationContext";
import type { AssessorWorkspaceState } from "@/features/assessor/hooks/useAssessorWorkspace";
import { STORE_METRIC_LABELS, STORE_STATE_PRESETS } from "@/lib/store-metrics";
import { TipButton } from "./CabShell";
import { Switch } from "./controls";
import type { CabScreen } from "./staff-menu";

export default function ManualSetup({ workspace, go }: { workspace: AssessorWorkspaceState; go: (screen: CabScreen) => void }) {
  const w = workspace;
  const auto = w.getAutoCases(w.difficulty);
  const preset = STORE_STATE_PRESETS.find((item) => Object.entries(item.metrics).every(([key, value]) => w.initialMetrics[key as keyof RealisticMetrics] === value));
  return (
    <>
      <header className="cab-hd">
        <TipButton tip="Назад к новой смене" className="cab-btn cab-square" onClick={() => go("new")} aria-label="Назад"><ArrowLeft /></TipButton>
        <div className="cab-hd-title"><h1>Состав: {w.activeParticipantLabel}</h1><small>Сохраняется только для этого участника</small></div>
        <button type="button" className="cab-btn" onClick={() => w.chooseSetupMode("recommended")}>Вернуть автоподбор</button>
        <button type="button" className="cab-btn cab-primary" onClick={() => go("new")}>Готово</button>
      </header>
      <div className="cab-three cab-manual">
        <section className="cab-pn">
          <div className="cab-row">
            <h2 className="cab-sp">Кейсы, {w.activeCaseCount} из {CASES_DATA.length}</h2>
          </div>
          <div className="cab-row">
            <span className="cab-sp">Выбирать кейсы вручную</span>
            <Switch label="Выбирать кейсы вручную" checked={w.manualSelection} onChange={w.toggleManualCases} testId="toggle-manual" />
          </div>
          {w.manualSelection ? (
            <div className="cab-row">
              <button type="button" className="cab-btn cab-text" onClick={() => { w.markCompositionDirty(); w.setSelectedCases(CASES_DATA.map((item) => item.id)); }}>Выбрать все</button>
              <button type="button" className="cab-btn cab-text" onClick={() => { w.markCompositionDirty(); w.setSelectedCases([]); }}>Снять</button>
            </div>
          ) : <small>Кейсы подбираются по сложности.</small>}
          <div>
            {CASES_DATA.map((item) => (
              <label key={item.id} className="cab-line cab-row cab-check">
                <input type="checkbox" checked={w.manualSelection ? w.selectedCases.includes(item.id) : auto.includes(item.id)} disabled={!w.manualSelection} onChange={() => w.toggleCase(item.id)} />
                <span className="cab-sp">{item.title || item.id}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="cab-pn">
          <h2>Каналы и события</h2>
          {w.channelInfo.map(({ key, label }) => {
            const group = w.channelSignalGroups.find((item) => item.key === key);
            return (
              <div key={key} className="cab-stack cab-line" data-testid={`channel-${key}`}>
                <div className="cab-row">
                  <b className="cab-sp">{label}</b>
                  {group && <small className="cab-n">{w.selectedChannelItemIds[group.key].length} из {group.items.length}</small>}
                  <Switch label={label} checked={w.channels[key]} onChange={() => w.toggleChannel(key)} />
                </div>
                {group && w.channels[key] && (
                  <details className="cab-fold">
                    <summary>События</summary>
                    <div className="cab-row">
                      <button type="button" className="cab-btn cab-text" onClick={() => w.setAllChannelItems(group.key, group.items.map((item) => item.id))}>Все</button>
                      <button type="button" className="cab-btn cab-text" onClick={() => w.setAllChannelItems(group.key, [])}>Нет</button>
                    </div>
                    {group.items.map((item) => (
                      <label key={item.id} className="cab-line cab-row cab-check">
                        <input type="checkbox" checked={w.selectedChannelItemIds[group.key].includes(item.id)} onChange={() => w.toggleChannelItem(group.key, item.id)} />
                        <span className="cab-pair cab-sp"><span>{item.title}</span><small>{item.subtitle}</small></span>
                      </label>
                    ))}
                  </details>
                )}
              </div>
            );
          })}
        </section>

        <section className="cab-pn">
          <h2>Магазин на старте</h2>
          <label className="cab-label">
            <span>Готовое состояние</span>
            <select className="cab-field" value={preset?.id ?? ""} onChange={(event) => w.applyMetricPreset(event.target.value)} data-testid="metric-preset">
              <option value="" disabled>свои значения</option>
              {STORE_STATE_PRESETS.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          {preset && <small>{preset.summary}</small>}
          <div className="cab-metrics">
            {(Object.keys(STORE_METRIC_LABELS) as Array<keyof RealisticMetrics>).map((key) => (
              <label key={key} className="cab-label">
                <small>{STORE_METRIC_LABELS[key]}</small>
                <input type="number" className="cab-field" min={key === "nps" ? 1 : 0} max={key === "nps" ? 5 : undefined} step={key === "nps" ? 0.01 : 1}
                  value={w.initialMetrics[key]} onChange={(event) => w.updateMetric(key, Number(event.target.value))} data-testid={`metric-${key}`} />
              </label>
            ))}
          </div>
          <div className="cab-row">
            <span className="cab-pair cab-sp"><b>Тренировочный режим</b><small>Для тестового прохождения можно ускорить время.</small></span>
            <Switch label="Тренировочный режим" checked={w.isTestMode} onChange={w.setIsTestMode} />
          </div>
          {w.isTestMode && (
            <label className="cab-row">
              <span>Скорость: x{w.speedMultiplier}</span>
              <input type="range" className="cab-range" min={0.5} max={3} step={0.5} value={w.speedMultiplier} onChange={(event) => w.setSpeedMultiplier(Number(event.target.value))} aria-label="Скорость" />
            </label>
          )}
          {w.activeSetupValidation.issues.filter((issue) => !issue.startsWith("заполните")).map((issue) => <p key={issue} className="cab-warn">{issue}</p>)}
        </section>
      </div>
    </>
  );
}
