/** Главная: что проверить до запуска и профиль компетенций «надо и факт». */
import { factOf as savedFact, stagesText } from "./words";
import { useState } from "react";
import { Check, ChevronRight, Plus, TriangleAlert, XCircle } from "lucide-react";
import type { AdminWorkspaceApi } from "../hooks/useAdminWorkspace";
import type { AdminTabKey } from "../admin-types";

const TONE = { ok: <Check />, warn: <TriangleAlert />, err: <XCircle /> };
const TONE_CLASS = { ok: "cab-ok", warn: "cab-warn", err: "cab-bad" };
const SHORT = 12;
const score = (value: number) => value.toFixed(1).replace(".", ",");

export default function AdminHome({ admin, onOpen }: { admin: AdminWorkspaceApi; onOpen: (tab: AdminTabKey) => void }) {
  const { overviewMetrics: m, overviewReadinessItems, radarChartData, resultDetailQuery } = admin;
  const [all, setAll] = useState(false);
  // Настоящий ноль различается по записи в итогах, а не по «больше нуля».
  const saved = resultDetailQuery.data?.result?.competencyAverages;
  const answers = resultDetailQuery.data?.answers?.length || 0;
  const profile = radarChartData.map((row, index) => ({
    ...row,
    fact: row.fact > 0 ? row.fact : savedFact(saved, (admin.competencies as Array<{ id: string }>)[index]?.id, answers),
  }));
  const factOf: string | null = resultDetailQuery.data?.session?.participantName ?? null;
  const rows = all ? profile : profile.slice(0, SHORT);
  const numbers = [
    [String(m.total), m.noCycles > 0 ? `кейсов, без этапов: ${m.noCycles}` : "кейсов, все с этапами"],
    [String(m.channelSignals), "событий в каналах"],
    [String(m.completed), "завершённых прохождений"],
    [m.avgCount > 0 && (m.avgRule === 2 || m.avg > 0) ? score(m.avg) : "—", `средний балл: правило ${m.avgRule}, прохождений ${m.avgCount}`],
    [`${m.readiness}%`, "готовность кейсов"],
  ];

  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>Кабинет</h1><small>Здравствуйте, {admin.staffQuery.data?.displayName || "Администратор"}</small></div>
        <button type="button" className="cab-btn" onClick={admin.startCaseCreation} data-testid="adm-new-case"><Plus />Создать кейс</button>
        <button type="button" className="cab-btn cab-primary" onClick={() => onOpen("cases")} data-testid="adm-to-cases">Перейти к кейсам</button>
      </header>
      <div className="cab-nums" data-testid="adm-numbers">
        {numbers.map(([value, label]) => <span key={label} className="cab-row"><b className="cab-n">{value}</b><span className="cab-mute">{label}</span></span>)}
      </div>
      <div className="cab-split">
        <section className="cab-pn">
          <h2>Проверить до запуска</h2>
          {overviewReadinessItems.map((item) => {
            const content = (
              <>
                <span className={TONE_CLASS[item.tone]}>{TONE[item.tone]}</span>
                <span className="cab-pair cab-sp"><b>{stagesText(item.title)}</b><small>{stagesText(item.note)}</small></span>
                {item.tab && <ChevronRight />}
              </>
            );
            return item.tab
              ? <button key={item.title} type="button" className="cab-row cab-line cab-full" onClick={() => onOpen(item.tab!)}>{content}</button>
              : <div key={item.title} className="cab-row cab-line">{content}</div>;
          })}
        </section>
        <section className="cab-pn" data-testid="adm-profile">
          <div className="cab-row"><h2 className="cab-sp">Профиль: ожидание и результат</h2><small>черта: ожидание</small></div>
          <small>
            «Ожидание» — средний ожидаемый уровень по активным кейсам.{" "}
            {factOf
              ? `«Результат» — итог одного прохождения: ${factOf} (выбран в «Результатах»).`
              : "«Результат» появится, когда будет выбрано прохождение в «Результатах»."}
          </small>
          {radarChartData.length === 0 && <p className="cab-mute">Нет данных о компетенциях.</p>}
          {rows.map((row) => (
            <div key={row.competency} className="adm-comp">
              <span>{row.competency}</span>
              <span className="cab-ln">
                {factOf && row.fact !== null && <i style={{ width: `${Math.min(100, row.fact * 20)}%` }} />}
                {row.target > 0 && <u style={{ left: `${Math.min(99, row.target * 20)}%` }} />}
              </span>
              {factOf && row.fact !== null ? <b className="cab-n">{score(row.fact)}</b> : <small className="adm-none">{factOf ? "не измерялось" : "—"}</small>}
            </div>
          ))}
          {radarChartData.length > SHORT && (
            <button type="button" className="cab-btn cab-text" onClick={() => setAll(!all)} data-testid="adm-profile-all">
              {all ? "Свернуть" : `Показать все ${radarChartData.length}`}
            </button>
          )}
        </section>
      </div>
    </>
  );
}
