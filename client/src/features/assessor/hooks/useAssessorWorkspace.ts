/**
 * Состояние и действия кабинета оценщика: общие для старого и нового вида.
 * Вызывается один раз в странице; виды получают готовое и сами запросов не делают.
 */
import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import type { RealisticMetrics } from "@/context/SimulationContext";
import { CASES_DATA } from "@/data/cases";
import { EMAIL_CASES } from "@/data/email-cases";
import { MESSENGER_CASES } from "@/data/messenger-cases";
import { VIDEO_CASES } from "@/data/video-cases";
import { apiRequest, getQueryFn } from "@/lib/queryClient";
import { getSimulationSettingsSnapshot } from "@/lib/runtime-content";
import type { SimulationRuntimeSettings } from "@shared/simulation-content";
import { Mail, MessageSquare, Video, Phone } from "lucide-react";
import { primeAudioPlayback } from "@/data/audio-map";
import { createRemoteLiveSimulation, fetchRemoteLiveSimulation, resetLiveSimulation, setLiveSimulationConfig, setLiveSimulationRole } from "@/lib/live-session";
import type { LiveSimulationMonitorSummary } from "@shared/live-session";
import { STORE_STATE_PRESETS } from "@/lib/store-metrics";
import { DEFAULT_METRICS, DIFFICULTY_INFO, SIMULATION_ROLE_CARDS, TIME_PROFILE_RATIO } from "../assessor-constants";
import type { AssessorChannelItemIds, AssessorChannels, AssessorDifficulty, AssessorLaunchResult, AssessorPanel, AssessorParticipantConfig, AssessorSetupMode, AssessorSimulationRoleId } from "../assessor-types";
import { cloneChannelItemIds, cloneMetrics, createAssessorParticipantId, createDefaultParticipantSetup } from "../assessor-utils";
import { fetchZrdMatchList } from "../../zrd/zrd-match-api";
import { openQueueDraft } from "../queue-draft";
import { useStaffExit } from "@/hooks/useStaffExit";
import { useSetupValidation } from "../hooks/useSetupValidation";

