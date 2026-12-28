/** Журнал действий: фильтры, страницы и подробности события. */
import { RefreshCw } from "lucide-react";
import { CabDialog } from "../../cabinet/CabDialog";
import { CabTheme, TipButton } from "../../cabinet/CabShell";
import {
  ACTION_LABELS, AREA_LABELS, compactValue, formatDateTime, formatJson, getRoleLabel,
  type AuditLog, type AuditLogItem,
} from "../hooks/useAuditLog";

export default function AdminJournal({ log }: { log: AuditLog }) {
  const { data, auditQuery, page, totalPages, resetPage, selected } = log;
  const select = (label: string, value: string, set: (value: string) => void, all: string, options: Array<readonly [string, string]>) => (
    <select className="cab-field adm-filter" aria-label={label} value={value} onChange={(event) => resetPage(() => set(event.target.value))} data-testid={`adm-log-${label}`}>
      <option value="all">{all}</option>
      {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
    </select>
  );
  const items = data?.items || [];

  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>Журнал действий</h1><small>Кто и когда что менял</small></div>
        <input className="cab-field cab-search" value={log.search} onChange={(event) => resetPage(() => log.setSearch(event.target.value))} placeholder="Поиск по событию, IP или объекту" aria-label="Поиск по журналу" />
        <TipButton tip="Обновить журнал" className="cab-btn cab-square" onClick={() => auditQuery.refetch()}>
          <RefreshCw className={auditQuery.isFetching ? "cab-spin" : ""} />
        </TipButton>
      </header>
      <div className="cab-row cab-wrap">
        {select("area", log.area, log.setArea, "Все разделы", (data?.facets.areas || Object.keys(AREA_LABELS)).map((v) => [v, AREA_LABELS[v] || v] as const))}
        {select("actor", log.actor, log.setActor, "Все пользователи", (data?.facets.actors || []).map((v) => [v.username, v.displayName || v.username] as const))}
        {select("action", log.action, log.setAction, "Все типы", (data?.facets.actions || []).map((v) => [v, ACTION_LABELS[v] || v] as const))}
        {select("outcome", log.outcome, log.setOutcome, "Любой результат", [["success", "Успешно"], ["failure", "Ошибка"]])}
      </div>
      <section className="cab-pn">
        {auditQuery.isLoading ? <p className="cab-mute">Загрузка журнала...</p>
          : auditQuery.isError ? <p className="cab-bad" role="alert">Не удалось загрузить журнал изменений.</p>
            : items.length === 0 ? <p className="cab-mute">По выбранным фильтрам событий нет.</p>
              : (
                <div className="cab-tbl-wrap">
                  <table data-testid="adm-log-table">
                    <thead><tr><th>Когда</th><th>Кто</th><th>Действие</th><th>Что изменено</th><th>Было → стало</th><th /></tr></thead>
                    <tbody>
                      {items.map((entry) => (
                        <tr key={entry.id}>
                          <td className="cab-n">{formatDateTime(entry.createdAt)}<br /><small>{entry.ipAddress}</small></td>
                          <td>{entry.actorDisplayName || entry.actorUsername || "Система"}<br /><small>{getRoleLabel(entry.actorRole)} · {AREA_LABELS[entry.area] || entry.area}</small></td>
                          <td><b className={entry.outcome === "failure" ? "cab-bad" : ""}>{ACTION_LABELS[entry.action] || entry.action}</b><br /><small>{entry.entityType || "событие"}{entry.entityId ? ` · ${entry.entityId}` : ""}</small></td>
                          <td className="adm-wrap">{entry.summary}
                            {entry.changedFields.length > 0 && <><br /><small>{entry.changedFields.slice(0, 4).join(", ")}{entry.changedFields.length > 4 ? ` и ещё ${entry.changedFields.length - 4}` : ""}</small></>}
                          </td>
                          <td className="adm-wrap"><small>{compactValue(entry.before)} → {compactValue(entry.after)}</small></td>
                          <td><button type="button" className="cab-btn" onClick={() => log.setSelected(entry)} aria-label={`Открыть подробности события ${entry.id}`}>Подробнее</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
        <div className="cab-row">
          <small className="cab-sp">Записей: {data?.total || 0}</small>
          <button type="button" className="cab-btn" onClick={() => log.setPage((value) => Math.max(0, value - 1))} disabled={page === 0}>Назад</button>
          <span className="cab-n">{page + 1} / {totalPages}</span>
          <button type="button" className="cab-btn" onClick={() => log.setPage((value) => Math.min(totalPages - 1, value + 1))} disabled={page + 1 >= totalPages}>Далее</button>
        </div>
      </section>
      {selected && <CabTheme><Details entry={selected} onClose={() => log.setSelected(null)} /></CabTheme>}
    </>
  );
}

function Details({ entry, onClose }: { entry: AuditLogItem; onClose: () => void }) {
  return (
    <CabDialog
      title={ACTION_LABELS[entry.action] || entry.action}
      description={`${formatDateTime(entry.createdAt)} · ${entry.ipAddress} · ${entry.actorDisplayName || entry.actorUsername || "Система"}`}
      onClose={onClose}
      wide
      testId="adm-log-details"
    >
      <div className="cab-equal cab-col3">
        <div className="cab-tile"><small>Раздел</small><b>{AREA_LABELS[entry.area] || entry.area}</b></div>
        <div className="cab-tile"><small>Объект</small><b>{entry.entityType || "событие"} {entry.entityId ? `#${entry.entityId}` : ""}</b></div>
        <div className="cab-tile"><small>Результат</small><b className={entry.outcome === "failure" ? "cab-bad" : "cab-ok"}>{entry.outcome === "failure" ? "Ошибка" : "Успешно"}</b></div>
      </div>
      <b>Измененные поля</b>
      <div className="cab-row cab-wrap">
        {entry.changedFields.length > 0 ? entry.changedFields.map((field) => <span key={field} className="cab-chip">{field}</span>) : <span className="cab-mute">Событие не изменяло поля данных.</span>}
      </div>
      <div className="cab-pair2">
        <div><b>Было</b><pre className="adm-pre">{formatJson(entry.before)}</pre></div>
        <div><b>Стало</b><pre className="adm-pre">{formatJson(entry.after)}</pre></div>
      </div>
      <b>Технические сведения</b>
      <pre className="adm-pre">{formatJson({ metadata: entry.metadata, userAgent: entry.userAgent })}</pre>
    </CabDialog>
  );
}
