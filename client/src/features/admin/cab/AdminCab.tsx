/** Кабинет администратора в новом виде. Состояние и действия приходят из useAdminWorkspace. */
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  ArrowLeftRight, BarChart3, CircleHelp, History, Layers, LayoutDashboard, LogOut, MessageSquare, Newspaper, Settings2, Users,
} from "lucide-react";
import { ReleaseHistoryDialog } from "@/components/release-history-dialog";
import { useStaffExit } from "@/hooks/useStaffExit";
import { useStaffService } from "@/hooks/useStaffService";
import { useDnsTheme } from "@/components/theme-toggle";
import { CabShell, CabTheme, useCabTheme, type CabMenu } from "../../cabinet/CabShell";
import { Feedback } from "../../cabinet/StaffServiceDialogs";
import { AdminWiki } from "../components/AdminWiki";
import { useAuditLog } from "../hooks/useAuditLog";
import { useStaffAccounts } from "../hooks/useStaffAccounts";
import type { AdminWorkspaceApi } from "../hooks/useAdminWorkspace";
import type { AdminTabKey } from "../admin-types";
import AdminHome from "./AdminHome";
import AdminJournal from "./AdminJournal";
import { SignalCreationWizard } from "../cases/SignalCreationWizard";
import { CaseWords } from "../cases/words-context";
import { stagesText } from "./words";
import AdminCases from "./AdminCases";
import AdminChannels from "./AdminChannels";
import AdminSchedule from "./AdminSchedule";
import AdminComparison from "./AdminComparison";
import AdminResults from "./AdminResults";
import AdminSettings, { SETTINGS_SECTIONS, type SettingsSection } from "./AdminSettings";
import AdminUsers from "./AdminUsers";
import UnsavedDialog from "./UnsavedDialog";
import "@/styles/admin-cabinet.css";

