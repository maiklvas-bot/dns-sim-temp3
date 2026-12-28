import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  ChatInfo,
  EmailCase,
  MessengerCase,
  SimCase,
  SimulationRuntimeSettings,
  VideoCase,
  WikiNote,
} from "@shared/simulation-content";
import { apiRequest } from "@/lib/queryClient";
import { buildPdfPayloadFromReport, buildReportFromSessionDetails } from "@/lib/report-data";
import { ruleLabel, SCORING_RULE } from "@shared/skipped-tasks";
import { skippedSheets } from "@/lib/skipped-export";
import { homeAverage } from "@/lib/result-rules";
import { autoAssignScheduleTimes, buildScheduleRows, type ScheduleRow } from "../schedule/schedule-utils";
import type { AdminChannelTab as ChannelTab, AdminTabKey as TabKey } from "../admin-types";
import { initialMasterView, type MasterView } from "../cases/master/CaseMaster";
import { buildCaseSetupIssues } from "../cases/master/case-master-support";
import { clearDraftFromStorage, deepClone, readDraftFromStorage, writeDraftToStorage } from "./useAdminDrafts";
import { useAdminPermissions } from "./useAdminPermissions";
import { useAdminContent } from "./useAdminContent";
import {
  MAX_COMPARISON_ITEMS,
  type ComparisonResultRow,
  DRAFT_STORAGE_KEYS,
  clampNumber,
  normalizeCaseWeightsDraft,
  getCaseWeightValue,
  buildEntityCompetencyProfile,
  buildCaseRouteRows,
  buildWeightedCompetencyProfile,
  buildCompetencyBarData,
  buildCompetencyRadarData,
  estimateExpectationLevel,
  getRecommendedDifficulty,
  normalizeSettingsDraft,
  readFileAsDataUrl,
  formatTechnicalStatus,
  buildSuggestionOptions,
  createEmptyCase,
  createEmptyEmail,
  createEmptyMessenger,
  createEmptyVideo,
  nextNumber,
  nextOrder,
} from "../admin-model";
import { useTrackedDraft } from "./useTrackedDraft";