export function useAssessorWorkspace(staffRole: "admin" | "evaluator") {
  const [, navigate] = useLocation();
  const {
    handleLogout,
    handleAdminAccess,
    handleAdminElevation,
    adminAccessOpen,
    setAdminAccessOpen,
    adminPassword,
    setAdminPassword,
    adminAccessError,
    setAdminAccessError,
    adminAccessLoading,
    setAdminAccessLoading,
  } = useStaffExit(staffRole);
  const settings = getSimulationSettingsSnapshot<SimulationRuntimeSettings>();
  const easyCount = Number(settings?.easyAutoCaseCount ?? 6);
  const mediumCount = Number(settings?.mediumAutoCaseCount ?? 10);
  const hardCount = Number(settings?.hardAutoCaseCount ?? CASES_DATA.length);
  const hardSimulationMinutes = Number(settings?.hardSimulationMinutes ?? 60);
  const defaultTimePerCaseMinutes = Number(settings?.defaultTimePerCaseMinutes ?? 4);
  const minSimulationMinutes = Number(settings?.minSimulationMinutes ?? 20);

  // ── Wizard state ──
  const [wizardStep, setWizardStep] = useState(1);
  // ЗРД v2: мастер запуска матча (4 РРС, люди+ИИ) — открывается кнопкой «Запустить ЗРД»
  const [zrdWizardOpen, setZrdWizardOpen] = useState(false);
  const [releaseHistoryOpen, setReleaseHistoryOpen] = useState(false);

  // ── Basic fields ──
  const [assessorName, setAssessorName] = useState("");
  const [participantName, setParticipantName] = useState("");
  // Очередь, оставленная перед уходом из кабинета в этой же вкладке.
  const [queueDraft] = useState(openQueueDraft);
  const restoredQueue = queueDraft.restored;
  // Участники, по которым смена уже создана (id → ФИО): в черновик очереди они не попадают.
  const launched = useRef(new Map<string, string>());
  const markLaunched = (setups: AssessorParticipantConfig[]) =>
    setups.forEach((setup) => launched.current.set(setup.id, setup.name.trim()));
  const [participantSetups, setParticipantSetups] = useState<AssessorParticipantConfig[]>(() => restoredQueue?.setups ?? [
    createDefaultParticipantSetup("participant-1"),
  ]);
  const [activeParticipantId, setActiveParticipantId] = useState(restoredQueue?.activeId ?? "participant-1");
  const [simulationRole, setSimulationRole] = useState<AssessorSimulationRoleId>("participant");
  const [difficulty, setDifficulty] = useState<AssessorDifficulty>("medium");

  // ── Advanced settings (hidden behind toggle) ──
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [manualSelection, setManualSelection] = useState(false);
  const [repeatCases, setRepeatCases] = useState(false);
  // Разбор после симуляции: совместно с оценщиком или участник сам.
  const [debriefJoint, setDebriefJoint] = useState(true);
  const [selectedCases, setSelectedCases] = useState<string[]>(CASES_DATA.map(c => c.id));
  const [isTestMode, setIsTestMode] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [channels, setChannels] = useState<AssessorChannels>({ audio: true, email: true, messenger: true, video: false });
  const [selectedChannelItemIds, setSelectedChannelItemIds] = useState<AssessorChannelItemIds>({
    email: EMAIL_CASES.map((item) => item.id),
    messenger: MESSENGER_CASES.map((item) => item.id),
    video: VIDEO_CASES.map((item) => item.id),
  });
  const [initialMetrics, setInitialMetrics] = useState<RealisticMetrics>(DEFAULT_METRICS);

  // ── Loading & errors ──
  const [isStarting, setIsStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [observeLoadingId, setObserveLoadingId] = useState<string | null>(null);
  const [removeLoadingId, setRemoveLoadingId] = useState<string | null>(null);
  const [copiedAccessCode, setCopiedAccessCode] = useState<string | null>(null);
  const [launchResults, setLaunchResults] = useState<AssessorLaunchResult[]>([]);
  // Очередь запустилась не целиком: следующий запуск дописывает коды к уже выданным.
  const partialLaunch = useRef(false);

  // ── Wiki toggle ──
  const [showWiki, setShowWiki] = useState(false);
  const [wikiProcessOpen, setWikiProcessOpen] = useState(false);
  const [activePanel, setActivePanel] = useState<AssessorPanel>("participant");
  const [setupMode, setSetupMode] = useState<AssessorSetupMode>("recommended");
  const [scenarioConfirmed, setScenarioConfirmed] = useState(false);
  const [compositionConfirmed, setCompositionConfirmed] = useState(false);
  const [channelReviewDone, setChannelReviewDone] = useState(false);
  const { getAutoCases, getCasesForSetup, getSetupValidation } = useSetupValidation({
    assessorName,
    easyCount,
    mediumCount,
    hardCount,
  });

  const liveSessionsQuery = useQuery({
    queryKey: ["/api/staff/live-sessions"],
    queryFn: getQueryFn<LiveSimulationMonitorSummary[]>({ on401: "throw" }),
    refetchInterval: 2500,
  });
  // матчи ЗРД — отдельный листинг (выдан код → сессия должна быть видна независимо от типа симуляции)
  const zrdMatchesQuery = useQuery({
    queryKey: ["/api/staff/zrd-matches"],
    queryFn: () => fetchZrdMatchList(),
    refetchInterval: 2500,
  });
  const [zrdObserveMatchId, setZrdObserveMatchId] = useState<number | null>(null);
  const staffPrincipalQuery = useQuery({
    queryKey: ["/api/staff/me"],
    queryFn: getQueryFn<{ username: string; displayName: string; role: "admin" | "evaluator" }>({ on401: "throw" }),
  });

  // Auto-set channels based on difficulty
  useEffect(() => {
    setLiveSimulationRole("assessor-setup");
  }, [difficulty]);

  useEffect(() => {
    setLiveSimulationRole("assessor-setup");
  }, []);

  useEffect(() => {
    setSelectedCases(CASES_DATA.map((item) => item.id));
  }, [CASES_DATA.length]);

  const monitorSessions = useMemo(
    () => liveSessionsQuery.data || [],
    [liveSessionsQuery.data],
  );
  const monitorZrdMatches = useMemo(
    () => zrdMatchesQuery.data || [],
    [zrdMatchesQuery.data],
  );

  // Очередь, как она выглядит сейчас: запуск асинхронный и читает её после ответа сервера.
  const latestQueue = useRef({ setups: participantSetups, activeId: activeParticipantId });
  latestQueue.current = { setups: participantSetups, activeId: activeParticipantId };

  const captureCurrentParticipantSetup = (): AssessorParticipantConfig => ({
    id: activeParticipantId,
    name: participantName,
    simulationRole,
    difficulty,
    setupMode,
    scenarioConfirmed,
    compositionConfirmed,
    channelReviewDone,
    showAdvanced,
    manualSelection,
    repeatCases,
    debriefJoint,
    selectedCases: [...selectedCases],
    channels: { ...channels },
    selectedChannelItemIds: cloneChannelItemIds(selectedChannelItemIds),
    initialMetrics: cloneMetrics(initialMetrics),
    isTestMode,
    speedMultiplier,
  });

  const applyParticipantSetup = (setup: AssessorParticipantConfig) => {
    setParticipantName(setup.name);
    setSimulationRole(setup.simulationRole);
    setDifficulty(setup.difficulty);
    setSetupMode(setup.setupMode);
    setScenarioConfirmed(setup.scenarioConfirmed);
    setCompositionConfirmed(setup.compositionConfirmed);
    setChannelReviewDone(setup.channelReviewDone);
    setShowAdvanced(setup.showAdvanced);
    setManualSelection(setup.manualSelection);
    setRepeatCases(setup.repeatCases);
    setDebriefJoint(setup.debriefJoint ?? true);
    setSelectedCases([...setup.selectedCases]);
    setChannels({ ...setup.channels });
    setSelectedChannelItemIds(cloneChannelItemIds(setup.selectedChannelItemIds));
    setInitialMetrics(cloneMetrics(setup.initialMetrics));
    setIsTestMode(setup.isTestMode);
    setSpeedMultiplier(setup.speedMultiplier);
    setStartError(null);
  };

  // Поля активного участника возвращаются после эффектов выше: те ставят значения по умолчанию.
  useEffect(() => {
    const active = restoredQueue?.setups.find((item) => item.id === restoredQueue.activeId);
    if (active) applyParticipantSetup(active);
  }, []);

  const saveActiveParticipantSetup = () => {
    const nextSetup = captureCurrentParticipantSetup();
    setParticipantSetups((current) => current.map((item) => (
      item.id === activeParticipantId ? nextSetup : item
    )));
    return nextSetup;
  };

  const switchParticipantSetup = (id: string) => {
    if (id === activeParticipantId) return;
    const nextSetup = participantSetups.find((item) => item.id === id);
    if (!nextSetup) return;
    saveActiveParticipantSetup();
    setActiveParticipantId(id);
    applyParticipantSetup(nextSetup);
    setActivePanel("participant");
  };

  const addParticipantSetup = (mode: "blank" | "copy" = "blank") => {
    saveActiveParticipantSetup();
    const sourceSetup = captureCurrentParticipantSetup();
    const nextSetup = mode === "copy"
      ? {
          ...sourceSetup,
          id: createAssessorParticipantId(),
          name: "",
        }
      : createDefaultParticipantSetup();
    setParticipantSetups((current) => [...current, nextSetup]);
    setActiveParticipantId(nextSetup.id);
    applyParticipantSetup(nextSetup);
    setActivePanel("participant");
  };

  const removeParticipantSetup = (id: string) => {
    // Пока идёт запуск, очередь разбирается по одному: убранный участник всё равно получил бы смену.
    if (isStarting) return;
    if (participantSetups.length <= 1) {
      const resetSetup = createDefaultParticipantSetup(id);
      setParticipantSetups([resetSetup]);
      setActiveParticipantId(resetSetup.id);
      applyParticipantSetup(resetSetup);
      return;
    }

    const savedCurrent = captureCurrentParticipantSetup();
    const withSavedCurrent = participantSetups.map((item) => (
      item.id === activeParticipantId ? savedCurrent : item
    ));
    const nextSetups = withSavedCurrent.filter((item) => item.id !== id);
    setParticipantSetups(nextSetups);

    if (id === activeParticipantId) {
      const nextActive = nextSetups[0];
      setActiveParticipantId(nextActive.id);
      applyParticipantSetup(nextActive);
    }
  };

  const markCompositionDirty = () => {
    setCompositionConfirmed(false);
    setChannelReviewDone(false);
  };

  const toggleCase = (id: string) => {
    markCompositionDirty();
    setSelectedCases(prev =>
      prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]
    );
  };

  const toggleChannelItem = (channelType: "email" | "messenger" | "video", id: string) => {
    markCompositionDirty();
    setSelectedChannelItemIds((current) => {
      const currentIds = current[channelType] || [];
      const nextIds = currentIds.includes(id)
        ? currentIds.filter((itemId) => itemId !== id)
        : [...currentIds, id];

      return { ...current, [channelType]: nextIds };
    });
  };

  const setAllChannelItems = (channelType: "email" | "messenger" | "video", ids: string[]) => {
    markCompositionDirty();
    setSelectedChannelItemIds((current) => ({ ...current, [channelType]: ids }));
  };

  // ── Quick start: запускает симуляцию в 1 клик с предустановленными настройками ──
  const quickStart = async (diff: AssessorDifficulty) => {
    if (!participantName.trim()) {
      setStartError("Введите ФИО участника");
      setWizardStep(1);
      setActivePanel("participant");
      return;
    }
    setDifficulty(diff);
    setIsTestMode(false);
    setSpeedMultiplier(1);
    setChannels({ ...DIFFICULTY_INFO[diff].channels });
    await handleStartInternal(diff, false, 1, { ...DIFFICULTY_INFO[diff].channels }, initialMetrics);
  };

  const buildLiveConfigPayload = (setup: AssessorParticipantConfig) => {
    const casesToUse = getCasesForSetup(setup);
    const baseTimeLimit =
      setup.difficulty === "hard"
        ? hardSimulationMinutes
        : Math.max(casesToUse.length * defaultTimePerCaseMinutes, minSimulationMinutes);
    const resolvedTimeLimit = Boolean(settings?.timeInfluenceEnabled)
      ? Math.max(5, Math.round(baseTimeLimit * TIME_PROFILE_RATIO[setup.difficulty]))
      : baseTimeLimit;
    const roleCard = SIMULATION_ROLE_CARDS.find((item) => item.id === setup.simulationRole);

    return {
      assessorName,
      participantName: setup.name.trim(),
      participantRole: roleCard?.participantRole || "Участник",
      difficulty: setup.difficulty,
      selectedCaseIds: casesToUse,
      manualSelection: setup.manualSelection,
      repeatCases: setup.repeatCases,
      debriefMode: (setup.debriefJoint ? "joint" : "solo") as "joint" | "solo",
      timeLimit: resolvedTimeLimit,
      isTestMode: setup.isTestMode,
      speedMultiplier: setup.isTestMode ? setup.speedMultiplier : 1,
      enabledChannels: setup.channels,
      selectedChannelItemIds: setup.selectedChannelItemIds,
      initialMetrics: setup.initialMetrics,
    };
  };

  const createLiveSessionForSetup = async (setup: AssessorParticipantConfig) => {
    const config = await createRemoteLiveSimulation(buildLiveConfigPayload(setup));
    return {
      participantName: config.participantName,
      liveSessionId: config.liveSessionId,
      accessCode: config.accessCode,
    };
  };

  // ── Основная логика запуска ──
  const handleStartInternal = async (
    diff: AssessorDifficulty,
    testMode: boolean,
    speed: number,
    channelOverride = channels,
    metricsOverride = initialMetrics,
  ) => {
    const currentSetup = {
      ...captureCurrentParticipantSetup(),
      difficulty: diff,
      scenarioConfirmed: true,
      compositionConfirmed: true,
      channelReviewDone: true,
      isTestMode: testMode,
      speedMultiplier: speed,
      channels: { ...channelOverride },
      initialMetrics: cloneMetrics(metricsOverride),
    };

    setStartError(null);
    setIsStarting(true);
    try {
      await primeAudioPlayback();
      resetLiveSimulation();
      const result = await createLiveSessionForSetup(currentSetup);
      markLaunched([currentSetup]);
      setLaunchResults([result]);
      setLiveSimulationRole("assessor-setup");
      // Список смен не ждём: без сети запрос стоит на паузе, а коды уже выданы.
      void liveSessionsQuery.refetch();
      setActivePanel("sessions");
    } catch (error) {
      console.error("Failed to create live session", error);
      setStartError("Не удалось запустить симуляцию. Проверьте соединение и попробуйте ещё раз.");
    } finally {
      setIsStarting(false);
    }
  };

  const handleStart = async () => {
    // ЗРД — отдельный поток: мастер запуска матча (сценарий, состав стола, миссии, лебеди, темп).
    if (simulationRole === "regional-deputy") {
      setZrdWizardOpen(true);
      return;
    }
    const savedActive = saveActiveParticipantSetup();
    const launchSetups = participantSetups
      .map((item) => (item.id === activeParticipantId ? savedActive : item))
      .filter(isSetupReadyToLaunch);

    if (launchSetups.length === 0) {
      setStartError("Подготовьте хотя бы одного участника: ФИО, режим оценки, состав и подтверждение каналов.");
      return;
    }

    setStartError(null);
    setIsStarting(true);
    const results: AssessorLaunchResult[] = [];
    const createdIds: string[] = [];
    const publishLaunchResults = (created: AssessorLaunchResult[]) => {
      const append = partialLaunch.current;
      setLaunchResults((current) => (append ? [...current, ...created] : created));
    };
    try {
      await primeAudioPlayback();
      resetLiveSimulation();
      for (const setup of launchSetups) {
        results.push(await createLiveSessionForSetup(setup));
        markLaunched([setup]);
        createdIds.push(setup.id);
      }
      publishLaunchResults(results);
      partialLaunch.current = false;
      setLiveSimulationRole("assessor-setup");
      // Список смен не ждём: без сети запрос стоит на паузе, а коды уже выданы.
      void liveSessionsQuery.refetch();
      setActivePanel("sessions");
    } catch (error) {
      console.error("Failed to create live sessions", error);
      const failed = "Не удалось запустить очередь симуляций. Проверьте соединение и попробуйте ещё раз.";
      const issued = [...(partialLaunch.current ? launchResults : []), ...results];
      if (results.length > 0) {
        // Созданные смены уходят из очереди, чтобы повтор не создал их второй раз.
        // Пока шёл запуск, очередь могли изменить: берётся нынешняя, а не та, что была при нажатии.
        const { setups, activeId } = latestQueue.current;
        const rest = setups.filter((item) => !createdIds.includes(item.id));
        if (rest.length === 0) rest.push(createDefaultParticipantSetup());
        setParticipantSetups(rest);
        if (createdIds.includes(activeId)) {
          setActiveParticipantId(rest[0].id);
          applyParticipantSetup(rest[0]);
        }
        publishLaunchResults(results);
        partialLaunch.current = true;
      }
      const codes = issued.map((item) => `${item.participantName} — ${item.accessCode}`).join(", ");
      setStartError(codes ? `${failed} Уже созданы: ${codes}. Они убраны из очереди, повтор создаст только остальных.` : failed);
      // Список смен не ждём: без сети запрос стоит на паузе, а коды нужны сразу.
      if (results.length > 0) void liveSessionsQuery.refetch();
    } finally {
      setIsStarting(false);
    }
  };

  const applyMetricPreset = (presetId: string) => {
    const preset = STORE_STATE_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    markCompositionDirty();
    setInitialMetrics(preset.metrics);
  };

  const observeLiveSession = async (liveSessionId: string) => {
    setObserveLoadingId(liveSessionId);
    setStartError(null);
    try {
      const session = await fetchRemoteLiveSimulation(liveSessionId);
      setLiveSimulationConfig(session.config);
      setLiveSimulationRole("assessor-monitor");
      navigate("/simulation");
    } catch (error) {
      console.error("Failed to open live session monitor", error);
      setStartError("Не удалось открыть наблюдение. Попробуйте обновить список и повторить.");
    } finally {
      setObserveLoadingId(null);
    }
  };

  const removeLiveSession = async (liveSessionId: string) => {
    setRemoveLoadingId(liveSessionId);
    setStartError(null);
    try {
      await apiRequest("DELETE", `/api/live-sessions/${liveSessionId}`);
      await liveSessionsQuery.refetch();
    } catch (error) {
      console.error("Failed to remove live session", error);
      setStartError("Не удалось удалить сессию. Попробуйте ещё раз.");
    } finally {
      setRemoveLoadingId(null);
    }
  };

  const visibleParticipantSetups = participantSetups.map((item) => (
    item.id === activeParticipantId ? captureCurrentParticipantSetup() : item
  ));
  const activeParticipantIndex = Math.max(
    0,
    visibleParticipantSetups.findIndex((item) => item.id === activeParticipantId),
  );
  const restoringQueue = useRef(Boolean(restoredQueue));
  useEffect(() => {
    // Первый проход после возврата: поля ещё пустые, черновик ими не переписываем.
    if (restoringQueue.current) {
      restoringQueue.current = false;
      return;
    }
    const waiting = visibleParticipantSetups.filter((item) => launched.current.get(item.id) !== item.name.trim());
    queueDraft.save(waiting.length === 0 ? null : {
      setups: waiting,
      activeId: waiting.some((item) => item.id === activeParticipantId) ? activeParticipantId : waiting[0].id,
    });
  });
  const activeParticipantLabel = participantName.trim() || `Участник ${activeParticipantIndex + 1}`;
  // имена, уже введённые на шаге 1 («Кто проходит оценку») — ЗРД-мастер выбирает из них, а не переспрашивает
  const knownParticipantNames = useMemo(() => {
    const names = [participantName, ...visibleParticipantSetups.map((p) => p.name)]
      .map((n) => n.trim())
      .filter(Boolean);
    return Array.from(new Set(names));
  }, [participantName, visibleParticipantSetups]);
  const isSetupReadyToLaunch = (setup: AssessorParticipantConfig) => getSetupValidation(setup).readyToLaunch;
  const readyParticipantSetups = visibleParticipantSetups.filter(isSetupReadyToLaunch);

  const activeCaseCount = manualSelection ? selectedCases.length : getAutoCases(difficulty).length;
  const selectedSimulationCard = SIMULATION_ROLE_CARDS.find((item) => item.id === simulationRole) || SIMULATION_ROLE_CARDS[0];
  const isParticipantSimulation = simulationRole === "participant";
  const updateMetric = <K extends keyof RealisticMetrics>(key: K, value: number) => {
    markCompositionDirty();
    const normalizedValue = key === "nps"
      ? Math.max(1, Math.min(5, Math.round((Number.isFinite(value) ? value : 3.3) * 100) / 100))
      : Number.isFinite(value) ? value : 0;
    setInitialMetrics((current) => ({ ...current, [key]: normalizedValue }));
  };

  // ── Status badge helper ──
  const getStatusLabel = (status: string) => {
    switch (status) {
      case "running": return { label: "Идёт", color: "text-[#00C853]" };
      case "completed": return { label: "Завершена", color: "text-[#4a9eff]" };
      case "waiting": return { label: "Ожидает", color: "text-[#FFB300]" };
      default: return { label: status, color: "text-[#8890a8]" };
    }
  };

  const channelInfo = [
    { key: "audio", label: "Аудиозвонки", icon: Phone, color: "#f68b1f" },
    { key: "email", label: "Корпоративная почта", icon: Mail, color: "#4a9eff" },
    { key: "messenger", label: "ТёрКограмм", icon: MessageSquare, color: "#00C853" },
    { key: "video", label: "Видеосообщения", icon: Video, color: "#a78bfa" },
  ] as const;
  const channelSignalGroups = [
    {
      key: "email" as const,
      title: "Письма",
      enabled: channels.email,
      color: "#4a9eff",
      items: EMAIL_CASES.map((item) => ({
        id: item.id,
        title: item.subject || item.id,
        subtitle: item.from || "Корпоративная почта",
      })),
    },
    {
      key: "messenger" as const,
      title: "Мессенджер",
      enabled: channels.messenger,
      color: "#00C853",
      items: MESSENGER_CASES.map((item) => ({
        id: item.id,
        title: item.senderName || item.id,
        subtitle: item.senderRole || "Сообщение",
      })),
    },
    {
      key: "video" as const,
      title: "Видео",
      enabled: channels.video,
      color: "#a78bfa",
      items: VIDEO_CASES.map((item) => ({
        id: item.id,
        title: item.title || item.id,
        subtitle: item.sender || "Видеообращение",
      })),
    },
  ];
  const selectedChannelSignalCount = channelSignalGroups.reduce((sum, group) => (
    sum + (group.enabled ? selectedChannelItemIds[group.key].length : 0)
  ), 0);

  const activeSetupValidation = getSetupValidation(captureCurrentParticipantSetup());
  const participantReady = activeSetupValidation.nameReady;
  const compositionReady = activeSetupValidation.compositionReady;
  const firstValidationIssue = activeSetupValidation.issues[0] || "Проверьте заполнение предыдущего шага.";
  const enabledChannelLabels = channelInfo
    .filter((item) => channels[item.key])
    .map((item) => item.label);
  const estimatedBaseTime =
    difficulty === "hard"
      ? hardSimulationMinutes
      : Math.max(activeCaseCount * defaultTimePerCaseMinutes, minSimulationMinutes);
  const estimatedTimeLimit = Boolean(settings?.timeInfluenceEnabled)
    ? Math.max(5, Math.round(estimatedBaseTime * TIME_PROFILE_RATIO[difficulty]))
    : estimatedBaseTime;
  const scenarioName =
    manualSelection
      ? "Экспертный"
      : difficulty === "easy"
        ? "Лёгкий"
        : difficulty === "hard"
          ? "Сложный"
          : "Стандартный";
  const reviewItems = [
    {
      title: "Участник и оценщик указаны",
      detail: participantReady ? `${participantName || "Участник"} · ${assessorName || "Оценщик"}` : "Заполните ФИО оценщика и участника.",
      done: participantReady,
    },
    {
      title: "Режим выбран",
      detail: scenarioConfirmed ? `${scenarioName}, ${estimatedTimeLimit} минут.` : "Выберите режим оценки.",
      done: activeSetupValidation.scenarioReady,
    },
    {
      title: "Состав оценки проверен",
      detail: compositionReady ? `${activeCaseCount} ситуаций, ${enabledChannelLabels.length} каналов.` : `Проверьте состав: ${firstValidationIssue}.`,
      done: compositionReady,
    },
    {
      title: "Каналы подтверждены",
      detail: compositionReady ? "Все включенные каналы содержат выбранные события." : "Выберите события для каждого включенного канала.",
      done: compositionReady,
    },
  ];
  const setupProgress = reviewItems.filter((item) => item.done).length;
  const completedSessionCount = monitorSessions.filter((item) => item.status === "completed").length
    + monitorZrdMatches.filter((item) => item.status === "completed").length;
  const activeZrdMatchCount = monitorZrdMatches.filter((item) => item.status !== "completed").length;

  const copyAccessCode = async (code: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = code;
        textarea.setAttribute("readonly", "true");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopiedAccessCode(code);
      window.setTimeout(() => {
        setCopiedAccessCode((current) => (current === code ? null : current));
      }, 1600);
    } catch {
      setCopiedAccessCode(null);
    }
  };

  const applyScenario = (nextDifficulty: AssessorDifficulty, manual = false) => {
    setDifficulty(nextDifficulty);
    setManualSelection(manual);
    setChannels({ ...DIFFICULTY_INFO[nextDifficulty].channels });
    setScenarioConfirmed(true);
    setCompositionConfirmed(false);
    setChannelReviewDone(false);
    setStartError(null);
    if (manual) {
      setSetupMode("expert");
    }
  };

  const chooseSetupMode = (nextMode: AssessorSetupMode) => {
    setSetupMode(nextMode);
    setCompositionConfirmed(false);
    setChannelReviewDone(false);
    setStartError(null);

    if (nextMode === "recommended") {
      setManualSelection(false);
      setShowAdvanced(false);
      setChannels({ ...DIFFICULTY_INFO[difficulty].channels });
      return;
    }

    setManualSelection(true);
    setShowAdvanced(true);
  };

  const openPanel = (panel: AssessorPanel) => {
    setActivePanel(panel);
  };

  const continueFromParticipant = () => {
    if (!participantReady) {
      setStartError("Заполните ФИО оценщика и участника");
      return;
    }
    setStartError(null);
    setWizardStep(2);
    setActivePanel("scenario");
  };

  const continueFromScenario = () => {
    if (!participantReady) {
      setActivePanel("participant");
      setStartError("Заполните ФИО оценщика и участника");
      return;
    }
    if (!activeSetupValidation.scenarioReady) {
      setStartError("Выберите режим оценки");
      return;
    }
    setStartError(null);
    setWizardStep(3);
    setActivePanel("composition");
  };

  const continueFromComposition = () => {
    if (!compositionReady) {
      setStartError(`Проверьте состав: ${firstValidationIssue}`);
      return;
    }
    setCompositionConfirmed(true);
    setStartError(null);
    setActivePanel("review");
  };

  const confirmChannels = () => {
    if (!compositionReady) {
      setStartError(`Проверьте состав: ${firstValidationIssue}`);
      setActivePanel("composition");
      return;
    }
    setChannelReviewDone(true);
    setStartError(null);
  };

  const validateCurrentSetup = () => {
    const validation = getSetupValidation(captureCurrentParticipantSetup());
    if (!validation.nameReady) {
      setStartError("Заполните ФИО оценщика и участника.");
      setActivePanel("participant");
      return;
    }
    if (!validation.scenarioReady) {
      setStartError("Выберите режим оценки.");
      setActivePanel("scenario");
      return;
    }
    if (!validation.compositionReady) {
      setStartError(`Проверьте состав: ${validation.issues[0] || "заполнены не все обязательные параметры"}.`);
      setActivePanel("composition");
      return;
    }

    setCompositionConfirmed(true);
    setChannelReviewDone(true);
    setStartError(null);
    saveActiveParticipantSetup();
    setActivePanel("review");
  };

  const toggleManualCases = (value: boolean) => {
    setManualSelection(value);
    setCompositionConfirmed(false);
    setChannelReviewDone(false);
    if (value) {
      setShowAdvanced(true);
      setSetupMode("expert");
    }
  };

  const toggleChannel = (key: keyof AssessorChannels) => {
    markCompositionDirty();
    setChannels((current) => ({ ...current, [key]: !current[key] }));
  };

  return {
    toggleManualCases,
    toggleChannel,
    navigate,
    settings,
    easyCount,
    mediumCount,
    hardCount,
    hardSimulationMinutes,
    defaultTimePerCaseMinutes,
    minSimulationMinutes,
    wizardStep,
    setWizardStep,
    zrdWizardOpen,
    setZrdWizardOpen,
    releaseHistoryOpen,
    setReleaseHistoryOpen,
    assessorName,
    setAssessorName,
    participantName,
    setParticipantName,
    participantSetups,
    setParticipantSetups,
    activeParticipantId,
    setActiveParticipantId,
    simulationRole,
    setSimulationRole,
    difficulty,
    setDifficulty,
    showAdvanced,
    setShowAdvanced,
    manualSelection,
    setManualSelection,
    repeatCases,
    setRepeatCases,
    debriefJoint,
    setDebriefJoint,
    selectedCases,
    setSelectedCases,
    isTestMode,
    setIsTestMode,
    speedMultiplier,
    setSpeedMultiplier,
    channels,
    setChannels,
    selectedChannelItemIds,
    setSelectedChannelItemIds,
    initialMetrics,
    setInitialMetrics,
    isStarting,
    setIsStarting,
    startError,
    setStartError,
    observeLoadingId,
    setObserveLoadingId,
    removeLoadingId,
    setRemoveLoadingId,
    copiedAccessCode,
    setCopiedAccessCode,
    launchResults,
    setLaunchResults,
    showWiki,
    setShowWiki,
    wikiProcessOpen,
    setWikiProcessOpen,
    adminAccessOpen,
    setAdminAccessOpen,
    adminPassword,
    setAdminPassword,
    adminAccessError,
    setAdminAccessError,
    adminAccessLoading,
    setAdminAccessLoading,
    activePanel,
    setActivePanel,
    setupMode,
    setSetupMode,
    scenarioConfirmed,
    setScenarioConfirmed,
    compositionConfirmed,
    setCompositionConfirmed,
    channelReviewDone,
    setChannelReviewDone,
    getAutoCases,
    getCasesForSetup,
    getSetupValidation,
    liveSessionsQuery,
    zrdMatchesQuery,
    zrdObserveMatchId,
    setZrdObserveMatchId,
    staffPrincipalQuery,
    handleLogout,
    handleAdminAccess,
    handleAdminElevation,
    monitorSessions,
    monitorZrdMatches,
    captureCurrentParticipantSetup,
    applyParticipantSetup,
    saveActiveParticipantSetup,
    switchParticipantSetup,
    addParticipantSetup,
    removeParticipantSetup,
    markCompositionDirty,
    toggleCase,
    toggleChannelItem,
    setAllChannelItems,
    quickStart,
    buildLiveConfigPayload,
    createLiveSessionForSetup,
    handleStartInternal,
    handleStart,
    applyMetricPreset,
    observeLiveSession,
    removeLiveSession,
    visibleParticipantSetups,
    activeParticipantIndex,
    activeParticipantLabel,
    knownParticipantNames,
    isSetupReadyToLaunch,
    readyParticipantSetups,
    activeCaseCount,
    selectedSimulationCard,
    isParticipantSimulation,
    updateMetric,
    getStatusLabel,
    channelInfo,
    channelSignalGroups,
    selectedChannelSignalCount,
    activeSetupValidation,
    participantReady,
    compositionReady,
    firstValidationIssue,
    enabledChannelLabels,
    estimatedBaseTime,
    estimatedTimeLimit,
    scenarioName,
    reviewItems,
    setupProgress,
    completedSessionCount,
    activeZrdMatchCount,
    copyAccessCode,
    applyScenario,
    chooseSetupMode,
    openPanel,
    continueFromParticipant,
    continueFromScenario,
    continueFromComposition,
    confirmChannels,
    validateCurrentSetup,
  };
}

export type AssessorWorkspaceState = ReturnType<typeof useAssessorWorkspace>;