export default function AdminCab({ admin }: { admin: AdminWorkspaceApi }) {
  const [, navigate] = useLocation();
  const { themeClass } = useDnsTheme();
  const exit = useStaffExit("admin");
  const service = useStaffService();
  const [log, setLog] = useState(false);
  const audit = useAuditLog(log);
  const staff = useStaffAccounts();
  const { tab, setTab, showAdminWiki, setShowAdminWiki, error, notice } = admin;

  const look = useCabTheme();
  const [section, setSection] = useState<SettingsSection>("rhythm");
  const screen = showAdminWiki ? "help" : log ? "log" : tab;

  // Несохранённое на экране: уход спрашивает подтверждение, «Обновить» и закрытие вкладки тоже.
  const drafts = tab === "schedule" ? [admin.drafts.schedule]
    : tab === "cases" ? [admin.drafts.case]
    : tab === "channels" ? [admin.drafts[admin.channelTab], admin.drafts.chat]
      : [];
  const settingsOwner = tab === "settings" ? admin.settingsDirty : tab === "cases" && admin.caseWeightDirty;
  const dirty = settingsOwner || drafts.some((item) => item.dirty);
  const discard = () => {
    if (settingsOwner) admin.discardSettings();
    drafts.forEach((item) => item.dirty && item.discard());
  };
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const guard = (action: () => void) => () => (dirty ? setLeave(() => action) : action());
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const go = (next: AdminTabKey) => {
    setLog(false);
    setShowAdminWiki(false);
    admin.setCaseEditorOpen(false);
    if (next !== tab) { admin.setError(""); admin.setNotice(""); }
    setTab(next);
  };
  const open = (next: AdminTabKey) => (next === tab ? go(next) : guard(() => go(next))());
  const item = (id: AdminTabKey, label: string, icon: JSX.Element) => ({ id, label, icon, active: screen === id, onClick: () => open(id) });
  const sub = (id: string, label: string, active: boolean, onClick: () => void) => ({ id, label, active, onClick });
  const inScenario = !showAdminWiki && !log && (tab === "schedule" || tab === "cases" || tab === "channels");
  const channel = (id: "email" | "messenger" | "video") => {
    const show = () => { go("channels"); admin.setChannelTab(id); };
    // Уже открытый канал никуда не уводит: спрашивать не о чем.
    return tab === "channels" && admin.channelTab === id ? show : guard(show);
  };
  const inResults = !showAdminWiki && !log && (tab === "results" || tab === "comparison");

  const menu: CabMenu = {
    user: admin.staffQuery.data?.displayName,
    dense: true,
    items: [
      item("dashboard", "Кабинет", <LayoutDashboard />),
      {
        id: "scenario", label: "Сценарий", icon: <Layers />, active: inScenario, onClick: () => open("schedule"),
        children: [
          sub("schedule", "Лента дня", tab === "schedule", () => open("schedule")),
          sub("cases", "Кейсы", tab === "cases", () => open("cases")),
          sub("email", "Почта", tab === "channels" && admin.channelTab === "email", channel("email")),
          sub("messenger", "ТёркоГрамм", tab === "channels" && admin.channelTab === "messenger", channel("messenger")),
          sub("video", "Видео", tab === "channels" && admin.channelTab === "video", channel("video")),
        ],
      },
      {
        id: "results", label: "Результаты", icon: <BarChart3 />, active: inResults, onClick: () => open("results"),
        children: [
          sub("passes", "Прохождения", tab === "results", () => open("results")),
          sub("comparison", "Сравнение", tab === "comparison", () => open("comparison")),
        ],
      },
      item("users", "Пользователи", <Users />),
      {
        ...item("settings", "Настройки", <Settings2 />),
        children: SETTINGS_SECTIONS.map(([id, label]) => sub(`settings-${id}`, label, section === id, () => { open("settings"); setSection(id); })),
      },
    ],
    bottom: [
      { id: "help", label: "Справка", icon: <CircleHelp />, active: screen === "help", onClick: guard(() => { setLog(false); setShowAdminWiki(true); }) },
      { id: "log", label: "Журнал действий", icon: <History />, active: screen === "log", onClick: guard(() => { setShowAdminWiki(false); setLog(true); }) },
      { id: "feedback", label: "Обратная связь", icon: <MessageSquare />, onClick: () => service.setFeedbackOpen(true) },
      { id: "news", label: "Что нового", icon: <Newspaper />, onClick: () => admin.setReleaseHistoryOpen(true) },
      { id: "evaluator", label: "В оценщика", icon: <ArrowLeftRight />, onClick: guard(() => navigate("/evaluator")) },
      { id: "logout", label: "Выйти", icon: <LogOut />, onClick: guard(() => { void exit.handleLogout(); }) },
    ],
  };

  return (
    <>
      <CabShell menu={menu}>
        <main className="cab-main adm-cab" data-testid={`adm-screen-${screen}`}>
          {error && <div className="cab-note cab-note-bad" role="alert">{error}</div>}
          {notice && <div className="cab-note" role="status">{notice}</div>}
          {screen === "help" ? (
            /* Справочник свёрстан для прежнего кабинета: берёт его стили и тему. */
            <div className={`adm-wiki dns-product-shell dns-admin-shell ${themeClass}`}>
              <AdminWiki
                onBack={() => setShowAdminWiki(false)}
                notes={admin.wikiNotes}
                assets={admin.contentQuery.data?.assets || []}
                onUploadAsset={admin.handleUploadAsset}
                onSaveNote={admin.saveWikiNote}
                onDeleteNote={admin.deleteWikiNote}
              />
            </div>
          ) : screen === "log" ? <AdminJournal log={audit} />
            : screen === "users" ? <AdminUsers staff={staff} />
              : screen === "settings" ? <AdminSettings admin={admin} section={section} onSection={setSection} />
              : screen === "results" ? <AdminResults admin={admin} onCompare={() => open("comparison")} />
              : screen === "comparison" ? <AdminComparison admin={admin} onPick={() => open("results")} />
              : screen === "schedule" ? <AdminSchedule admin={admin} />
              : screen === "channels" ? <AdminChannels admin={admin} guard={guard} />
              : screen === "cases" ? <AdminCases admin={admin} guard={guard} />
              : <AdminHome admin={admin} onOpen={open} />}
        </main>
      </CabShell>
      <CaseWords.Provider value={stagesText}>
      <SignalCreationWizard
        className={`${look.scope} adm-legacy adm-legacy-dialog`}
        open={admin.signalWizardOpen}
        mode={admin.signalWizardMode}
        step={admin.signalWizardStep}
        draft={admin.signalWizardDraft}
        competencies={admin.competencies}
        chats={admin.chats}
        emailSenderOptions={admin.emailSenderOptions}
        emailDepartmentOptions={admin.emailDepartmentOptions}
        messengerSenderOptions={admin.messengerSenderOptions}
        messengerRoleOptions={admin.messengerRoleOptions}
        videoSenderOptions={admin.videoSenderOptions}
        videoRoleOptions={admin.videoRoleOptions}
        onOpenChange={admin.setSignalWizardOpen}
        onStepChange={admin.setSignalWizardStep}
        onDraftChange={admin.setSignalWizardDraft}
        onConfirm={admin.confirmSignalWizard}
      />
      </CaseWords.Provider>
      {leave && (
        <UnsavedDialog
          onStay={() => setLeave(null)}
          onLeave={() => { discard(); setLeave(null); leave(); }}
        />
      )}
      {service.feedbackOpen && <CabFeedback service={service} />}
      <ReleaseHistoryDialog open={admin.releaseHistoryOpen} onOpenChange={admin.setReleaseHistoryOpen} themeClass={themeClass} />
    </>
  );
}

function CabFeedback({ service }: { service: ReturnType<typeof useStaffService> }) {
  return <CabTheme><Feedback service={service} /></CabTheme>;
}