/** Состояние и действия кабинета администратора: один на прежний и новый вид. */
export function useAdminWorkspace({ keepUnsaved = false }: {
  /** новый вид: обновление контента не затирает несохранённые правки */
  keepUnsaved?: boolean;
} = {}) {
  const [tab, setTab] = useState<TabKey>("dashboard");
  const [channelTab, setChannelTab] = useState<ChannelTab>("email");
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [selectedMessengerId, setSelectedMessengerId] = useState<string | null>(null);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [selectedResultId, setSelectedResultId] = useState<number | null>(null);
  const [selectedCaseCycleIndex, setSelectedCaseCycleIndex] = useState(0);
  const [caseEditorOpen, setCaseEditorOpen] = useState(false);
  // Какой кейс был выбран до «Новый»: к нему возвращает отмена.
  const caseBeforeNew = useRef<string | null>(null);
  // id кейса-исправления, для которого открыт разбор правок.
  const [correctionsCaseId, setCorrectionsCaseId] = useState<string | null>(null);
  // Вид мастера живёт здесь, а не внутри него: правая панель должна уметь открыть
  // этап, на котором чинится замечание.
  const [masterView, setMasterView] = useState<MasterView>(() => initialMasterView(false));
  // Правая панель раньше шла одной длинной лентой. Разделы переключаются, а не громоздятся.
  const [caseImpactTab, setCaseImpactTab] = useState<"impact" | "routes" | "issues">("impact");
  const [flowPreviewOpen, setFlowPreviewOpen] = useState(false);
  const [showAdminWiki, setShowAdminWiki] = useState(false);
  const [signalWizardOpen, setSignalWizardOpen] = useState(false);
  const [adminWikiOpen, setAdminWikiOpen] = useState(false);
  const [releaseHistoryOpen, setReleaseHistoryOpen] = useState(false);
  const [auditHistoryOpen, setAuditHistoryOpen] = useState(false);
  const [signalWizardStep, setSignalWizardStep] = useState(0);
  const [signalWizardMode, setSignalWizardMode] = useState<ChannelTab>("email");
  const caseState = useTrackedDraft<SimCase | null>(null);
  const { draft: caseDraft, setDraft: setCaseDraft } = caseState;
  const emailState = useTrackedDraft<EmailCase | null>(null);
  const { draft: emailDraft, setDraft: setEmailDraft } = emailState;
  const messengerState = useTrackedDraft<MessengerCase | null>(null);
  const { draft: messengerDraft, setDraft: setMessengerDraft } = messengerState;
  const videoState = useTrackedDraft<VideoCase | null>(null);
  const { draft: videoDraft, setDraft: setVideoDraft } = videoState;
  const chatState = useTrackedDraft<ChatInfo | null>(null);
  const { draft: chatDraft, setDraft: setChatDraft } = chatState;
  const [settingsDraft, setSettingsDraft] = useState<Record<string, any>>(() => normalizeSettingsDraft({}));
  // Что пришло с сервера: по расхождению с этим видно несохранённое.
  const settingsBaseline = useRef("");
  const latestSettings = useRef(settingsDraft);
  latestSettings.current = settingsDraft;
  const settingsDirty = settingsBaseline.current !== "" && JSON.stringify(settingsDraft) !== settingsBaseline.current;
  const discardSettings = () => {
    if (settingsBaseline.current) setSettingsDraft(JSON.parse(settingsBaseline.current));
  };
  const [resultStatusFilter, setResultStatusFilter] = useState("");
  const [resultParticipantFilter, setResultParticipantFilter] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Замечания автопроверки — это успешное сохранение с предупреждением, а не ошибка.
  // Отдельное состояние, чтобы не показывать их красной плашкой отказа.
  const [notice, setNotice] = useState("");
  const [excelLoading, setExcelLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [deleteResultLoading, setDeleteResultLoading] = useState(false);
  const [activePreviewKey, setActivePreviewKey] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [signalWizardDraft, setSignalWizardDraft] = useState<EmailCase | MessengerCase | VideoCase>(() => createEmptyEmail(1));
  const scheduleState = useTrackedDraft<ScheduleRow[]>([]);
  const { draft: scheduleDraft, setDraft: setScheduleDraft } = scheduleState;
  const [comparisonSelection, setComparisonSelection] = useState<number[]>([]);
  const [mailDialog, setMailDialog] = useState<{ rowId: number; mode: "contact" | "results" | "training" } | null>(null);
  // диагностика SMTP из вкладки «Настройки»: конфиг + живое соединение, без отправки письма
  const [mailDiag, setMailDiag] = useState<{ loading: boolean; result: { configured: boolean; ok: boolean; error?: string } | null }>({ loading: false, result: null });

  const {
    queryClient,
    staffQuery,
    contentQuery,
    resultsQuery,
    resultDetailQuery,
    comparisonDetailQueries,
    invalidateRuntimeContent,
  } = useAdminContent({
    resultStatusFilter,
    resultParticipantFilter,
    selectedResultId,
    comparisonSelection,
    comparisonEnabled: tab === "comparison",
  });
  useAdminPermissions(staffQuery.data, staffQuery.isLoading);

  useEffect(() => {
    // "" — сигнал "автор создаёт новый кейс" из startCaseCreation: осознанно нет выбора
    // среди сохранённых. null — стартовое "ничего ещё не выбирали", тут можно подставить первый.
    if (contentQuery.data?.cases && selectedCaseId === null && contentQuery.data.cases[0]) {
      setSelectedCaseId(contentQuery.data.cases[0].id);
    }
    if (contentQuery.data?.emailCases && !selectedEmailId && contentQuery.data.emailCases[0]) {
      setSelectedEmailId(contentQuery.data.emailCases[0].id);
    }
    if (contentQuery.data?.messengerCases && !selectedMessengerId && contentQuery.data.messengerCases[0]) {
      setSelectedMessengerId(contentQuery.data.messengerCases[0].id);
    }
    if (contentQuery.data?.messengerChats && !selectedChatId && contentQuery.data.messengerChats[0]) {
      setSelectedChatId(contentQuery.data.messengerChats[0].id);
    }
    if (contentQuery.data?.videoCases && !selectedVideoId && contentQuery.data.videoCases[0]) {
      setSelectedVideoId(contentQuery.data.videoCases[0].id);
    }
    if (contentQuery.data?.settings) {
      const next = normalizeSettingsDraft(contentQuery.data.settings);
      const dirty = settingsBaseline.current !== "" && JSON.stringify(latestSettings.current) !== settingsBaseline.current;
      if (!(keepUnsaved && dirty)) {
        settingsBaseline.current = JSON.stringify(next);
        setSettingsDraft(next);
      }
    }
    if (contentQuery.data) {
      scheduleState.load(buildScheduleRows(contentQuery.data), keepUnsaved);
    }
    if (resultsQuery.data && !selectedResultId && resultsQuery.data[0]) {
      setSelectedResultId(resultsQuery.data[0].id);
    }
  }, [contentQuery.data, resultsQuery.data, selectedCaseId, selectedChatId, selectedEmailId, selectedMessengerId, selectedResultId, selectedVideoId]);

  useEffect(() => {
    // Пустая строка — черновик уже выставлен явно в startCaseCreation, синхронизация
    // со списком сохранённых кейсов должна его не трогать, а не сбрасывать в null.
    if (selectedCaseId === "") {
      return;
    }
    const found = contentQuery.data?.cases?.find((item: SimCase) => item.id === selectedCaseId);
    caseState.load(found ? deepClone(found) : null, keepUnsaved);
    setSelectedCaseCycleIndex(0);
  }, [selectedCaseId, contentQuery.data?.cases]);

  useEffect(() => {
    const found = contentQuery.data?.emailCases?.find((item: EmailCase) => item.id === selectedEmailId);
    emailState.load(found ? deepClone(found) : null, keepUnsaved);
  }, [selectedEmailId, contentQuery.data?.emailCases]);

  useEffect(() => {
    const found = contentQuery.data?.messengerCases?.find((item: MessengerCase) => item.id === selectedMessengerId);
    messengerState.load(found ? deepClone(found) : null, keepUnsaved);
  }, [selectedMessengerId, contentQuery.data?.messengerCases]);

  useEffect(() => {
    const found = contentQuery.data?.messengerChats?.find((item: ChatInfo) => item.id === selectedChatId);
    chatState.load(found ? deepClone(found) : null, keepUnsaved);
  }, [selectedChatId, contentQuery.data?.messengerChats]);

  useEffect(() => {
    const found = contentQuery.data?.videoCases?.find((item: VideoCase) => item.id === selectedVideoId);
    videoState.load(found ? deepClone(found) : null, keepUnsaved);
  }, [selectedVideoId, contentQuery.data?.videoCases]);

  useEffect(() => {
    if (!resultsQuery.data || resultsQuery.data.length === 0) {
      setSelectedResultId(null);
      return;
    }

    if (!resultsQuery.data.some((item: any) => item.id === selectedResultId)) {
      setSelectedResultId(resultsQuery.data[0].id);
    }
  }, [resultsQuery.data, selectedResultId]);

  useEffect(() => {
    if (signalWizardOpen) {
      writeDraftToStorage(DRAFT_STORAGE_KEYS.signalWizard, {
        mode: signalWizardMode,
        draft: signalWizardDraft,
      });
    }
  }, [signalWizardDraft, signalWizardMode, signalWizardOpen]);

  const assets = contentQuery.data?.assets || [];
  const imageAssets = assets.filter((asset: any) => asset.kind === "image");
  const audioAssets = assets.filter((asset: any) => asset.kind === "audio");
  const videoAssets = assets.filter((asset: any) => asset.kind === "video");
  const chats = contentQuery.data?.messengerChats || [];
  const competencies = contentQuery.data?.competencies || [];
  const caseSourceOptions = useMemo(
    () => buildSuggestionOptions(((contentQuery.data?.cases || []) as SimCase[]).map((item) => item.trigger?.source)),
    [contentQuery.data?.cases],
  );
  const emailSenderOptions = useMemo(
    () => buildSuggestionOptions(((contentQuery.data?.emailCases || []) as EmailCase[]).map((item) => item.from)),
    [contentQuery.data?.emailCases],
  );
  const emailDepartmentOptions = useMemo(
    () => buildSuggestionOptions(((contentQuery.data?.emailCases || []) as EmailCase[]).map((item) => item.department)),
    [contentQuery.data?.emailCases],
  );
  const messengerSenderOptions = useMemo(
    () => buildSuggestionOptions(((contentQuery.data?.messengerCases || []) as MessengerCase[]).map((item) => item.senderName)),
    [contentQuery.data?.messengerCases],
  );
  const messengerRoleOptions = useMemo(
    () => buildSuggestionOptions(((contentQuery.data?.messengerCases || []) as MessengerCase[]).map((item) => item.senderRole)),
    [contentQuery.data?.messengerCases],
  );
  const videoSenderOptions = useMemo(
    () => buildSuggestionOptions(((contentQuery.data?.videoCases || []) as VideoCase[]).map((item) => item.sender)),
    [contentQuery.data?.videoCases],
  );
  const videoRoleOptions = useMemo(
    () => buildSuggestionOptions(((contentQuery.data?.videoCases || []) as VideoCase[]).map((item) => item.role)),
    [contentQuery.data?.videoCases],
  );
  const activeCases = useMemo(
    () => ((contentQuery.data?.cases || []) as SimCase[]).filter((item) => item.isActive !== false),
    [contentQuery.data?.cases],
  );
  const caseWeightsDraft = useMemo(
    () => normalizeCaseWeightsDraft(settingsDraft),
    [settingsDraft],
  );
  const aggregateCompetencyProfile = useMemo(
    () => buildWeightedCompetencyProfile(activeCases, {}),
    [activeCases],
  );
  const factCompetencyProfile = useMemo(
    () => (resultDetailQuery.data?.result?.competencyAverages || {}) as Record<string, number>,
    [resultDetailQuery.data],
  );
  const radarChartData = useMemo(
    () => buildCompetencyRadarData(competencies, aggregateCompetencyProfile, factCompetencyProfile),
    [competencies, aggregateCompetencyProfile, factCompetencyProfile],
  );
  const expectationLevel = useMemo(
    () => estimateExpectationLevel(activeCases, caseWeightsDraft, Boolean(settingsDraft.timeInfluenceEnabled)),
    [activeCases, caseWeightsDraft, settingsDraft.timeInfluenceEnabled],
  );
  const recommendedDifficulty = useMemo(
    () => getRecommendedDifficulty(expectationLevel),
    [expectationLevel],
  );
  const selectedResultSummary = resultDetailQuery.data?.session || null;
  const completedResults = useMemo(
    () => ((resultsQuery.data || []) as any[]).filter((item) => item.technicalStatus === "completed" || item.technicalStatus === "interrupted"),
    [resultsQuery.data],
  );
  const completedResultIds = useMemo(
    () => new Set(completedResults.map((item) => Number(item.id))),
    [completedResults],
  );

  // ─── Обзор кабинета (раздел "dashboard") ─────────────────────
  const overviewMetrics = useMemo(() => {
    const data = contentQuery.data;
    const list = (data?.cases || []) as any[];
    const total = list.length;
    const withCycles = list.filter((item) => (item.cycles?.length || 0) > 0).length;
    const noCycles = total - withCycles;
    const completed = completedResults.length;
    const { avg, count: avgCount, rule: avgRule } = homeAverage(completedResults);
    const readiness = total > 0 ? Math.round((withCycles / total) * 100) : 0;
    const channelSignals = ((data?.emailCases || []) as any[]).length
      + ((data?.messengerCases || []) as any[]).length
      + ((data?.videoCases || []) as any[]).length;
    const mediaCount = ((data?.assets || []) as any[]).length;
    return { total, withCycles, noCycles, completed, avg, avgCount, avgRule, readiness, channelSignals, mediaCount };
  }, [contentQuery.data, completedResults]);

  const overviewReadinessItems = useMemo(() => {
    const items: { tone: "ok" | "warn" | "err"; title: string; note: string; tab?: TabKey }[] = [];
    if (overviewMetrics.total === 0) {
      items.push({ tone: "err", title: "Нет ни одного кейса", note: "Создайте первый кейс, чтобы запустить симуляцию", tab: "cases" });
    } else if (overviewMetrics.noCycles > 0) {
      items.push({ tone: "warn", title: `Кейсы без циклов: ${overviewMetrics.noCycles}`, note: "Без циклов кейс нельзя пройти — добавьте события", tab: "cases" });
    } else {
      items.push({ tone: "ok", title: "У всех кейсов есть циклы", note: `${overviewMetrics.withCycles} из ${overviewMetrics.total}` });
    }
    items.push(
      overviewMetrics.completed > 0
        ? { tone: "ok", title: `Завершённых прохождений: ${overviewMetrics.completed}`, note: "Есть данные для проверки оценки", tab: "results" }
        : { tone: "warn", title: "Нет завершённых прохождений", note: "Проведите тестовый прогон, чтобы проверить настройку", tab: "results" },
    );
    items.push(
      competencies.length > 0
        ? { tone: "ok", title: `Компетенций в профиле: ${competencies.length}`, note: "Профиль НАДО рассчитывается по этим компетенциям" }
        : { tone: "err", title: "Профиль компетенций пуст", note: "Заполните компетенции в настройках", tab: "settings" },
    );
    items.push(
      overviewMetrics.channelSignals > 0
        ? { tone: "ok", title: `Сигналов по каналам: ${overviewMetrics.channelSignals}`, note: "Почта, мессенджер и видео настроены", tab: "channels" }
        : { tone: "warn", title: "Каналы пока пустые", note: "Добавьте сигналы почты/чата/видео для нагрузки", tab: "channels" },
    );
    items.push(
      overviewMetrics.mediaCount > 0
        ? { tone: "ok", title: `Медиа загружено: ${overviewMetrics.mediaCount}`, note: "Аудио и видео доступны для кейсов", tab: "cases" }
        : { tone: "warn", title: "Медиа не загружено", note: "Добавьте аудио/видео, иначе сработают fallback-заглушки", tab: "cases" },
    );
    items.push({ tone: "ok", title: `Готовность к запуску: ${overviewMetrics.readiness}%`, note: "Доля кейсов с заполненными циклами" });
    return items;
  }, [overviewMetrics, competencies.length]);
  useEffect(() => {
    if (tab !== "comparison") {
      return;
    }

    setComparisonSelection((current) => {
      const cleaned = current.filter((id) => completedResultIds.has(id)).slice(0, MAX_COMPARISON_ITEMS);
      if (cleaned.length > 0 || completedResults.length === 0) {
        return cleaned;
      }

      return completedResults.slice(0, Math.min(3, MAX_COMPARISON_ITEMS)).map((item) => Number(item.id));
    });
  }, [completedResultIds, completedResults, tab]);
  const comparisonRows: ComparisonResultRow[] = comparisonSelection
    .map((id, index) => {
      const listItem = completedResults.find((item) => Number(item.id) === id);
      const detailQuery = comparisonDetailQueries[index];
      const detail = detailQuery?.data || null;
      const report = detail ? buildReportFromSessionDetails(detail, settingsDraft as SimulationRuntimeSettings) : null;
      const session = detail?.session || {};
      const competencyAverages = (
        report?.compScoresMap ||
        detail?.result?.competencyAverages ||
        listItem?.competencyAverages ||
        {}
      ) as Record<string, number>;

      if (!listItem && !detail) {
        return null;
      }

      return {
        id,
        participantName: report?.participantName || session.participantName || listItem?.participantName || `Участник #${id}`,
        evaluatorName: report?.assessorName || session.evaluatorName || listItem?.evaluatorName || "",
        difficulty: report?.difficulty || session.difficulty || listItem?.difficulty || "medium",
        technicalStatus: report?.technicalStatus || session.technicalStatus || listItem?.technicalStatus || "completed",
        startedAt: report?.startedAt || session.startedAt || listItem?.startedAt || "",
        completedAt: report?.completedAt || session.completedAt || listItem?.completedAt || null,
        totalScore: Number(report?.totalScore ?? detail?.result?.totalScore ?? listItem?.totalScore ?? 0),
        averageScore: Number(report?.avgScore ?? detail?.result?.averageScore ?? listItem?.averageScore ?? 0),
        answersCount: Number(report?.totalDecisions ?? detail?.answers?.length ?? 0),
        competencyAverages,
        participantEmail: String(session.participantEmail || listItem?.participantEmail || ""),
        report,
        detail,
        isLoading: Boolean(detailQuery?.isLoading),
        isError: Boolean(detailQuery?.isError),
      };
    })
    .filter((item): item is ComparisonResultRow => Boolean(item))
    .slice(0, MAX_COMPARISON_ITEMS);
  const selectedResultReport = useMemo(
    () => (resultDetailQuery.data ? buildReportFromSessionDetails(resultDetailQuery.data, settingsDraft as SimulationRuntimeSettings) : null),
    [resultDetailQuery.data, settingsDraft],
  );
  const caseDraftProfile = useMemo(
    () => buildEntityCompetencyProfile(caseDraft),
    [caseDraft],
  );
  const caseDraftWeight = caseDraft ? getCaseWeightValue(caseWeightsDraft, caseDraft.id) : 100;
  const caseDraftBarData = useMemo(
    () => buildCompetencyBarData(competencies, caseDraftProfile, caseDraftProfile, caseDraftWeight),
    [caseDraftProfile, caseDraftWeight, competencies],
  );
  const caseSetupIssues = useMemo(
    () => buildCaseSetupIssues(caseDraft),
    [caseDraft],
  );
  const caseRouteRows = useMemo(
    () => buildCaseRouteRows(caseDraft),
    [caseDraft],
  );
  const caseCompletionPercent = caseDraft
    ? Math.max(10, Math.min(100, 100 - caseSetupIssues.length * 8))
    : 0;
  const selectedChannelDraft = channelTab === "email"
    ? emailDraft
    : channelTab === "messenger"
      ? messengerDraft
      : videoDraft;
  const channelDraftProfile = useMemo(
    () => buildEntityCompetencyProfile(selectedChannelDraft),
    [selectedChannelDraft],
  );
  const channelDraftBarData = useMemo(
    () => buildCompetencyBarData(competencies, channelDraftProfile, channelDraftProfile, 100).map((item) => ({
      ...item,
      value: item.aggregate,
    })),
    [channelDraftProfile, competencies],
  );

  useEffect(() => {
    setComparisonSelection((current) => current.filter((id) => completedResultIds.has(id)).slice(0, MAX_COMPARISON_ITEMS));
  }, [completedResultIds]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
    };
  }, []);

  // Материалы справочника, добавленные людьми. Живут отдельно от контента
  // симуляции: их читают обе роли, а меняет только администратор.
  const [wikiNotes, setWikiNotes] = useState<WikiNote[]>([]);

  const loadWikiNotes = useCallback(async () => {
    try {
      const response = await apiRequest("GET", "/api/staff/wiki-notes");
      const payload = await response.json();
      setWikiNotes(payload.notes || []);
    } catch {
      // Справочник читается и без материалов — молча оставляем список пустым.
    }
  }, []);

  useEffect(() => {
    if (showAdminWiki) void loadWikiNotes();
  }, [showAdminWiki, loadWikiNotes]);

  const saveWikiNote = async (note: Omit<WikiNote, "id" | "imageUrl">) => {
    const response = await apiRequest("POST", "/api/admin/wiki-notes", note);
    const payload = await response.json();
    setWikiNotes(payload.notes || []);
  };

  const deleteWikiNote = async (id: string) => {
    const response = await apiRequest("DELETE", `/api/admin/wiki-notes/${id}`);
    const payload = await response.json();
    setWikiNotes(payload.notes || []);
  };

  const handleUploadAsset = async (file: File) => {
    setUploading(true);
    setError("");
    setNotice("");
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const response = await apiRequest("POST", "/api/admin/assets", {
        name: file.name,
        mimeType: file.type,
        originalFilename: file.name,
        data: dataUrl,
      });
      const asset = await response.json();
      await invalidateRuntimeContent();
      return asset.id as string;
    } catch (err: any) {
      setError(err.message || "Не удалось загрузить медиафайл");
      return null;
    } finally {
      setUploading(false);
    }
  };

  /** Новый вид: вес открытого кейса, которого ещё нет на сервере. */
  const changedWeight = (caseId: string) => {
    if (!keepUnsaved || !settingsBaseline.current) return null;
    const stored = JSON.parse(settingsBaseline.current) as Record<string, any>;
    const next = normalizeCaseWeightsDraft(settingsDraft)[caseId];
    return next === undefined || next === normalizeCaseWeightsDraft(stored)[caseId] ? null : { stored, next };
  };

  // Вес кейса лежит в настройках: уходит вместе с кейсом, прочие настройки не трогает.
  const saveCaseWeight = async (caseId: string) => {
    const change = changedWeight(caseId);
    if (!change) return;
    const body = { ...change.stored, caseWeights: { ...normalizeCaseWeightsDraft(change.stored), [caseId]: change.next } };
    await apiRequest("PUT", "/api/admin/settings", body);
    settingsBaseline.current = JSON.stringify(body);
  };

  /** Кейс к этому моменту записан: сбой веса называется отдельно и не выдаётся за сбой сохранения. */
  const saveWeightAfterCase = async (caseId: string) => {
    const change = changedWeight(caseId);
    try {
      await saveCaseWeight(caseId);
    } catch (err: any) {
      setError(`Кейс сохранён, а вес кейса (${change?.next}%) не сохранился: ${err.message || "ошибка сервера"}. Нажмите «Сохранить» ещё раз.`);
    }
  };

  /** Конфигурация почты и живое соединение, без отправки письма. */
  const runMailDiagnostics = async () => {
    setMailDiag({ loading: true, result: null });
    try {
      const res = await apiRequest("GET", "/api/feedback/diagnostics");
      setMailDiag({ loading: false, result: await res.json() });
    } catch (err: any) {
      setMailDiag({ loading: false, result: { configured: false, ok: false, error: err?.message || "Запрос диагностики не прошёл" } });
    }
  };

  const saveCurrent = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (tab === "cases" && caseDraft) {
        const response = await apiRequest("POST", "/api/admin/cases", caseDraft);
        caseState.markSaved(caseDraft);
        const payload = await response.json();
        await saveWeightAfterCase(caseDraft.id);
        setSelectedCaseId(payload.id);
        const issueCount = Array.isArray(payload.validationIssues) ? payload.validationIssues.length : 0;
        if (issueCount > 0) {
          setNotice(`Кейс сохранён как черновик. Автопроверка нашла замечаний: ${issueCount}. Откройте карточку кейса или этап «Оформление и запуск», чтобы посмотреть список.`);
        }
      }
      if (tab === "channels" && channelTab === "email" && emailDraft) {
        const response = await apiRequest("POST", "/api/admin/email-cases", emailDraft);
        emailState.markSaved(emailDraft);
        const payload = await response.json();
        setSelectedEmailId(payload.id);
      }
      if (tab === "channels" && channelTab === "messenger" && messengerDraft) {
        const response = await apiRequest("POST", "/api/admin/messenger-cases", messengerDraft);
        messengerState.markSaved(messengerDraft);
        const payload = await response.json();
        setSelectedMessengerId(payload.id);
      }
      if (tab === "channels" && channelTab === "video" && videoDraft) {
        const response = await apiRequest("POST", "/api/admin/video-cases", videoDraft);
        videoState.markSaved(videoDraft);
        const payload = await response.json();
        setSelectedVideoId(payload.id);
      }
      if (tab === "settings") {
        await apiRequest("PUT", "/api/admin/settings", settingsDraft);
        // Сохранённое больше не считается правкой: следующий ответ сервера заменит черновик.
        settingsBaseline.current = JSON.stringify(settingsDraft);
      }
      if (tab === "schedule") {
        await saveSchedule();
        return;
      }
      await invalidateRuntimeContent();
      await queryClient.invalidateQueries({ queryKey: ["/api/staff/results"] });
    } catch (err: any) {
      setError(err.message || "Не удалось сохранить");
    } finally {
      setSaving(false);
    }
  };

  const publishCurrentCase = async () => {
    if (!caseDraft) {
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const publishedDraft = { ...caseDraft, isActive: true };
      const response = await apiRequest("POST", "/api/admin/cases", publishedDraft);
      const payload = await response.json();
      caseState.load(publishedDraft);
      await saveWeightAfterCase(publishedDraft.id);
      setSelectedCaseId(payload.id);
      await invalidateRuntimeContent();
      // Публикация меняет isActive, но не qaStatus, поэтому серверный гейт её не блокирует —
      // иначе уже опубликованные кейсы с замечаниями стало бы невозможно переопубликовать.
      // Но администратор должен видеть, что выпускает участникам кейс с известными дефектами.
      const issueCount = Array.isArray(payload.validationIssues) ? payload.validationIssues.length : 0;
      if (issueCount > 0) {
        setNotice(`Кейс опубликован, но автопроверка нашла замечаний: ${issueCount}. Участники увидят его в текущем виде — проверьте карточку кейса или этап «Оформление и запуск».`);
      }
    } catch (err: any) {
      setError(err.message || "Не удалось опубликовать кейс");
    } finally {
      setSaving(false);
    }
  };

  const focusCaseLogicPreview = () => {
    // Раньше просто скроллило к блоку. Теперь разделы переключаются, поэтому сначала
    // открываем нужный: замечания, если они есть, иначе переходы.
    setCaseImpactTab(caseSetupIssues.length > 0 ? "issues" : "routes");
    document.getElementById("admin-case-logic-preview")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const stopPreviewAudio = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
      previewAudioRef.current = null;
    }
    setActivePreviewKey(null);
  };

  const togglePreviewAudio = (previewKey: string, url: string | null) => {
    if (!url) {
      setError("Для этого кейса не найден связанный аудиофайл.");
      return;
    }

    setError("");

    setNotice("");

    if (activePreviewKey === previewKey) {
      stopPreviewAudio();
      return;
    }

    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
      previewAudioRef.current = null;
    }

    const audio = new Audio(url);
    previewAudioRef.current = audio;
    setActivePreviewKey(previewKey);
    audio.addEventListener("ended", () => {
      setActivePreviewKey((current) => (current === previewKey ? null : current));
      previewAudioRef.current = null;
    });
    audio.addEventListener("error", () => {
      setError("Не удалось воспроизвести аудиофайл.");
      setActivePreviewKey((current) => (current === previewKey ? null : current));
      previewAudioRef.current = null;
    });
    audio.play().catch(() => {
      setError("Не удалось воспроизвести аудиофайл.");
      setActivePreviewKey(null);
      previewAudioRef.current = null;
    });
  };

  const updateCaseWeight = (caseId: string, nextWeight: number) => {
    setSettingsDraft((current) => ({
      ...current,
      caseWeights: {
        ...normalizeCaseWeightsDraft(current),
        [caseId]: clampNumber(nextWeight, 0, 100),
      },
    }));
  };

  const updateScheduleRow = (rowId: string, patch: Partial<ScheduleRow>) => {
    setScheduleDraft((current) => current.map((row) => (
      row.rowId === rowId ? { ...row, ...patch } : row
    )));
  };

  const moveScheduleRow = (rowId: string, direction: -1 | 1) => {
    setScheduleDraft((current) => {
      const index = current.findIndex((row) => row.rowId === rowId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.length) {
        return current;
      }

      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return autoAssignScheduleTimes(next);
    });
  };

  const saveSchedule = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const casesById = new Map(((contentQuery.data?.cases || []) as SimCase[]).map((item) => [item.id, item]));
      const emailsById = new Map(((contentQuery.data?.emailCases || []) as EmailCase[]).map((item) => [item.id, item]));
      const messagesById = new Map(((contentQuery.data?.messengerCases || []) as MessengerCase[]).map((item) => [item.id, item]));
      const videosById = new Map(((contentQuery.data?.videoCases || []) as VideoCase[]).map((item) => [item.id, item]));

      for (let index = 0; index < scheduleDraft.length; index += 1) {
        const row = scheduleDraft[index];
        const timing = {
          arrivalMinute: row.arrivalMinute ?? index * 10,
          minIntervalSeconds: row.minIntervalSeconds,
          maxIntervalSeconds: row.maxIntervalSeconds,
          decisionDeadlineSeconds: row.decisionDeadlineSeconds,
          reminderIntervalSeconds: row.reminderIntervalSeconds,
        };
        const sortOrder = index + 1;

        if (row.sourceType === "main_case") {
          const source = casesById.get(row.id);
          if (source) {
            await apiRequest("POST", "/api/admin/cases", { ...source, sortOrder, timing });
          }
        }

        if (row.sourceType === "email") {
          const source = emailsById.get(row.id);
          if (source) {
            await apiRequest("POST", "/api/admin/email-cases", {
              ...source,
              sortOrder,
              arrivalMinute: timing.arrivalMinute,
              timing,
            });
          }
        }

        if (row.sourceType === "messenger") {
          const source = messagesById.get(row.id);
          if (source) {
            await apiRequest("POST", "/api/admin/messenger-cases", {
              ...source,
              sortOrder,
              arrivalMinute: timing.arrivalMinute,
              timing,
            });
          }
        }

        if (row.sourceType === "video") {
          const source = videosById.get(row.id);
          if (source) {
            await apiRequest("POST", "/api/admin/video-cases", {
              ...source,
              sortOrder,
              arrivalMinute: timing.arrivalMinute,
              timing,
            });
          }
        }
      }

      scheduleState.markSaved(scheduleDraft);
      await invalidateRuntimeContent();
    } catch (err: any) {
      setError(err.message || "Не удалось сохранить расписание");
    } finally {
      setSaving(false);
    }
  };

  const startCaseCreation = () => {
    const draft = createEmptyCase(nextNumber(contentQuery.data?.cases), nextOrder(contentQuery.data?.cases));
    if (selectedCaseId !== "") caseBeforeNew.current = selectedCaseId;
    if (keepUnsaved) { setError(""); setNotice(""); }
    caseState.start(draft);
    setSelectedCaseId("");
    setSelectedCaseCycleIndex(0);
    setCaseEditorOpen(true);
    // Диалог редактора кейса рендерится только пока активна вкладка «Кейсы» (см. ниже
    // `{tab === "cases" && (...)}`) — иначе клик на дашборде откроет состояние диалога,
    // но сам диалог не попадёт в дерево.
    setTab("cases");
  };

  const openSignalWizard = (mode: ChannelTab) => {
    const existing: Array<{ id: string; sortOrder?: number }> =
      (mode === "email" ? contentQuery.data?.emailCases : mode === "messenger" ? contentQuery.data?.messengerCases : contentQuery.data?.videoCases) || [];
    const number = nextNumber(existing);
    const sortOrder = nextOrder(existing);

    const fallbackDraft =
      mode === "email"
        ? createEmptyEmail(number, sortOrder)
        : mode === "messenger"
          ? createEmptyMessenger(number, sortOrder)
          : createEmptyVideo(number, sortOrder);
    const stored = readDraftFromStorage<{ mode: ChannelTab; draft: EmailCase | MessengerCase | VideoCase } | null>(
      DRAFT_STORAGE_KEYS.signalWizard,
      null,
    );

    setSignalWizardMode(mode);
    setSignalWizardStep(0);
    // Черновик из браузера мог получить номер, который с тех пор заняли: иначе он перезапишет чужой сигнал.
    const kept = stored?.mode === mode ? stored.draft : null;
    setSignalWizardDraft(kept
      ? (existing.some((item) => item.id === kept.id) ? { ...kept, id: fallbackDraft.id, sortOrder } : kept)
      : fallbackDraft);
    setSignalWizardOpen(true);
  };

  const confirmSignalWizard = async () => {
    setSaving(true);
    setError("");
    setNotice("");

    if (signalWizardMode === "email") {
      const nextDraft = deepClone(signalWizardDraft as EmailCase);
      nextDraft.id = nextDraft.id || `EMAIL-${String(nextNumber(contentQuery.data?.emailCases)).padStart(2, "0")}`;
      try {
        const response = await apiRequest("POST", "/api/admin/email-cases", nextDraft);
        const payload = await response.json();
        const savedId = payload.id || nextDraft.id;
        clearDraftFromStorage(DRAFT_STORAGE_KEYS.signalWizard);
        await invalidateRuntimeContent();
        setSelectedEmailId(savedId);
        emailState.load({ ...nextDraft, id: savedId });
        setSignalWizardOpen(false);
      } catch (err: any) {
        setError(err.message || "Не удалось создать письмо. Черновик сохранён в браузере.");
      } finally {
        setSaving(false);
      }
      return;
    }

    if (signalWizardMode === "messenger") {
      const nextDraft = deepClone(signalWizardDraft as MessengerCase);
      nextDraft.id = nextDraft.id || `MSG-${String(nextNumber(contentQuery.data?.messengerCases)).padStart(2, "0")}`;
      try {
        const response = await apiRequest("POST", "/api/admin/messenger-cases", nextDraft);
        const payload = await response.json();
        const savedId = payload.id || nextDraft.id;
        clearDraftFromStorage(DRAFT_STORAGE_KEYS.signalWizard);
        await invalidateRuntimeContent();
        setSelectedMessengerId(savedId);
        messengerState.load({ ...nextDraft, id: savedId });
        setSignalWizardOpen(false);
      } catch (err: any) {
        setError(err.message || "Не удалось создать сообщение. Черновик сохранён в браузере.");
      } finally {
        setSaving(false);
      }
      return;
    }

    if (signalWizardMode === "video") {
      const nextDraft = deepClone(signalWizardDraft as VideoCase);
      nextDraft.id = nextDraft.id || `VIDEO-${String(nextNumber(contentQuery.data?.videoCases)).padStart(2, "0")}`;
      try {
        const response = await apiRequest("POST", "/api/admin/video-cases", nextDraft);
        const payload = await response.json();
        const savedId = payload.id || nextDraft.id;
        clearDraftFromStorage(DRAFT_STORAGE_KEYS.signalWizard);
        await invalidateRuntimeContent();
        setSelectedVideoId(savedId);
        videoState.load({ ...nextDraft, id: savedId });
        setSignalWizardOpen(false);
      } catch (err: any) {
        setError(err.message || "Не удалось создать видеосигнал. Черновик сохранён в браузере.");
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(false);
  };

  const exportResultsExcel = async () => {
    setExcelLoading(true);
    setError("");
    setNotice("");
    try {
      const summaryRows = [
        [
          "Участник",
          "Оценщик",
          "Старт",
          "Завершение",
          "Статус прохождения",
          "Итоговый балл",
          "Средний балл",
          "Правило оценки",
          "Пропущено задач",
        ],
        ...((resultsQuery.data || []).map((item: any) => ([
          item.participantName,
          item.evaluatorName || "",
          item.startedAt,
          item.completedAt || "",
          formatTechnicalStatus(item.technicalStatus),
          item.totalScore ?? 0,
          item.averageScore ?? 0,
          ruleLabel(item.scoringRule),
          item.scoringRule === SCORING_RULE ? item.ignoredCount : "",
        ]))),
      ];

      const detail = resultDetailQuery.data;
      const detailRows = detail ? [
        [
          "Кейс",
          "Тип задачи",
          "Время в симуляции",
          "Вариант ответа",
          "Оценка",
          "Базовый балл",
          "Штраф за просрочку",
          "Просрочено",
          "Сработавший таймер",
          "Зона",
          "Ответственный",
          "Комментарий оценщика",
        ],
        ...((detail.answers || []).map((answer: any) => ([
          answer.caseTitle,
          answer.sourceType,
          answer.simTime,
          answer.optionText,
          answer.score,
          answer.details?.baseScore ?? answer.score,
          answer.details?.timerPenalty ?? 0,
          answer.details?.overdue ? "Да" : "Нет",
          answer.details?.timer?.label || "",
          answer.details?.zoneLabel || "",
          answer.details?.responsibility || "",
          "",
        ]))),
      ] : null;

      const response = await apiRequest("POST", "/api/export-xlsx", {
        sheets: [
          { name: "Результаты", rows: summaryRows },
          ...(detailRows ? [{ name: "Кейсы участника", rows: detailRows }] : []),
          ...(detail ? skippedSheets(detail.result?.taskReport, detail.calls) : []),
        ],
      });

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `results_${dateStr}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err.message || "Не удалось сформировать Excel.");
    } finally {
      setExcelLoading(false);
    }
  };

  const exportSelectedResultPdf = async () => {
    if (!selectedResultReport) {
      return;
    }

    setPdfLoading(true);
    setError("");
    setNotice("");
    try {
      const payload = buildPdfPayloadFromReport(selectedResultReport, { staff: true });
      const response = await apiRequest("POST", "/api/export-pdf", payload);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const participantSlug = (selectedResultReport.participantName || "participant").replace(/\s+/g, "_");
      const dateStr = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `report_${participantSlug}_${dateStr}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error("PDF export failed:", err);
      setError(err.message || "Не удалось сформировать PDF.");
    } finally {
      setPdfLoading(false);
    }
  };

  const removeSelectedResult = async () => {
    if (!selectedResultId) {
      return;
    }

    setDeleteResultLoading(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("DELETE", `/api/admin/results/${selectedResultId}`);
      setSelectedResultId(null);
      await queryClient.invalidateQueries({ queryKey: ["/api/staff/results"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/staff/results/detail"] });
    } catch (err: any) {
      setError(err.message || "Не удалось удалить результат.");
    } finally {
      setDeleteResultLoading(false);
    }
  };

  const deleteSelectedResult = async () => {
    if (!selectedResultId || !resultDetailQuery.data) {
      return;
    }

    const participantName = resultDetailQuery.data.session?.participantName || "выбранного участника";
    const confirmed = window.confirm(`Удалить результат прохождения ${participantName}? Это действие нельзя отменить.`);
    if (!confirmed) {
      return;
    }

    await removeSelectedResult();
  };

  const handleDeleteCurrent = async () => {
    setError("");
    setNotice("");
    try {
      if (tab === "cases" && selectedCaseId) {
        await apiRequest("DELETE", `/api/admin/cases/${selectedCaseId}`);
        setSelectedCaseId(null);
      }
      if (tab === "channels" && channelTab === "email" && selectedEmailId) {
        await apiRequest("DELETE", `/api/admin/channel-items/${selectedEmailId}`);
        setSelectedEmailId(null);
      }
      if (tab === "channels" && channelTab === "messenger" && selectedMessengerId) {
        await apiRequest("DELETE", `/api/admin/channel-items/${selectedMessengerId}`);
        setSelectedMessengerId(null);
      }
      if (tab === "channels" && channelTab === "video" && selectedVideoId) {
        await apiRequest("DELETE", `/api/admin/channel-items/${selectedVideoId}`);
        setSelectedVideoId(null);
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/staff/content"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/simulation-content"] });
    } catch (err: any) {
      setError(err.message || "Не удалось удалить");
    }
  };

  const addOption = (setter: (updater: any) => void) => {
    setter((current: any) => ({
      ...current,
      options: [
        ...(current.options || []),
        {
          id: "",
          level: (current.options?.length || 0) + 1,
          text: "",
          score: 1,
          effects: { queue: 0, conversion: 0, morale: 0, revenue_impact: 0, delivery_status: 0 },
          competency_scores: {},
        },
      ],
    }));
  };

  const reorderCase = async (caseId: string, direction: -1 | 1) => {
    // Черновик держит прежний sortOrder: сохранение после перестановки вернуло бы старый порядок.
    if (keepUnsaved && (caseState.dirty || (caseDraft && changedWeight(caseDraft.id)))) {
      setError("Сначала сохраните изменения, затем меняйте порядок кейсов.");
      return;
    }
    const cases = [...(contentQuery.data?.cases || [])] as SimCase[];
    const currentIndex = cases.findIndex((item) => item.id === caseId);
    const nextIndex = currentIndex + direction;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= cases.length) {
      return;
    }

    [cases[currentIndex], cases[nextIndex]] = [cases[nextIndex], cases[currentIndex]];
    try {
      await apiRequest("POST", "/api/admin/cases/reorder", {
        ids: cases.map((item) => item.id),
      });
      await queryClient.invalidateQueries({ queryKey: ["/api/staff/content"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/simulation-content"] });
    } catch (err: any) {
      setError(err.message || "Не удалось изменить порядок кейсов");
    }
  };

  const saveChatDraft = async () => {
    if (!chatDraft) {
      return;
    }

    try {
      const response = await apiRequest("POST", "/api/admin/chats", chatDraft);
      const payload = await response.json();
      chatState.markSaved(chatDraft);
      setSelectedChatId(payload.id);
      await queryClient.invalidateQueries({ queryKey: ["/api/staff/content"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/simulation-content"] });
    } catch (err: any) {
      setError(err.message || "Не удалось сохранить чат");
    }
  };

  const deleteChatDraft = async () => {
    if (!selectedChatId) {
      return;
    }

    try {
      await apiRequest("DELETE", `/api/admin/chats/${selectedChatId}`);
      setSelectedChatId(null);
      await queryClient.invalidateQueries({ queryKey: ["/api/staff/content"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/simulation-content"] });
    } catch (err: any) {
      setError(err.message || "Не удалось удалить чат");
    }
  };

  const discardCase = () => {
    if (selectedCaseId === "") setSelectedCaseId(caseBeforeNew.current);
    caseState.discard();
  };

  const contentLoaded = !!contentQuery.data;

  return {
    caseWeightDirty: Boolean(caseDraft && changedWeight(caseDraft.id)),
    drafts: {
      case: { ...caseState, discard: discardCase },
      email: emailState,
      messenger: messengerState,
      video: videoState,
      chat: chatState,
      schedule: scheduleState,
    },
    tab,
    setTab,
    channelTab,
    setChannelTab,
    selectedCaseId,
    setSelectedCaseId,
    selectedEmailId,
    setSelectedEmailId,
    selectedMessengerId,
    setSelectedMessengerId,
    selectedVideoId,
    setSelectedVideoId,
    selectedChatId,
    setSelectedChatId,
    selectedResultId,
    setSelectedResultId,
    selectedCaseCycleIndex,
    setSelectedCaseCycleIndex,
    caseEditorOpen,
    setCaseEditorOpen,
    correctionsCaseId,
    setCorrectionsCaseId,
    masterView,
    setMasterView,
    caseImpactTab,
    setCaseImpactTab,
    flowPreviewOpen,
    setFlowPreviewOpen,
    showAdminWiki,
    setShowAdminWiki,
    signalWizardOpen,
    setSignalWizardOpen,
    adminWikiOpen,
    setAdminWikiOpen,
    releaseHistoryOpen,
    setReleaseHistoryOpen,
    auditHistoryOpen,
    setAuditHistoryOpen,
    signalWizardStep,
    setSignalWizardStep,
    signalWizardMode,
    setSignalWizardMode,
    caseDraft,
    setCaseDraft,
    emailDraft,
    setEmailDraft,
    messengerDraft,
    setMessengerDraft,
    videoDraft,
    setVideoDraft,
    chatDraft,
    setChatDraft,
    settingsDraft,
    setSettingsDraft,
    resultStatusFilter,
    setResultStatusFilter,
    resultParticipantFilter,
    setResultParticipantFilter,
    uploading,
    setUploading,
    saving,
    setSaving,
    error,
    setError,
    notice,
    setNotice,
    excelLoading,
    setExcelLoading,
    pdfLoading,
    setPdfLoading,
    deleteResultLoading,
    setDeleteResultLoading,
    activePreviewKey,
    setActivePreviewKey,
    previewAudioRef,
    signalWizardDraft,
    setSignalWizardDraft,
    scheduleDraft,
    setScheduleDraft,
    comparisonSelection,
    setComparisonSelection,
    mailDialog,
    setMailDialog,
    mailDiag,
    runMailDiagnostics,
    settingsDirty,
    discardSettings,
    setMailDiag,
    queryClient,
    staffQuery,
    contentQuery,
    resultsQuery,
    resultDetailQuery,
    comparisonDetailQueries,
    invalidateRuntimeContent,
    assets,
    imageAssets,
    audioAssets,
    videoAssets,
    chats,
    competencies,
    caseSourceOptions,
    emailSenderOptions,
    emailDepartmentOptions,
    messengerSenderOptions,
    messengerRoleOptions,
    videoSenderOptions,
    videoRoleOptions,
    activeCases,
    caseWeightsDraft,
    aggregateCompetencyProfile,
    factCompetencyProfile,
    radarChartData,
    expectationLevel,
    recommendedDifficulty,
    selectedResultSummary,
    completedResults,
    completedResultIds,
    overviewMetrics,
    overviewReadinessItems,
    comparisonRows,
    selectedResultReport,
    caseDraftProfile,
    caseDraftWeight,
    caseDraftBarData,
    caseSetupIssues,
    caseRouteRows,
    caseCompletionPercent,
    selectedChannelDraft,
    channelDraftProfile,
    channelDraftBarData,
    wikiNotes,
    setWikiNotes,
    loadWikiNotes,
    saveWikiNote,
    deleteWikiNote,
    handleUploadAsset,
    saveCurrent,
    publishCurrentCase,
    focusCaseLogicPreview,
    stopPreviewAudio,
    togglePreviewAudio,
    updateCaseWeight,
    updateScheduleRow,
    moveScheduleRow,
    saveSchedule,
    startCaseCreation,
    openSignalWizard,
    confirmSignalWizard,
    exportResultsExcel,
    exportSelectedResultPdf,
    deleteSelectedResult,
    removeSelectedResult,
    handleDeleteCurrent,
    addOption,
    reorderCase,
    saveChatDraft,
    deleteChatDraft,
    contentLoaded,
  };
}

export type AdminWorkspaceApi = ReturnType<typeof useAdminWorkspace>;
