/** Окна сотрудника в новом виде: справка сбоку, обратная связь, пароль администратора. */
import { Loader2 } from "lucide-react";
import { RELEASE_HISTORY } from "@/data/release-history";
import { WIKI_THEORY } from "@/features/admin/wiki/wiki-theory";
import { WikiDiagram, type WikiDiagramId } from "@/features/admin/wiki/WikiDiagrams";
import { WIKI_PROCESS_STEPS } from "@/features/assessor/components/AssessorWiki";
import { FEEDBACK_CATEGORIES } from "@/hooks/useFeedbackForm";
import type { StaffService } from "@/hooks/useStaffService";
import type { StaffExit } from "@/hooks/useStaffExit";
import { CabDialog, Segmented } from "./CabDialog";
import { CabTheme } from "./CabShell";
import { HELP_BLOCKS, HELP_BY_SCREEN, ZRD_HELP } from "./help-content";
import type { CabScreen } from "./staff-menu";

const HELP_TABS = [["screen", "Этот экран"], ["all", "Вся справка"], ["news", "Что нового"]] as const;
const CHANGE = { added: "Появилось", changed: "Изменилось", fixed: "Исправлено" } as const;

interface Entry { key: string; title: string; text: string[]; node: JSX.Element }

function blockEntry(block: (typeof HELP_BLOCKS)[number]): Entry {
  return {
    key: block.id,
    title: block.title,
    text: [block.label, block.summary, ...block.controls, ...block.dynamics.map((item) => item.text)],
    node: (
      <>
        <small>{block.label}</small>
        <p>{block.summary}</p>
        <b>Как менять</b>
        <ul className="cab-list">{block.controls.map((item) => <li key={item}>{item}</li>)}</ul>
        <b>К чему это приводит</b>
        {block.dynamics.map((item) => <p key={item.text} className={`cab-note ${item.type === "up" ? "cab-note-ok" : item.type === "down" ? "" : "cab-note-plain"}`}>{item.text}</p>)}
      </>
    ),
  };
}

function helpEntries(tab: StaffService["helpTab"], screen: CabScreen | "report"): Entry[] {
  if (tab === "news") {
    return RELEASE_HISTORY.map((release) => ({
      key: release.version,
      title: `v${release.version} · ${release.title}`,
      text: [release.scope, ...release.changes.flatMap((item) => [item.area, item.what, item.before ?? ""]), ...release.problems.flatMap((item) => [item.title, item.detail])],
      node: (
        <>
          <small>{release.date} · {release.scope}</small>
          {release.changes.map((item, index) => (
            <div key={index} className="cab-line cab-pair">
              <b>{CHANGE[item.kind]} · {item.area}</b>
              <span>{item.what}</span>
              {item.before && <small>Раньше: {item.before}</small>}
            </div>
          ))}
          {release.problems.map((item) => (
            <div key={item.title} className="cab-line cab-pair">
              <b className={item.solved ? "cab-ok" : "cab-warn"}>{item.solved ? "Решено" : "Открыто"}: {item.title}</b>
              <span>{item.detail}</span>
            </div>
          ))}
        </>
      ),
    }));
  }
  const zrd: Entry = {
    key: "zrd", title: ZRD_HELP.title, text: [ZRD_HELP.summary, ...ZRD_HELP.controls],
    node: <><p>{ZRD_HELP.summary}</p><ul className="cab-list">{ZRD_HELP.controls.map((item) => <li key={item}>{item}</li>)}</ul></>,
  };
  if (tab === "screen") {
    return screen === "zrd" ? [zrd] : HELP_BLOCKS.filter((block) => HELP_BY_SCREEN[screen].includes(block.id)).map(blockEntry);
  }
  return [
    ...WIKI_THEORY.map((section) => ({
      key: `theory-${section.id}`,
      title: section.title,
      text: [section.lead, ...section.blocks.flatMap((block) => [block.heading, ...block.body, block.example ?? ""]), ...(section.sources ?? [])],
      node: (
        <>
          <small>{section.lead}</small>
          {section.blocks.map((block) => (
            <div key={block.heading} className="cab-stack">
              <b>{block.heading}</b>
              {block.diagram && <div className="cab-diagram"><WikiDiagram id={block.diagram as WikiDiagramId} /></div>}
              {block.body.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              {block.example && <p className="cab-note cab-note-ok">Пример: {block.example}</p>}
            </div>
          ))}
          {section.sources?.length ? <><b>Матчасть, на которой это построено</b><ul className="cab-list">{section.sources.map((item) => <li key={item}>{item}</li>)}</ul></> : null}
        </>
      ),
    })),
    ...HELP_BLOCKS.map(blockEntry),
    zrd,
    {
      key: "process", title: "Процесс целиком", text: WIKI_PROCESS_STEPS.flatMap((step) => [step.lane, step.title, step.note]),
      node: <ol className="cab-list">{WIKI_PROCESS_STEPS.map((step) => <li key={step.title}><b>{step.lane}: {step.title}.</b> {step.note}</li>)}</ol>,
    },
  ];
}

function Help({ service, screen }: { service: StaffService; screen: CabScreen | "report" }) {
  const query = service.helpSearch.trim().toLowerCase();
  // Поиск идёт по всей справке, где бы его ни начали.
  const tab = query && service.helpTab === "screen" ? "all" : service.helpTab;
  const found = helpEntries(tab, screen).filter((entry) => !query || [entry.title, ...entry.text].join(" ").toLowerCase().includes(query));
  return (
    <CabDialog title="Справка" onClose={() => service.setHelpOpen(false)} side testId="help-panel">
      <Segmented label="Раздел справки" value={service.helpTab} options={HELP_TABS} onChange={service.setHelpTab} />
      <input className="cab-field" value={service.helpSearch} onChange={(event) => service.setHelpSearch(event.target.value)} placeholder="Поиск по справке" aria-label="Поиск по справке" />
      {found.length === 0 && <p className="cab-mute">Ничего не найдено.</p>}
      {found.map((entry) => (
        <details key={`${tab}-${entry.key}`} className="cab-fold" open={tab === "screen" || Boolean(query)}>
          <summary>{entry.title}</summary>
          <div className="cab-stack">{entry.node}</div>
        </details>
      ))}
    </CabDialog>
  );
}

export function Feedback({ service }: { service: StaffService }) {
  const form = service.feedback;
  const note = form.status === "sent" ? "Отправлено. Спасибо!"
    : form.status === "notConfigured" ? "Отправка пока не настроена — сообщите администратору."
      : form.status === "error" ? form.errorMsg
        : "Письмо уйдёт разработчику. Контакт не обязателен.";
  return (
    <CabDialog title="Обратная связь" description="Сообщите об ошибке, идее или вопросе. Получатель — разработчик." onClose={service.closeFeedback} testId="feedback-dialog">
      <Segmented label="Тема" value={form.category} options={FEEDBACK_CATEGORIES.map((item) => [item as string, item.split(" ")[0]] as const)} onChange={form.setCategory} />
      <label className="cab-label">
        <span>Сообщение</span>
        <textarea className="cab-field" rows={5} value={form.message} onChange={(event) => form.setMessage(event.target.value)} placeholder="Опишите, что произошло или что хотелось бы улучшить…" />
      </label>
      <label className="cab-label">
        <span>Контакт для ответа (необязательно)</span>
        <input className="cab-field" value={form.contact} onChange={(event) => form.setContact(event.target.value)} placeholder="Эл. почта или имя в мессенджере" />
      </label>
      <p className={form.status === "error" ? "cab-bad" : "cab-mute"} role="status">{note}</p>
      <div className="cab-row cab-end">
        <button type="button" className="cab-btn" onClick={service.closeFeedback} disabled={form.status === "sending"}>Отмена</button>
        <button type="button" className="cab-btn cab-primary" onClick={form.handleSubmit} disabled={form.status === "sending" || form.status === "sent" || form.message.trim().length < 5}>
          {form.status === "sending" ? "Отправка…" : form.status === "sent" ? "Отправлено" : "Отправить"}
        </button>
      </div>
    </CabDialog>
  );
}

function AdminAccess({ exit }: { exit: StaffExit }) {
  const close = () => {
    if (exit.adminAccessLoading) return;
    exit.setAdminAccessOpen(false);
    exit.setAdminPassword("");
    exit.setAdminAccessError("");
  };
  return (
    <CabDialog title="Вход в меню администратора" description="Подтвердите административный пароль. Учетные данные при этом не изменяются." onClose={close}>
      <form className="cab-stack" onSubmit={exit.handleAdminElevation}>
        <label className="cab-label">
          <span>Пароль администратора</span>
          <input type="password" className="cab-field" value={exit.adminPassword} autoFocus autoComplete="current-password" disabled={exit.adminAccessLoading}
            aria-invalid={Boolean(exit.adminAccessError)} data-testid="admin-access-password"
            onChange={(event) => { exit.setAdminPassword(event.target.value); if (exit.adminAccessError) exit.setAdminAccessError(""); }} />
        </label>
        {exit.adminAccessError && <p className="cab-bad" role="alert"><b>{exit.adminAccessError}</b></p>}
        <div className="cab-row cab-end">
          <button type="button" className="cab-btn" onClick={close} disabled={exit.adminAccessLoading}>Отмена</button>
          <button type="submit" className="cab-btn cab-primary" disabled={exit.adminAccessLoading} data-testid="confirm-admin-access">
            {exit.adminAccessLoading ? <><Loader2 className="cab-spin" />Проверка...</> : "Перейти"}
          </button>
        </div>
      </form>
    </CabDialog>
  );
}

/** Стоят рядом с видом, а не внутри него: смена ширины не закрывает окно и не стирает набранное. */
export default function StaffServiceDialogs({ service, exit, screen, showAdmin }: {
  service: StaffService;
  exit: StaffExit;
  screen: CabScreen | "report";
  /** В узком окне пароль администратора спрашивает старый вид из того же состояния. */
  showAdmin: boolean;
}) {
  return (
    <CabTheme>
      {service.helpOpen && <Help service={service} screen={screen} />}
      {service.feedbackOpen && <Feedback service={service} />}
      {showAdmin && exit.adminAccessOpen && <AdminAccess exit={exit} />}
    </CabTheme>
  );
}
