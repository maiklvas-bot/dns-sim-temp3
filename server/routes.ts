import path from "path";
import fs from "fs";
import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { z } from "zod";
import { accumulateCompetencyTotals } from "@shared/simulation-scoring";
import { validateCase, shouldBlockCaseSave } from "@shared/case-validation";
import { storeSceneFlag } from "./feature-flags";
import { WIKI_NOTE_REQUIRED_FIELDS, type DecideRequest } from "@shared/simulation-content";
import { canContinueDebrief } from "@shared/debrief";
import { debriefStorage } from "./debrief-storage";
import { buildWorkbookBuffer } from "./excel-export";
import { requireExportAccess } from "./export-access";
import { generatePdfBuffer } from "./pdf-export";
import { contentStorage } from "./content-storage";
import { toParticipantContent } from "./participant-content";
import type { EditableEmailCase, EditableMessengerCase, EditableSimCase, EditableVideoCase } from "./content-storage";
import { liveSessionService, normalizeLiveAccessCode } from "./live-session-service";
import { sessionStorage } from "./session-storage";
import {
  buildScoringSnapshot,
  decisionsFromAnswers,
  parseScoringSnapshot,
  resolveDecision,
  scoreDecisions,
  type DecisionRef,
  type ScoringSnapshot,
} from "./session-scoring";
import { buildTaskReport } from "./task-report";
import { SCORING_RULE, taskKey, type ShiftEnd, type TaskReport } from "@shared/skipped-tasks";
import type { SessionResult, SimulationSession } from "@shared/schema";
import { decide } from "./decide";
import {
  createSimulationSessionToken,
  hashSimulationSessionToken,
  requireSimulationAccess,
  SIMULATION_TOKEN_HEADER,
  toPublicSimulationSession,
  verifySimulationSessionToken,
} from "./simulation-session-access";
import { staffStorage } from "./staff-storage";
import { zrdStorage } from "./zrd-storage";
import { zrdService } from "./zrd-service";
import { zrdMatchService } from "./zrd-match-service";
import { zrdManualStorage } from "./zrd-manual-storage";
import type { TurnIntent, Difficulty } from "@shared/zrd/types";
import type { SeatIntent as ZrdSeatIntent } from "@shared/zrd/match-types";
import { auditStorage, type AuditRecordInput } from "./audit-storage";
import { requireAdmin, requireStaff, saveMediaUpload } from "./route-utils";
import {
  adminRateLimiter,
  apiRateLimiter,
  clearFailedAttempts,
  heavyOperationRateLimiter,
  liveJoinRateLimiter,
  rememberAcceptedCode,
  sessionCreateRateLimiter,
  loginFailedAttemptLimiter,
  loginRateLimiter,
  recordFailedLogin,
} from "./middleware/rate-limiter";
import {
  FeedbackMailNotConfiguredError, isFeedbackMailConfigured, sendFeedbackMail, verifyFeedbackTransport,
  sendContactParticipantMail, sendResultsMail, sendTrainingScheduleMail,
} from "./mail";
import { generateCsrfToken, getCsrfToken } from "./middleware/csrf";
import { internalApiError } from "./middleware/error-handler";
import {
  addSessionAnswerSchema,
  addSessionMetricsSchema,
  auditLogsQuerySchema,
  adminCaseReorderSchema,
  adminSettingsSchema,
  createLiveSessionSchema,
  taskEventsSchema,
  createSimulationSessionSchema,
  createZrdSessionSchema,
  decideSchema,
  zrdIntentSchema,
  createZrdMatchSchema,
  joinZrdMatchSchema,
  zrdMatchAttachSchema,
  zrdMatchSeatQuerySchema,
  zrdMatchIntentSchema,
  zrdMatchSwanSchema,
  zrdMatchPauseSchema,
  zrdMatchMascotSchema,
  zrdMatchRrsSchema,
  zrdManualSectionParamSchema,
  zrdManualNoteBodySchema,
  editableChatSchema,
  editableEmailCaseSchema,
  editableMessengerCaseSchema,
  editableSimCaseSchema,
  wikiNoteSchema,
  createDebriefSchema,
  debriefExplanationSchema,
  debriefMessageSchema,
  debriefCompleteSchema,
  editableVideoCaseSchema,
  excelExportSchema,
  feedbackBodySchema,
  contactParticipantMailSchema,
  sendResultsMailSchema,
  scheduleTrainingMailSchema,
  joinLiveSessionSchema,
  listResultsQuerySchema,
  liveRecoverSessionParamSchema,
  liveSessionAccessQuerySchema,
  liveSessionIdParamSchema,
  mediaUploadSchema,
  patchSessionSchema,
  pdfExportSchema,
  sessionIdParamSchema,
  staffElevationBodySchema,
  staffLoginBodySchema,
  stringIdParamSchema,
  studentSyncSchema,
  upsertSessionResultSchema,
  validateBody,
  MAX_SESSION_DECISIONS,
  validateParams,
  validateQuery,
} from "./middleware/validation";

function getSingleParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] || "";
  }

  return value || "";
}

function getPdfFilenamePart(value: string): string {
  const normalized = value
    .normalize("NFKC")
    .replace(/[\x00-\x1F<>:"/\\|?*]+/g, " ")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 80);

  return normalized || "participant";
}

function parseStoredJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value) {
    return fallback;
  }

  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function recordAudit(req: Request, input: AuditRecordInput) {
  try {
    return auditStorage.record(req, input);
  } catch (error) {
    console.error("Failed to persist audit event", error);
    return null;
  }
}

function getCaseSnapshot(id: string) {
  return contentStorage.getPublicContent(true).cases.find((item) => item.id === id) || null;
}

function getEmailSnapshot(id: string) {
  return contentStorage.getPublicContent(true).emailCases.find((item) => item.id === id) || null;
}

function getMessengerSnapshot(id: string) {
  return contentStorage.getPublicContent(true).messengerCases.find((item) => item.id === id) || null;
}

function getVideoSnapshot(id: string) {
  return contentStorage.getPublicContent(true).videoCases.find((item) => item.id === id) || null;
}

function getChatSnapshot(id: string) {
  return contentStorage.getPublicContent(true).messengerChats.find((item) => item.id === id) || null;
}

function getChannelEntitySnapshot(id: string) {
  const content = contentStorage.getPublicContent(true);
  const email = content.emailCases.find((item) => item.id === id);
  if (email) return { entityType: "email" as const, value: email };
  const messenger = content.messengerCases.find((item) => item.id === id);
  if (messenger) return { entityType: "messenger" as const, value: messenger };
  const video = content.videoCases.find((item) => item.id === id);
  if (video) return { entityType: "video" as const, value: video };
  return { entityType: "channel-item" as const, value: null };
}

function clampNumber(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function asyncHandler(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

function buildRecoveredLiveSnapshot(sessionDetails: NonNullable<ReturnType<typeof sessionStorage.getSessionDetails>>) {
  const { session, answers, metrics } = sessionDetails;
  const selectedCaseIds = parseStoredJson<string[]>(session.selectedCaseIdsJson, []);
  const enabledChannels = parseStoredJson(session.enabledChannelsJson, {
    audio: true,
    email: true,
    messenger: true,
    video: true,
  });
  const lastMetric = metrics[metrics.length - 1];
  const metricState = lastMetric
    ? {
        customersInStore: Number(lastMetric.queue || 0),
        avgCheck: 0,
        conversion: Number(lastMetric.conversion || 0),
        nps: 3.3,
        pickupSpeed: Math.round(clampNumber((100 - Number(lastMetric.deliveryStatus || 0)) / 3, 5, 45)),
        warehouseLoad: 0,
        teamMorale: Math.round((Number(lastMetric.morale || 0) / 10) * 10) / 10,
        dailyRevenue: Number(lastMetric.revenueImpact || 0),
      }
    : {
        customersInStore: 0,
        avgCheck: 0,
        conversion: 0,
        nps: 3.3,
        pickupSpeed: 0,
        warehouseLoad: 0,
        teamMorale: 7,
        dailyRevenue: 0,
      };

  const startedAtMs = new Date(session.startedAt).getTime();
  const lastAnswerMs = answers.reduce((latest, answer) => {
    const value = new Date(answer.timestamp).getTime();
    return Number.isFinite(value) ? Math.max(latest, value) : latest;
  }, startedAtMs);
  const timeLimitSeconds = Math.max(Number(session.timeLimit || 60) * 60, 60);
  const elapsedSeconds = clampNumber(Math.round((lastAnswerMs - startedAtMs) / 1000), 0, timeLimitSeconds - 1);
  const answeredMainCycles = new Set(
    answers
      .filter((answer) => answer.sourceType === "main_case")
      .map((answer) => `${answer.contentId}:${answer.cycle}`),
  );
  const content = contentStorage.getPublicContent(true);
  const selectedCases = selectedCaseIds
    .map((caseId) => content.cases.find((caseItem) => caseItem.id === caseId))
    .filter((caseItem): caseItem is NonNullable<typeof caseItem> => Boolean(caseItem));
  let queuePointer = 0;
  const caseQueue = selectedCases.flatMap((caseItem) => {
    const caseStartPointer = queuePointer;
    const cycles = caseItem.cycles.length > 0 ? caseItem.cycles : [{ cycle: 1 }];
    queuePointer += Math.max(1, cycles.length);

    return cycles
      .filter((cycle) => !answeredMainCycles.has(`${caseItem.id}:${cycle.cycle}`))
      .map((cycle) => caseStartPointer + Math.max(0, cycle.cycle - 1));
  });
  let competencyTotals: Record<string, { total: number; count: number }> = {};
  const decisions = answers.map((answer) => {
    const details = (answer.details || {}) as Record<string, any>;
    const rawEffects = (answer.rawEffects || {}) as Record<string, any>;
    const competencyScores = (answer.competencyScores || {}) as Record<string, any>;
    const score = Number(answer.score || 0);
    competencyTotals = accumulateCompetencyTotals(
      competencyTotals,
      competencyScores,
      answer.contentId,
      answer.sourceType,
      score,
      content.settings,
    );

    return {
      caseId: answer.contentId,
      sourceType: answer.sourceType,
      caseTitle: answer.caseTitle,
      cycle: answer.cycle,
      optionLevel: answer.optionLevel,
      optionText: answer.optionText,
      score,
      baseScore: Number(details.baseScore ?? score),
      timerPenalty: Number(details.timerPenalty || 0),
      timer: details.timer || null,
      responsibility: String(details.responsibility || ""),
      zoneLabel: String(details.zoneLabel || ""),
      taskType: String(details.channelLabel || answer.sourceType),
      rawEffects,
      consequences: [],
      competencyScores,
      timestamp: answer.timestamp,
      simTime: answer.simTime,
    };
  });
  const answeredEmailIds = answers.filter((answer) => answer.sourceType === "email").map((answer) => answer.contentId);
  const answeredMessengerIds = answers.filter((answer) => answer.sourceType === "messenger").map((answer) => answer.contentId);
  const answeredVideoIds = answers.filter((answer) => answer.sourceType === "video").map((answer) => answer.contentId);

  return {
    liveSessionId: "",
    updatedAt: Date.now(),
    state: {
      participantName: session.participantName,
      assessorName: session.evaluatorName,
      sessionId: session.id,
      difficulty: session.difficulty,
      selectedCaseIds,
      // В деталях сессии снимка нет — он не уходит наружу, читаем строку сессии.
      selectedChannelItemIds: parseScoringSnapshot(sessionStorage.getSimulationSession(session.id)?.scoringSnapshotJson)
        ?.selectedChannelItemIds,
      manualSelection: Boolean(session.manualSelection),
      repeatCases: false,
      timeLimit: Number(session.timeLimit || 60),
      isTestMode: Boolean(session.isTestMode),
      speedMultiplier: Number(session.speedMultiplier || 1),
      enabledChannels,
      startingMetrics: metricState,
      isRunning: true,
      isPaused: false,
      isCompleted: false,
      timeRemaining: Math.max(1, timeLimitSeconds - elapsedSeconds),
      simDateTime: answers[answers.length - 1]?.simTime || "09:00",
      elapsedSeconds,
      pauseStartedAt: null,
      caseQueue,
      nextSignalAt: Math.min(timeLimitSeconds - 1, elapsedSeconds + 5),
      activeSignals: [],
      currentSignalId: null,
      toasts: [],
      actionPanelSource: null,
      actionPanelContentId: null,
      metrics: metricState,
      decisions,
      competencyTotals,
      showConsequence: false,
      lastConsequences: [],
      lastOptionText: "",
      journalOpen: false,
      arrivedEmailIds: answeredEmailIds,
      answeredEmailIds,
      openedEmailIds: answeredEmailIds,
      arrivedMessengerIds: answeredMessengerIds,
      answeredMessengerIds,
      openedMessengerIds: answeredMessengerIds,
      arrivedVideoIds: answeredVideoIds,
      answeredVideoIds,
      openedVideoIds: answeredVideoIds,
      emailSignalMeta: {},
      messengerSignalMeta: {},
      videoSignalMeta: {},
      pauses: [],
    },
  };
}

/** Поля итога, посчитанные сервером, в том виде, в каком они лежат в session_results. */
function toResultScoreColumns(score: ReturnType<typeof scoreDecisions>) {
  return {
    totalScore: score.totalScore,
    averageScore: score.averageScore,
    competencyAveragesJson: JSON.stringify(score.competencyAverages),
    scoreSource: score.unmatched > 0 ? "unverified" : "server",
  };
}

/**
 * Итог по снимку. У правила 2 к решениям добавляются нули за игнорированные задачи —
 * для этого нужно знать, чем кончилась смена.
 */
function scoreSession(sessionId: number, snapshot: ScoringSnapshot, refs: DecisionRef[], end: ShiftEnd) {
  if (snapshot.scoringRule !== SCORING_RULE) {
    return toResultScoreColumns(scoreDecisions(snapshot, refs));
  }
  const { report, ignored } = buildTaskReport(
    snapshot,
    sessionStorage.getSimulationSession(sessionId)!,
    sessionStorage.getSessionAnswers(sessionId),
    sessionStorage.getTaskEvents(sessionId),
    end,
  );
  return {
    ...toResultScoreColumns(scoreDecisions(snapshot, refs, ignored)),
    scoringRule: SCORING_RULE,
    taskReportJson: JSON.stringify(report),
    shiftEndJson: JSON.stringify(end),
  };
}

const MAX_CALLS_PER_SHIFT = 200;

/** Конец смены, уже записанный вместе с итогом. */
function storedShiftEnd(result: { shiftEndJson?: string | null } | undefined): ShiftEnd | null {
  return result?.shiftEndJson ? JSON.parse(result.shiftEndJson) as ShiftEnd : null;
}

/** Участнику из разбора задач — только число и баллы: ни названий, ни состояний. */
function toParticipantResult(result: SessionResult) {
  const { taskReportJson, shiftEndJson: _shiftEndJson, ...rest } = result;
  const report = taskReportJson ? JSON.parse(taskReportJson) as TaskReport : null;
  return { ...rest, skipped: report ? { count: report.ignoredCount, possibleGain: report.possibleGain } : null };
}

/** Пересчитать по ответам результат, присланный без списка решений раньше последнего ответа. */
function refreshResultFromAnswers(sessionId: number, snapshot: ScoringSnapshot) {
  if (!snapshot.resultFromAnswers) return;
  const answers = sessionStorage.getSessionAnswers(sessionId);
  const end = storedShiftEnd(sessionStorage.getSessionResult(sessionId));
  // Итога правила 2 ещё нет — пересчитывать нечего: его посчитает приём результата.
  if (snapshot.scoringRule === SCORING_RULE && !end) return;
  const { scoringRule: _rule, shiftEndJson: _end, ...scores } = scoreSession(
    sessionId, snapshot, decisionsFromAnswers(answers), end as ShiftEnd,
  ) as ReturnType<typeof scoreSession> & { scoringRule?: number; shiftEndJson?: string };
  sessionStorage.updateSessionResultScores(sessionId, scores);
}

export async function registerRoutes(
  httpServer: Server,
  app: Express,
): Promise<Server> {
  liveSessionService.attach(httpServer);
  const requireSessionAccess = requireSimulationAccess(sessionStorage);
  const requireAuthorizedExport = requireExportAccess(sessionStorage);

  // Ответ один для всех: полный контент сотрудник берёт из /api/staff/content.
  app.get("/api/simulation-content", (_req, res) => {
    res.json({ ...toParticipantContent(contentStorage.getPublicContent(false)), storeScene: storeSceneFlag() });
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "dns-simcenter",
      timestamp: new Date().toISOString(),
      uptime: Math.round(process.uptime()),
      environment: process.env.NODE_ENV || "development",
    });
  });

  app.post(
    "/api/staff/login",
    loginFailedAttemptLimiter,
    loginRateLimiter,
    validateBody(staffLoginBodySchema),
    asyncHandler(async (req, res) => {
      const body = req.validatedBody as { role?: "admin" | "evaluator"; username: string; password: string };
      const principal = await staffStorage.authenticate(body);
      if (!principal) {
        recordFailedLogin(req);
        recordAudit(req, {
          area: "security",
          action: "login_failed",
          outcome: "failure",
          actor: {
            username: body.username,
            displayName: body.username,
            role: body.role || null,
          },
          entityType: "staff-session",
          entityId: body.username,
          summary: `Неудачная попытка входа: ${body.username}`,
          metadata: {
            requestedRole: body.role || null,
            passwordProvided: body.password.length > 0,
          },
        });
        res.status(401).json({ message: "Неверный логин или пароль" });
        return;
      }

      clearFailedAttempts(req);
      const csrfToken = generateCsrfToken();
      req.session.staff = principal;
      req.session.csrfToken = csrfToken;
      recordAudit(req, {
        area: "security",
        action: "login_success",
        actor: principal,
        entityType: "staff-session",
        entityId: principal.id,
        summary: `Вход выполнен: ${principal.displayName}`,
        metadata: {
          requestedRole: body.role || principal.role,
          passwordProvided: body.password.length > 0,
        },
      });
      res.json({ ...principal, csrfToken });
    }),
  );

  app.post("/api/staff/logout", (req, res) => {
    const actor = req.session.staff || null;
    recordAudit(req, {
      area: "security",
      action: "logout",
      actor,
      entityType: "staff-session",
      entityId: actor?.id || null,
      summary: actor ? `Выход из системы: ${actor.displayName}` : "Выход из анонимной сессии",
    });
    req.session.destroy(() => {
      res.json({ ok: true });
    });
  });

  app.post(
    "/api/staff/elevate",
    requireStaff,
    loginFailedAttemptLimiter,
    loginRateLimiter,
    validateBody(staffElevationBodySchema),
    asyncHandler(async (req, res) => {
      const evaluatorActor = req.session.staff || null;
      // Подтверждение администратора доступно из сессии оценщика (повышение роли) ИЛИ
      // из админ-сессии (повторное подтверждение пароля после истечения грейс-периода).
      // В обоих случаях требуется верный пароль администратора (ниже).
      const sessionRole = req.session.staff?.role;
      if (sessionRole !== "evaluator" && sessionRole !== "admin") {
        recordAudit(req, {
          area: "security",
          action: "role_elevation_denied",
          outcome: "failure",
          actor: evaluatorActor,
          entityType: "staff-session",
          entityId: evaluatorActor?.id || null,
          summary: "Отклонена попытка перехода в меню администратора",
        });
        res.status(403).json({
          message: "Подтверждение администратора доступно только авторизованному персоналу.",
          code: "STAFF_REQUIRED",
        });
        return;
      }

      const body = req.validatedBody as { password: string };
      const principal = await staffStorage.authenticateAdminByPassword(body.password);
      if (!principal) {
        recordFailedLogin(req);
        recordAudit(req, {
          area: "security",
          action: "role_elevation_failed",
          outcome: "failure",
          actor: evaluatorActor,
          entityType: "staff-session",
          entityId: evaluatorActor?.id || null,
          summary: "Неверный пароль при переходе оценщика в меню администратора",
          metadata: { passwordProvided: body.password.length > 0 },
        });
        res.status(401).json({ message: "Неверный пароль администратора." });
        return;
      }

      clearFailedAttempts(req);
      await new Promise<void>((resolve, reject) => {
        req.session.regenerate((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });

      const csrfToken = generateCsrfToken();
      req.session.staff = principal;
      req.session.csrfToken = csrfToken;
      recordAudit(req, {
        area: "security",
        action: "role_elevation_success",
        actor: evaluatorActor,
        entityType: "staff-session",
        entityId: evaluatorActor?.id || null,
        summary: `Оценщик ${evaluatorActor?.displayName || ""} перешел в меню администратора`,
        before: evaluatorActor,
        after: principal,
        metadata: { passwordProvided: body.password.length > 0 },
      });
      res.json({ ...principal, csrfToken });
    }),
  );

  app.get("/api/staff/me", (req, res) => {
    if (!req.session.staff) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    res.json({ ...req.session.staff, csrfToken: getCsrfToken(req) });
  });

  // Обратная связь разработчику: письмо двум скрытым получателям (адреса в env/коде, в UI не видны).
  app.post(
    "/api/feedback",
    apiRateLimiter,
    validateBody(feedbackBodySchema),
    asyncHandler(async (req, res) => {
      const body = req.validatedBody as z.infer<typeof feedbackBodySchema>;
      const actor = req.session.staff || null;
      try {
        const { recipients } = await sendFeedbackMail({
          category: body.category,
          message: body.message,
          contact: body.contact,
          meta: {
            role: actor?.role ?? null,
            url: body.url ?? null,
            userAgent: req.get("user-agent") ?? null,
          },
        });
        recordAudit(req, {
          area: "system",
          action: "feedback_sent",
          outcome: "success",
          actor,
          entityType: "feedback",
          entityId: null,
          summary: `Отправлена обратная связь: ${body.category}`,
          metadata: { recipients: recipients.length, hasContact: Boolean(body.contact) },
        });
        res.json({ ok: true });
      } catch (error) {
        if (error instanceof FeedbackMailNotConfiguredError) {
          recordAudit(req, {
            area: "system",
            action: "feedback_not_configured",
            outcome: "failure",
            actor,
            entityType: "feedback",
            entityId: null,
            summary: "Попытка отправки ОС: почта не настроена",
          });
          res.status(503).json({ message: "Отправка обратной связи пока не настроена. Сообщите администратору.", code: "MAIL_NOT_CONFIGURED" });
          return;
        }
        console.error("Feedback mail failed:", error);
        recordAudit(req, {
          area: "system",
          action: "feedback_failed",
          outcome: "failure",
          actor,
          entityType: "feedback",
          entityId: null,
          summary: "Не удалось отправить обратную связь (ошибка SMTP)",
        });
        res.status(502).json({ message: "Не удалось отправить сообщение. Попробуйте позже.", code: "MAIL_SEND_FAILED" });
      }
    }),
  );

  // Диагностика почты (только админ): проверка соединения с Exchange/SMTP без отправки письма.
  app.get(
    "/api/feedback/diagnostics",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const configured = isFeedbackMailConfigured();
      if (!configured) {
        res.json({ configured: false, ok: false, error: "SMTP/Exchange не настроен (нет FEEDBACK_SMTP_HOST + FEEDBACK_FROM)." });
        return;
      }
      const result = await verifyFeedbackTransport();
      res.json({ configured: true, ...result });
    }),
  );

  app.post("/api/sessions", sessionCreateRateLimiter, validateBody(createSimulationSessionSchema), (req, res, next) => {
    try {
      const body = req.validatedBody as z.infer<typeof createSimulationSessionSchema>;
      // Старая вкладка не умеет отправлять решения через /decide.
      if (body.protocol !== 2) {
        res.status(426).json({ message: "Обновите страницу", code: "CLIENT_OUTDATED" });
        return;
      }
      // Участник открывает смену по коду оценщика; сотрудник может и без кода.
      const live = body.live
        ? liveSessionService.getSessionByAccessCode(normalizeLiveAccessCode(body.live.accessCode))
        : null;
      if (body.live && live?.config.liveSessionId !== body.live.liveSessionId) {
        res.status(403).json({ message: "Код не подходит. Введите код от оценщика.", code: "LIVE_CODE_INVALID" });
        return;
      }
      const staff = req.session.staff;
      if (!live && !staff) {
        res.status(403).json({ message: "Начать смену можно по коду оценщика.", code: "LIVE_CODE_REQUIRED" });
        return;
      }

      const sessionToken = createSimulationSessionToken();
      const participantTokenHash = hashSimulationSessionToken(sessionToken);

      // Один код — одна смена: повторный запрос возвращает её же с новым токеном.
      // Между проверкой и привязкой нет await, два запроса не заведут две смены.
      const boundId = live ? liveSessionService.getRuntimeSessionId(live.config.liveSessionId) : null;
      const bound = boundId != null ? sessionStorage.getSimulationSession(boundId) : null;
      if (bound) {
        const reissued = sessionStorage.updateSimulationSession(bound.id, { participantTokenHash });
        const publicSession = toPublicSimulationSession(reissued);
        recordAudit(req, {
          area: "simulation",
          action: "simulation_session_resumed",
          entityType: "simulation-session",
          entityId: bound.id,
          summary: `Выдан новый токен смены участника ${bound.participantName}`,
          after: publicSession,
        });
        res.json({ ...publicSession, sessionToken });
        return;
      }

      // По коду состав и условия смены задаёт оценщик, а не тело запроса.
      const config = live?.config;
      const setup = config
        ? {
            participantName: config.participantName,
            participantExternalId: null,
            participantEmail: config.participantEmail || body.participantEmail,
            assessorName: config.assessorName,
            difficulty: config.difficulty,
            selectedCaseIds: config.selectedCaseIds,
            selectedChannelItemIds: config.selectedChannelItemIds,
            enabledChannels: config.enabledChannels,
            manualSelection: config.manualSelection,
            timeLimit: config.timeLimit,
            isTestMode: config.isTestMode,
            speedMultiplier: config.speedMultiplier,
            technicalStatus: "in_progress",
          }
        : body;
      const evaluator = config ? undefined : staff;
      const participant = sessionStorage.createOrFindParticipant(
        setup.participantName || "Участник",
        setup.participantExternalId || null,
      );
      const scoringSnapshot = buildScoringSnapshot(
        contentStorage.getPublicContent(true),
        setup.difficulty || "medium",
        setup.selectedCaseIds || [],
        { enabledChannels: setup.enabledChannels, selectedChannelItemIds: setup.selectedChannelItemIds },
      );
      const session = sessionStorage.createSimulationSession({
        participantId: participant?.id || null,
        participantTokenHash,
        participantName: setup.participantName || participant?.fullName || "Участник",
        participantEmail: setup.participantEmail || null,
        evaluatorAccountId: evaluator?.role === "evaluator" ? evaluator.id : null,
        evaluatorName: setup.assessorName || evaluator?.displayName || "",
        difficulty: setup.difficulty || "medium",
        selectedCaseIdsJson: JSON.stringify(setup.selectedCaseIds || []),
        enabledChannelsJson: JSON.stringify(setup.enabledChannels || {}),
        manualSelection: Boolean(setup.manualSelection),
        timeLimit: setup.timeLimit || 240,
        isTestMode: Boolean(setup.isTestMode),
        speedMultiplier: setup.speedMultiplier || 1,
        startedAt: body.startedAt || new Date().toISOString(),
        completedAt: null,
        technicalStatus: setup.technicalStatus || "in_progress",
        scoringSnapshotJson: JSON.stringify(scoringSnapshot),
      });
      if (live) {
        liveSessionService.bindRuntimeSession(live.config.liveSessionId, session.id);
      }

      const publicSession = toPublicSimulationSession(session);
      recordAudit(req, {
        area: req.session.staff?.role === "admin" ? "admin" : "evaluator",
        action: "simulation_session_created",
        entityType: "simulation-session",
        entityId: session.id,
        summary: `Создана симуляция для участника ${session.participantName}`,
        after: publicSession,
      });
      res.json({ ...publicSession, sessionToken });
    } catch (error) {
      next(internalApiError(
        "SIMULATION_SESSION_CREATE_FAILED",
        "Не удалось создать сессию симуляции.",
        error,
      ));
    }
  });

  app.get(
    "/api/sessions/:id",
    validateParams(sessionIdParamSchema),
    requireSessionAccess,
    (req, res) => {
      res.json(toPublicSimulationSession(req.simulationSession!));
    },
  );

  // ── Симуляция ЗРД (Фаза 3): solo против AI, серверно-авторитетно ──────────
  // Доступ к партии: персонал (создание/наблюдение) ИЛИ игрок по токену (x-zrd-token).
  function requireZrdAccess(req: Request, res: Response, next: NextFunction) {
    const id = Number(getSingleParam(req.params.id));
    const session = zrdStorage.getSession(id);
    if (!session) {
      return res.status(404).json({ message: "Сессия не найдена", code: "ZRD_SESSION_NOT_FOUND" });
    }
    const isStaff = Boolean(req.session.staff);
    const token = req.header("x-zrd-token") || "";
    const tokenOk = Boolean(token) && Boolean(session.participantTokenHash)
      && hashSimulationSessionToken(token) === session.participantTokenHash;
    if (!isStaff && !tokenOk) {
      return res.status(403).json({ message: "Нет доступа к сессии", code: "ZRD_ACCESS_DENIED" });
    }
    next();
  }

  app.post("/api/zrd/sessions", requireStaff, validateBody(createZrdSessionSchema), (req, res, next) => {
    try {
      const body = req.validatedBody as z.infer<typeof createZrdSessionSchema>;
      const staff = req.session.staff;
      const game = zrdService.createGame({
        participantName: body.participantName,
        evaluatorName: body.assessorName || staff?.displayName || "",
        evaluatorAccountId: staff?.role === "evaluator" ? staff.id : null,
        difficulty: body.difficulty as Difficulty,
        region: body.region,
        seed: body.seed,
        quarters: body.quarters,
      });
      recordAudit(req, {
        area: staff?.role === "admin" ? "admin" : "evaluator",
        action: "zrd_session_created",
        entityType: "zrd-session",
        entityId: game.session.id,
        summary: `Создана ЗРД-партия (сложность ${game.session.difficulty}) для ${game.session.participantName}`,
      });
      res.json({
        id: game.session.id,
        participantName: game.session.participantName,
        difficulty: game.session.difficulty,
        region: game.session.region,
        quarters: game.session.quarters,
        status: game.session.status,
        accessCode: game.accessCode,
        sessionToken: game.token,
        state: game.state,
      });
    } catch (error) {
      next(internalApiError("ZRD_SESSION_CREATE_FAILED", "Не удалось создать ЗРД-партию.", error));
    }
  });

  app.get("/api/zrd/sessions/:id", validateParams(sessionIdParamSchema), requireZrdAccess, (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const data = zrdService.getPublicSession(id);
      if (!data) {
        return res.status(404).json({ message: "Сессия не найдена", code: "ZRD_SESSION_NOT_FOUND" });
      }
      res.json(data);
    } catch (error) {
      next(internalApiError("ZRD_SESSION_FETCH_FAILED", "Не удалось получить ЗРД-партию.", error));
    }
  });

  app.post("/api/zrd/sessions/:id/intent", validateParams(sessionIdParamSchema), requireZrdAccess, validateBody(zrdIntentSchema), (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const intent = req.validatedBody as TurnIntent;
      const result = zrdService.applyPlayerIntent(id, intent);
      if (!result.ok) {
        return res.status(400).json({ message: "Ход отклонён", code: "ZRD_INTENT_REJECTED", error: result.error });
      }
      res.json({ state: result.state, finalized: result.finalized, result: result.result ?? null });
    } catch (error) {
      next(internalApiError("ZRD_INTENT_FAILED", "Не удалось применить ход.", error));
    }
  });

  app.post("/api/zrd/sessions/:id/finish", validateParams(sessionIdParamSchema), requireZrdAccess, (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const data = zrdService.getPublicSession(id);
      if (!data) {
        return res.status(404).json({ message: "Сессия не найдена", code: "ZRD_SESSION_NOT_FOUND" });
      }
      if (data.status !== "completed") {
        return res.status(409).json({ message: "Партия ещё не завершена", code: "ZRD_NOT_ENDED" });
      }
      recordAudit(req, {
        area: "evaluator",
        action: "zrd_session_finished",
        entityType: "zrd-session",
        entityId: id,
        summary: `ЗРД-партия завершена (ТР ${data.result?.tr ?? "?"})`,
      });
      res.json(data);
    } catch (error) {
      next(internalApiError("ZRD_FINISH_FAILED", "Не удалось завершить партию.", error));
    }
  });

  // ── ЗРД v2: матч на 4 места (мультистол) ────────────────────────────────
  // Доступ: персонал (создание/наблюдение/лебеди/пауза) ИЛИ игрок по seat-токену
  // (заголовок x-zrd-seat-token + номер места). Вход игрока — по коду места.
  function requireZrdMatchSeatAccess(req: Request, res: Response, next: NextFunction) {
    const id = Number(getSingleParam(req.params.id));
    if (req.session.staff) return next();
    const seatIdx = Number(
      (req.validatedQuery as { seat?: string } | undefined)?.seat
      ?? (req.validatedBody as { seatIdx?: number } | undefined)?.seatIdx,
    );
    const token = req.header("x-zrd-seat-token") || "";
    if (!Number.isInteger(seatIdx) || seatIdx < 0 || seatIdx > 3 || !zrdMatchService.verifySeatToken(id, seatIdx, token)) {
      return res.status(403).json({ message: "Нет доступа к матчу", code: "ZRD_MATCH_ACCESS_DENIED" });
    }
    next();
  }

  app.post("/api/zrd/match", requireStaff, validateBody(createZrdMatchSchema), (req, res, next) => {
    try {
      const body = req.validatedBody as z.infer<typeof createZrdMatchSchema>;
      const staff = req.session.staff;
      const created = zrdMatchService.createMatch({
        evaluatorName: staff?.displayName || "",
        evaluatorAccountId: staff?.role === "evaluator" ? staff.id : null,
        scenario: body.scenario,
        difficulty: body.difficulty as Difficulty,
        winMode: body.winMode,
        missionMode: body.missionMode,
        missionIds: body.missionIds,
        keyMissionId: body.keyMissionId,
        raceTargetKpi: body.raceTargetKpi,
        raceTargetValue: body.raceTargetValue,
        swanFrequency: body.swanFrequency,
        minutesPerTick: body.minutesPerTick,
        seed: body.seed,
        seats: body.seats.map((s) => ({
          rrsId: s.rrsId,
          controller: s.controller,
          participantName: s.participantName,
          aiLevel: s.aiLevel as 1 | 2 | 3 | 4 | 5 | undefined,
          mascotId: s.mascotId,
        })),
      });
      recordAudit(req, {
        area: staff?.role === "admin" ? "admin" : "evaluator",
        action: "zrd_match_created",
        entityType: "zrd-match",
        entityId: created.match.id,
        summary: `Создан ЗРД-матч (${body.scenario}, сложность ${body.difficulty})`,
      });
      res.json({ id: created.match.id, seats: created.seats });
    } catch (error) {
      next(internalApiError("ZRD_MATCH_CREATE_FAILED", "Не удалось создать матч.", error));
    }
  });

  // Демо-матч — самообслуживание без служебного входа: 1 человек + 3 ИИ, стандартный сценарий.
  app.post("/api/zrd/match/demo", apiRateLimiter, (req, res, next) => {
    try {
      const created = zrdMatchService.createMatch({
        evaluatorName: "Демо",
        evaluatorAccountId: null,
        scenario: "conquest",
        difficulty: 3 as Difficulty,
        winMode: "year",
        missionMode: "auto",
        swanFrequency: "standard",
        minutesPerTick: 6,
        seats: [
          { rrsId: "ekb", controller: "human", participantName: "Демо-игрок" },
          { rrsId: "chel", controller: "ai", aiLevel: 3 },
          { rrsId: "tmn", controller: "ai", aiLevel: 3 },
          { rrsId: "perm", controller: "ai", aiLevel: 3 },
        ],
      });
      res.json({ id: created.match.id, seats: created.seats });
    } catch (error) {
      next(internalApiError("ZRD_MATCH_DEMO_FAILED", "Не удалось создать демо-матч.", error));
    }
  });

  app.post("/api/zrd/match/join", validateBody(joinZrdMatchSchema), (req, res, next) => {
    try {
      const { code } = req.validatedBody as z.infer<typeof joinZrdMatchSchema>;
      const joined = zrdMatchService.joinSeat(code);
      if (!joined) {
        return res.status(404).json({ message: "Код не найден", code: "ZRD_MATCH_CODE_NOT_FOUND" });
      }
      res.json(joined);
    } catch (error) {
      next(internalApiError("ZRD_MATCH_JOIN_FAILED", "Не удалось войти в матч.", error));
    }
  });

  app.get("/api/zrd/match/:id/seat", validateParams(sessionIdParamSchema), validateQuery(zrdMatchSeatQuerySchema), requireZrdMatchSeatAccess, (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const seatIdx = Number((req.validatedQuery as { seat: string }).seat);
      const data = zrdMatchService.getSeatView(id, seatIdx);
      if (!data) {
        return res.status(404).json({ message: "Матч не найден", code: "ZRD_MATCH_NOT_FOUND" });
      }
      res.json(data);
    } catch (error) {
      next(internalApiError("ZRD_MATCH_SEAT_FAILED", "Не удалось получить состояние места.", error));
    }
  });

  app.get("/api/zrd/match/:id/version", validateParams(sessionIdParamSchema), validateQuery(zrdMatchSeatQuerySchema), requireZrdMatchSeatAccess, (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const data = zrdMatchService.getVersion(id);
      if (!data) {
        return res.status(404).json({ message: "Матч не найден", code: "ZRD_MATCH_NOT_FOUND" });
      }
      res.json(data);
    } catch (error) {
      next(internalApiError("ZRD_MATCH_VERSION_FAILED", "Не удалось получить версию матча.", error));
    }
  });

  app.post("/api/zrd/match/:id/intent", validateParams(sessionIdParamSchema), validateBody(zrdMatchIntentSchema), requireZrdMatchSeatAccess, (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const { seatIdx, intent } = req.validatedBody as z.infer<typeof zrdMatchIntentSchema>;
      const result = zrdMatchService.applyIntent(id, seatIdx, intent as ZrdSeatIntent);
      if (!result.ok) {
        return res.status(400).json({ message: "Ход отклонён", code: "ZRD_MATCH_INTENT_REJECTED", error: result.error });
      }
      res.json({ view: result.view, version: result.version, ended: result.ended });
    } catch (error) {
      next(internalApiError("ZRD_MATCH_INTENT_FAILED", "Не удалось применить ход.", error));
    }
  });

  // Игрок выбирает свою фигурку при входе по коду (оценщик аватары не назначает)
  app.post("/api/zrd/match/:id/mascot", validateParams(sessionIdParamSchema), validateBody(zrdMatchMascotSchema), requireZrdMatchSeatAccess, (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const { seatIdx, mascotId, email } = req.validatedBody as z.infer<typeof zrdMatchMascotSchema>;
      const result = zrdMatchService.setMascot(id, seatIdx, mascotId, email);
      if (!result.ok) {
        return res.status(400).json({ message: "Не удалось выбрать фигурку", code: "ZRD_MATCH_MASCOT_REJECTED", error: result.error });
      }
      res.json({ view: result.view, version: result.version });
    } catch (error) {
      next(internalApiError("ZRD_MATCH_MASCOT_FAILED", "Не удалось выбрать фигурку.", error));
    }
  });

  // Игрок сам выбирает РРС при входе (когда людей за столом >1); до выбора борд показывает экран выбора
  app.post("/api/zrd/match/:id/rrs", validateParams(sessionIdParamSchema), validateBody(zrdMatchRrsSchema), requireZrdMatchSeatAccess, (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const { seatIdx, rrsId } = req.validatedBody as z.infer<typeof zrdMatchRrsSchema>;
      const result = zrdMatchService.chooseRrs(id, seatIdx, rrsId);
      if (!result.ok) {
        return res.status(400).json({ message: "Не удалось выбрать РРС", code: "ZRD_MATCH_RRS_REJECTED", error: result.error });
      }
      res.json({ view: result.view, version: result.version });
    } catch (error) {
      next(internalApiError("ZRD_MATCH_RRS_FAILED", "Не удалось выбрать РРС.", error));
    }
  });

  // Подключение игрока к запущенной сессии: оценщик сажает человека на место ИИ/пустое,
  // игроку выдаётся личный код входа в рамках этой сессии.
  app.post("/api/zrd/match/:id/attach-player", validateParams(sessionIdParamSchema), requireStaff, validateBody(zrdMatchAttachSchema), (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const { seatIdx, participantName } = req.validatedBody as z.infer<typeof zrdMatchAttachSchema>;
      const result = zrdMatchService.attachHuman(id, seatIdx, participantName);
      if (!result.ok) {
        return res.status(400).json({ message: "Не удалось подключить игрока", code: "ZRD_MATCH_ATTACH_REJECTED", error: result.error });
      }
      recordAudit(req, {
        area: req.session.staff?.role === "admin" ? "admin" : "evaluator",
        action: "zrd_player_attached",
        entityType: "zrd-match",
        entityId: id,
        summary: `К матчу ЗРД #${id} подключён игрок ${participantName} (место ${seatIdx})`,
      });
      res.json({ ok: true, seatIdx, accessCode: result.accessCode });
    } catch (error) {
      next(internalApiError("ZRD_MATCH_ATTACH_FAILED", "Не удалось подключить игрока.", error));
    }
  });

  app.get("/api/zrd/match/:id/observer", validateParams(sessionIdParamSchema), requireStaff, (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const data = zrdMatchService.getObserverView(id);
      if (!data) {
        return res.status(404).json({ message: "Матч не найден", code: "ZRD_MATCH_NOT_FOUND" });
      }
      res.json(data);
    } catch (error) {
      next(internalApiError("ZRD_MATCH_OBSERVER_FAILED", "Не удалось получить наблюдение.", error));
    }
  });

  app.post("/api/zrd/match/:id/swan", validateParams(sessionIdParamSchema), requireStaff, validateBody(zrdMatchSwanSchema), (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const { swanId, target } = req.validatedBody as z.infer<typeof zrdMatchSwanSchema>;
      const result = zrdMatchService.triggerSwan(id, swanId, target);
      if (!result.ok) {
        return res.status(400).json({ message: "Лебедь не запущен", code: "ZRD_MATCH_SWAN_REJECTED", error: result.error });
      }
      recordAudit(req, {
        area: "evaluator",
        action: "zrd_match_swan_triggered",
        entityType: "zrd-match",
        entityId: id,
        summary: `Ручной чёрный лебедь: ${swanId} → ${target}`,
      });
      res.json({ ok: true });
    } catch (error) {
      next(internalApiError("ZRD_MATCH_SWAN_FAILED", "Не удалось запустить лебедя.", error));
    }
  });

  app.post("/api/zrd/match/:id/pause", validateParams(sessionIdParamSchema), requireStaff, validateBody(zrdMatchPauseSchema), (req, res, next) => {
    try {
      const id = Number(getSingleParam(req.params.id));
      const { paused } = req.validatedBody as z.infer<typeof zrdMatchPauseSchema>;
      const result = zrdMatchService.setPaused(id, paused);
      if (!result.ok) {
        return res.status(400).json({ message: "Пауза не переключена", code: "ZRD_MATCH_PAUSE_REJECTED", error: result.error });
      }
      res.json({ ok: true });
    } catch (error) {
      next(internalApiError("ZRD_MATCH_PAUSE_FAILED", "Не удалось переключить паузу.", error));
    }
  });

  // ── ЗРД: дополнения администратора к инструкции /zrd/manual ──────────────
  app.get("/api/zrd/manual-notes", (_req, res, next) => {
    try {
      const notes = zrdManualStorage.listNotes();
      res.json({ notes: notes.map((n) => ({ sectionId: n.sectionId, bodyMd: n.bodyMd, updatedBy: n.updatedBy, updatedAt: n.updatedAt })) });
    } catch (error) {
      next(internalApiError("ZRD_MANUAL_FETCH_FAILED", "Не удалось загрузить дополнения инструкции.", error));
    }
  });

  app.put("/api/zrd/manual-notes/:sectionId", requireAdmin, validateParams(zrdManualSectionParamSchema), validateBody(zrdManualNoteBodySchema), (req, res, next) => {
    try {
      const { sectionId } = req.validatedParams as { sectionId: string };
      const { bodyMd } = req.validatedBody as z.infer<typeof zrdManualNoteBodySchema>;
      const staff = req.session.staff;
      const saved = zrdManualStorage.upsertNote(sectionId, bodyMd, staff?.displayName || staff?.username || "admin");
      recordAudit(req, {
        area: "admin",
        action: "zrd_manual_note_updated",
        entityType: "zrd-manual",
        entityId: sectionId,
        summary: saved ? `Обновлено дополнение инструкции ЗРД: секция ${sectionId}` : `Удалено дополнение инструкции ЗРД: секция ${sectionId}`,
      });
      res.json({ ok: true, note: saved ? { sectionId: saved.sectionId, bodyMd: saved.bodyMd, updatedBy: saved.updatedBy, updatedAt: saved.updatedAt } : null });
    } catch (error) {
      next(internalApiError("ZRD_MANUAL_SAVE_FAILED", "Не удалось сохранить дополнение инструкции.", error));
    }
  });

  app.patch("/api/sessions/:id", validateParams(sessionIdParamSchema), requireSessionAccess, validateBody(patchSessionSchema), (req, res) => {
    const { id } = req.validatedParams as { id: string };
    const body = req.validatedBody as z.infer<typeof patchSessionSchema>;
    const sessionId = parseInt(id, 10);
    const before = sessionStorage.getSimulationSession(sessionId);
    const technicalStatus = body.technicalStatus || body.status || "completed";
    // Завершённая смена в работу не возвращается. Повторное завершение и запоздавшее
    // прерывание от закрывающейся вкладки ничего не меняют.
    if (before?.technicalStatus === "completed") {
      if (technicalStatus === "completed" || technicalStatus === "interrupted") {
        res.json(toPublicSimulationSession(before));
      } else {
        res.status(409).json({ message: "Смена уже завершена", code: "SESSION_COMPLETED" });
      }
      return;
    }
    const updated = sessionStorage.updateSimulationSession(sessionId, {
      completedAt: body.completedAt || null,
      technicalStatus,
    });
    if (!updated) {
      return res.status(404).json({ message: "Session not found" });
    }
    recordAudit(req, {
      area: "simulation",
      action: "simulation_session_updated",
      entityType: "simulation-session",
      entityId: sessionId,
      summary: `Обновлен статус симуляции #${sessionId}`,
      before: before ? toPublicSimulationSession(before) : before,
      after: toPublicSimulationSession(updated),
    });
    res.json(toPublicSimulationSession(updated));
  });

  app.post("/api/sessions/:id/answers", validateParams(sessionIdParamSchema), requireSessionAccess, validateBody(addSessionAnswerSchema), (req, res, next) => {
    try {
      const { id } = req.validatedParams as { id: string };
      const body = req.validatedBody as z.infer<typeof addSessionAnswerSchema>;
      if (sessionStorage.countSessionAnswers(parseInt(id, 10)) >= MAX_SESSION_DECISIONS) {
        res.status(409).json({ message: "Достигнут предел ответов на смену", code: "SESSION_ANSWER_LIMIT" });
        return;
      }
      const snapshot = parseScoringSnapshot(req.simulationSession!.scoringSnapshotJson);
      // Ответ /answers называет балл любого варианта: в новых сменах решения идут только через /decide.
      if (snapshot?.version === 2) {
        res.status(409).json({ message: "Обновите страницу", code: "SESSION_USE_DECIDE" });
        return;
      }
      if (req.simulationSession!.technicalStatus === "completed") {
        res.status(409).json({ message: "Смена уже завершена", code: "SESSION_COMPLETED" });
        return;
      }
      const resolved = snapshot
        ? resolveDecision(snapshot, {
            sourceType: body.sourceType,
            contentId: body.contentId,
            cycle: body.cycle,
            optionId: body.optionId,
            optionText: body.optionText,
            timer: body.details?.timer,
          })
        : null;
      // Со снимком баллы клиента не берутся: не нашли вариант — решение ничего не даёт.
      const scored = snapshot
        ? {
            optionLevel: resolved?.option.level ?? body.optionLevel ?? 0,
            score: resolved?.score ?? 0,
            competencyScores: resolved?.option.competencyScores ?? {},
            details: {
              ...body.details,
              optionId: resolved?.option.id,
              baseScore: resolved?.option.score ?? 0,
              timerPenalty: resolved?.timerPenalty ?? 0,
            },
          }
        : {
            optionLevel: body.optionLevel ?? 0,
            score: body.score ?? 0,
            competencyScores: body.competencyScores || {},
            details: body.details || {},
          };
      const answer = sessionStorage.addSessionAnswer({
        sessionId: parseInt(id, 10),
        sourceType: body.sourceType,
        contentId: body.contentId,
        caseTitle: body.caseTitle || "",
        cycle: body.cycle || 1,
        optionLevel: scored.optionLevel,
        optionText: body.optionText || "",
        score: scored.score,
        rawEffectsJson: JSON.stringify(body.rawEffects || {}),
        competencyScoresJson: JSON.stringify(scored.competencyScores),
        detailsJson: JSON.stringify(scored.details),
        timestamp: body.timestamp || new Date().toISOString(),
        simTime: body.simTime || "",
      });
      if (snapshot) refreshResultFromAnswers(parseInt(id, 10), snapshot);
      const session = sessionStorage.getSimulationSession(parseInt(id, 10));
      recordAudit(req, {
        area: "simulation",
        action: "simulation_answer_recorded",
        actor: req.session.staff || {
          username: session?.participantName || "participant",
          displayName: session?.participantName || "Участник",
          role: "participant",
        },
        entityType: "session-answer",
        entityId: answer.id,
        summary: `Сохранен ответ в симуляции #${id}: ${answer.caseTitle}`,
        after: answer,
        metadata: { sessionId: Number(id) },
      });
      res.json(answer);
    } catch (error) {
      next(internalApiError(
        "SIMULATION_ANSWER_SAVE_FAILED",
        "Не удалось сохранить ответ участника.",
        error,
      ));
    }
  });

  app.post("/api/sessions/:id/decide", validateParams(sessionIdParamSchema), requireSessionAccess, validateBody(decideSchema), (req, res, next) => {
    try {
      const session = req.simulationSession!;
      const request = req.validatedBody as DecideRequest;
      const result = decide(session, request);
      if (result.status === 200 && result.answer) {
        const snapshot = parseScoringSnapshot(session.scoringSnapshotJson);
        if (snapshot) refreshResultFromAnswers(session.id, snapshot);
        recordAudit(req, {
          area: "simulation",
          action: "simulation_answer_recorded",
          actor: req.session.staff || {
            username: session.participantName || "participant",
            displayName: session.participantName || "Участник",
            role: "participant",
          },
          entityType: "session-answer",
          entityId: result.answer.id,
          summary: `Сохранен ответ в симуляции #${session.id}: ${result.answer.caseTitle}`,
          after: result.answer,
          metadata: { sessionId: session.id },
        });
      }
      res.status(result.status).json(result.body);
    } catch (error) {
      next(internalApiError("SIMULATION_ANSWER_SAVE_FAILED", "Не удалось сохранить ответ участника.", error));
    }
  });

  /**
   * Что участнику показано и чем кончились звонки. Только с токеном этой смены (вход
   * сотрудника не заменяет) и только для задач из её снимка; повтор ничего не меняет.
   */
  app.post("/api/sessions/:id/tasks", validateParams(sessionIdParamSchema), requireSessionAccess, validateBody(taskEventsSchema), (req, res, next) => {
    try {
      const session = req.simulationSession!;
      if (!verifySimulationSessionToken(req.get(SIMULATION_TOKEN_HEADER) || "", session.participantTokenHash)) {
        res.status(403).json({ message: "Показ принимается только от участника смены", code: "SIMULATION_TOKEN_REQUIRED" });
        return;
      }
      // Закрывает конец смены, а не наличие результата: восстановленная смена показывает задачи заново.
      if (session.technicalStatus === "completed" || storedShiftEnd(sessionStorage.getSessionResult(session.id))) {
        res.status(409).json({ message: "Смена уже завершена", code: "SESSION_COMPLETED" });
        return;
      }
      const body = req.validatedBody as z.infer<typeof taskEventsSchema>;
      const snapshot = parseScoringSnapshot(session.scoringSnapshotJson);
      if (snapshot?.scoringRule !== SCORING_RULE) {
        res.json({ shown: 0, calls: 0 });
        return;
      }
      const assigned = (sourceType: string, contentId: string, cycle: number) =>
        Boolean(snapshot.items[`${sourceType}:${contentId}`]?.cycles[cycle - 1]);
      const shown = body.shown.filter((task) => assigned(task.sourceType, task.contentId, task.cycle));
      for (const task of shown) {
        sessionStorage.addTaskEvent(session.id, taskKey(task.sourceType, task.contentId, task.cycle), "shown", task.elapsed);
      }
      const calls = body.calls.filter((call) => (call.caseId
        ? assigned("main_case", call.caseId, call.cycle ?? 1)
        : assigned("video", call.contentId ?? "", 1)));
      for (const call of calls) {
        const item = snapshot.items[call.caseId ? `main_case:${call.caseId}` : `video:${call.contentId}`];
        // Ключ строит сервер: выдуманные ключи не плодят записи об одном звонке.
        const key = `${call.kind}:${call.caseId ?? call.contentId}:${call.cycle ?? 1}:${call.elapsed}`;
        sessionStorage.addCall(session.id, key, {
          ...call,
          key,
          title: item.tasks?.[(call.cycle ?? 1) - 1]?.title ?? "",
        }, MAX_CALLS_PER_SHIFT);
      }
      res.json({ shown: shown.length, calls: calls.length });
    } catch (error) {
      next(internalApiError("SIMULATION_TASKS_SAVE_FAILED", "Не удалось сохранить показ задач.", error));
    }
  });

  app.post("/api/sessions/:id/metrics", validateParams(sessionIdParamSchema), requireSessionAccess, validateBody(addSessionMetricsSchema), (req, res, next) => {
    try {
      const { id } = req.validatedParams as { id: string };
      const body = req.validatedBody as z.infer<typeof addSessionMetricsSchema>;
      if (req.simulationSession!.technicalStatus === "completed") {
        res.status(409).json({ message: "Смена уже завершена", code: "SESSION_COMPLETED" });
        return;
      }
      const metrics = sessionStorage.addSessionMetrics({
        sessionId: parseInt(id, 10),
        timestamp: body.timestamp || new Date().toISOString(),
        queue: body.queue ?? 20,
        conversion: body.conversion ?? 50,
        morale: body.morale ?? 60,
        revenueImpact: body.revenueImpact ?? 0,
        deliveryStatus: body.deliveryStatus ?? 0,
      });
      res.json(metrics);
    } catch (error) {
      next(internalApiError(
        "SIMULATION_METRICS_SAVE_FAILED",
        "Не удалось сохранить показатели симуляции.",
        error,
      ));
    }
  });

  // Только чтение сохранённого итога: ни строк смены и результата, ни аудита не меняет.
  app.get("/api/sessions/:id/result", validateParams(sessionIdParamSchema), requireSessionAccess, (req, res) => {
    const result = sessionStorage.getSessionResult(req.simulationSession!.id);
    if (!result) {
      res.status(404).json({ message: "Итога ещё нет", code: "RESULT_NOT_FOUND" });
      return;
    }
    res.json(toParticipantResult(result));
  });

  app.put("/api/sessions/:id/result", validateParams(sessionIdParamSchema), requireSessionAccess, validateBody(upsertSessionResultSchema), (req, res, next) => {
    try {
      const { id } = req.validatedParams as { id: string };
      const body = req.validatedBody as z.infer<typeof upsertSessionResultSchema>;
      const sessionId = parseInt(id, 10);
      const snapshot = parseScoringSnapshot(req.simulationSession!.scoringSnapshotJson);
      // После завершения смены паузы, таймеры и показатели не переписываются.
      const stored = req.simulationSession!.technicalStatus === "completed"
        ? sessionStorage.getSessionResult(sessionId)
        : null;
      let scoreColumns: ReturnType<typeof scoreSession> = {
        totalScore: body.totalScore || 0,
        averageScore: body.averageScore || 0,
        competencyAveragesJson: JSON.stringify(body.competencyAverages || {}),
        scoreSource: "unverified",
      };
      if (snapshot) {
        // В новых сменах итог считается только по решениям, принятым сервером.
        const submitted = snapshot.version === 2 ? undefined : body.decisions;
        // Первый присланный конец смены остаётся, пока смена не продолжилась дальше него.
        const known = storedShiftEnd(sessionStorage.getSessionResult(sessionId));
        const end: ShiftEnd = known && (stored || Number(body.elapsedSeconds ?? 0) <= Number(known.elapsed ?? 0))
          ? known
          : {
              reason: body.endReason,
              elapsed: body.elapsedSeconds,
              blocked: body.blocked,
              finishedAt: Date.now(),
              speed: req.simulationSession!.speedMultiplier,
            };
        scoreColumns = scoreSession(
          sessionId,
          snapshot,
          submitted ?? decisionsFromAnswers(sessionStorage.getSessionAnswers(sessionId)),
          end,
        );
        const score = {
          totalScore: scoreColumns.totalScore,
          averageScore: scoreColumns.averageScore,
          competencyAverages: JSON.parse(scoreColumns.competencyAveragesJson) as Record<string, number>,
          unmatched: scoreColumns.scoreSource === "unverified" ? 1 : 0,
        };
        if (!stored) {
          sessionStorage.updateSimulationSession(sessionId, {
            scoringSnapshotJson: JSON.stringify({ ...snapshot, resultFromAnswers: !submitted }),
          });
        }
        const competencyDiffers = Object.keys({ ...score.competencyAverages, ...body.competencyAverages })
          .some((key) => score.competencyAverages[key] !== body.competencyAverages[key]);
        if (
          score.unmatched > 0
          || competencyDiffers
          || body.totalScore !== score.totalScore
          || body.averageScore !== score.averageScore
        ) {
          console.warn(
            `[scoring] session ${sessionId}: client total=${body.totalScore} average=${body.averageScore}, `
            + `server total=${score.totalScore} average=${score.averageScore}, `
            + `competencies differ=${competencyDiffers}, unmatched=${score.unmatched}`,
          );
        }
      }
      if (stored) {
        const sameScore = stored.totalScore === scoreColumns.totalScore
          && stored.averageScore === scoreColumns.averageScore
          && stored.competencyAveragesJson === scoreColumns.competencyAveragesJson;
        if (!sameScore) {
          res.status(409).json({ message: "Смена уже завершена", code: "SESSION_COMPLETED" });
          return;
        }
        res.json(toParticipantResult(stored));
        return;
      }
      const result = sessionStorage.upsertSessionResult({
        sessionId,
        ...scoreColumns,
        finalMetricsJson: JSON.stringify(body.finalMetrics || {}),
        timersJson: JSON.stringify(body.timers || []),
        pausesJson: JSON.stringify(body.pauses || []),
        exportedAt: body.exportedAt || null,
      });
      recordAudit(req, {
        area: "simulation",
        action: "simulation_result_saved",
        entityType: "simulation-result",
        entityId: result.id,
        summary: `Сохранен итог симуляции #${id}`,
        after: result,
        metadata: { sessionId: Number(id) },
      });
      res.json(toParticipantResult(result));
    } catch (error) {
      next(internalApiError(
        "SIMULATION_RESULT_SAVE_FAILED",
        "Не удалось сохранить результат симуляции.",
        error,
      ));
    }
  });

  app.post("/api/live-sessions", requireStaff, validateBody(createLiveSessionSchema), (req, res, next) => {
    try {
      const body = req.validatedBody as z.infer<typeof createLiveSessionSchema>;
      const config = liveSessionService.createSession({
        assessorName: body.assessorName || req.session.staff?.displayName || "",
        participantName: body.participantName || "Участник",
        participantRole: body.participantRole || "",
        difficulty: body.difficulty || "medium",
        selectedCaseIds: body.selectedCaseIds || [],
        selectedChannelItemIds: body.selectedChannelItemIds || { email: [], messenger: [], video: [] },
        manualSelection: Boolean(body.manualSelection),
        repeatCases: Boolean(body.repeatCases),
        timeLimit: Number(body.timeLimit || 60),
        isTestMode: Boolean(body.isTestMode),
        speedMultiplier: Number(body.speedMultiplier || 1),
        enabledChannels: {
          audio: body.enabledChannels?.audio ?? true,
          email: body.enabledChannels?.email ?? true,
          messenger: body.enabledChannels?.messenger ?? true,
          video: body.enabledChannels?.video ?? false,
        },
        initialMetrics: (body.initialMetrics || {}) as any,
      });

      recordAudit(req, {
        area: "evaluator",
        action: "live_session_started",
        entityType: "live-session",
        entityId: config.liveSessionId,
        summary: `Запущена live-сессия для ${config.participantName}`,
        after: config,
      });
      res.json(config);
    } catch (error) {
      next(internalApiError(
        "LIVE_SESSION_CREATE_FAILED",
        "Не удалось запустить live-сессию.",
        error,
      ));
    }
  });

  app.post("/api/live-sessions/recover/:sessionId", requireStaff, validateParams(liveRecoverSessionParamSchema), (req, res, next) => {
    try {
      const { sessionId: validatedSessionId } = req.validatedParams as z.infer<typeof liveRecoverSessionParamSchema>;
      const sessionId = Number.parseInt(validatedSessionId, 10);
      if (!Number.isFinite(sessionId)) {
        return res.status(400).json({ message: "Invalid session id" });
      }

      const details = sessionStorage.getSessionDetails(sessionId);
      if (!details) {
        return res.status(404).json({ message: "Persisted session not found" });
      }

      if (details.session.technicalStatus === "completed") {
        return res.status(409).json({ message: "Completed sessions cannot be recovered into live mode" });
      }

      const snapshot = buildRecoveredLiveSnapshot(details);
      const config = liveSessionService.recoverSession({
        assessorName: details.session.evaluatorName || req.session.staff?.displayName || "",
        participantName: details.session.participantName || "Участник",
        participantRole: "",
        difficulty: details.session.difficulty as any,
        selectedCaseIds: parseStoredJson<string[]>(details.session.selectedCaseIdsJson, []),
        selectedChannelItemIds: snapshot.state.selectedChannelItemIds,
        manualSelection: Boolean(details.session.manualSelection),
        repeatCases: false,
        timeLimit: Number(details.session.timeLimit || 60),
        isTestMode: Boolean(details.session.isTestMode),
        speedMultiplier: Number(details.session.speedMultiplier || 1),
        enabledChannels: parseStoredJson(details.session.enabledChannelsJson, {
          audio: true,
          email: true,
          messenger: true,
          video: true,
        }),
        initialMetrics: snapshot.state.metrics,
        createdAt: new Date(details.session.startedAt).getTime() || Date.now(),
        snapshot: {
          ...snapshot,
          liveSessionId: "",
        },
        status: "running",
        runtimeSessionId: sessionId,
      });
      const recovered = liveSessionService.getSessionById(config.liveSessionId);

      const scoring = parseScoringSnapshot(sessionStorage.getSimulationSession(sessionId)?.scoringSnapshotJson);
      sessionStorage.reopenShift(sessionId);
      sessionStorage.updateSimulationSession(sessionId, {
        technicalStatus: "in_progress",
        completedAt: null,
        ...(scoring ? { scoringSnapshotJson: JSON.stringify({ ...scoring, openCycles: true }) } : {}),
      });

      recordAudit(req, {
        area: "evaluator",
        action: "live_session_recovered",
        entityType: "live-session",
        entityId: config.liveSessionId,
        summary: `Восстановлена live-сессия из симуляции #${sessionId}`,
        after: recovered || { config },
        metadata: { persistedSessionId: sessionId },
      });
      res.json(recovered || { config });
    } catch (error) {
      next(internalApiError(
        "LIVE_SESSION_RECOVERY_FAILED",
        "Не удалось восстановить live-сессию.",
        error,
      ));
    }
  });

  app.post("/api/live-sessions/join", liveJoinRateLimiter, validateBody(joinLiveSessionSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof joinLiveSessionSchema>;
    const accessCode = normalizeLiveAccessCode(String(body.accessCode || ""));
    if (!accessCode) {
      return res.status(400).json({ message: "Access code is required" });
    }

    let session = liveSessionService.getSessionByAccessCode(accessCode);
    if (!session) {
      recordAudit(req, {
        area: "security",
        action: "participant_join_failed",
        outcome: "failure",
        actor: { username: "participant", displayName: "Участник", role: "participant" },
        entityType: "live-session",
        summary: "Неудачная попытка входа участника по коду сессии",
        metadata: { accessCodeProvided: accessCode.length > 0 },
      });
      return res.status(404).json({ message: "Live session not found" });
    }

    rememberAcceptedCode(req, accessCode);

    // участник сам вводит корпоративную почту при входе (оценщик её не назначает)
    if (body.email) {
      session = liveSessionService.setParticipantEmail(session.config.liveSessionId, body.email) ?? session;
    }

    recordAudit(req, {
      area: "simulation",
      action: "participant_joined",
      actor: {
        username: session.config.participantName,
        displayName: session.config.participantName,
        role: "participant",
      },
      entityType: "live-session",
      entityId: session.config.liveSessionId,
      summary: `Участник ${session.config.participantName} подключился к симуляции`,
      metadata: { accessCodeProvided: accessCode.length > 0 },
    });
    res.json(session);
  });

  app.post("/api/live-sessions/:id/student-sync", validateParams(liveSessionIdParamSchema), validateBody(studentSyncSchema), (req, res) => {
    const { id } = req.validatedParams as z.infer<typeof liveSessionIdParamSchema>;
    const body = req.validatedBody as z.infer<typeof studentSyncSchema>;
    const accessCode = normalizeLiveAccessCode(String(body.accessCode || ""));
    if (!accessCode) {
      return res.status(400).json({ message: "Access code is required" });
    }

    const session = liveSessionService.syncStudentState(id, accessCode, {
      snapshot: (body.snapshot || null) as any,
      status: body.status as any,
    });

    if (!session) {
      return res.status(404).json({ message: "Live session not found" });
    }

    res.json(session);
  });

  app.get("/api/live-sessions/:id", validateParams(liveSessionIdParamSchema), validateQuery(liveSessionAccessQuerySchema), (req, res) => {
    const { id } = req.validatedParams as z.infer<typeof liveSessionIdParamSchema>;
    const query = req.validatedQuery as z.infer<typeof liveSessionAccessQuerySchema>;
    const session = liveSessionService.getSessionById(id);
    if (!session) {
      return res.status(404).json({ message: "Live session not found" });
    }

    const accessCode = normalizeLiveAccessCode(String(query.accessCode || ""));
    const isStaff = Boolean(req.session.staff);
    const hasMatchingCode = Boolean(accessCode && session.config.accessCode === accessCode);

    if (!isStaff && !hasMatchingCode) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    if (isStaff) {
      const touchedSession = liveSessionService.touchPresence(session.config.liveSessionId, "assessor");
      if (touchedSession) {
        return res.json(touchedSession);
      }
    }

    res.json(session);
  });

  app.get("/api/staff/live-sessions", requireStaff, (_req, res) => {
    res.json(liveSessionService.listSessions());
  });

  // Чтение смены без отметки присутствия: итоги берут отсюда журнал звонков, это не наблюдение.
  app.get("/api/staff/live-sessions/:id", requireStaff, validateParams(liveSessionIdParamSchema), (req, res) => {
    const { id } = req.validatedParams as z.infer<typeof liveSessionIdParamSchema>;
    const session = liveSessionService.getSessionById(id);
    if (!session) {
      return res.status(404).json({ message: "Live session not found" });
    }
    res.json(session);
  });

  // Матчи ЗРД — отдельный листинг (у матча может быть до 4 кодов вместо одного)
  app.get("/api/staff/zrd-matches", requireStaff, (_req, res, next) => {
    try {
      res.json(zrdMatchService.listMatches());
    } catch (error) {
      next(internalApiError("ZRD_MATCH_LIST_FAILED", "Не удалось получить список матчей ЗРД.", error));
    }
  });

  app.delete("/api/live-sessions/:id", requireStaff, validateParams(liveSessionIdParamSchema), (req, res) => {
    const { id } = req.validatedParams as z.infer<typeof liveSessionIdParamSchema>;
    const before = liveSessionService.getSessionById(id);
    const closed = liveSessionService.closeSession(id);
    if (!closed) {
      return res.status(404).json({ message: "Live session not found" });
    }

    recordAudit(req, {
      area: req.session.staff?.role === "admin" ? "admin" : "evaluator",
      action: "live_session_closed",
      entityType: "live-session",
      entityId: id,
      summary: `Закрыта live-сессия ${id}`,
      before,
      after: null,
    });
    res.json({ ok: true });
  });

  app.get("/api/staff/content", requireStaff, (_req, res) => {
    res.json(contentStorage.getPublicContent(true));
  });

  app.get("/api/staff/results", requireStaff, validateQuery(listResultsQuerySchema), (req, res) => {
    const query = req.validatedQuery as z.infer<typeof listResultsQuerySchema>;
    const results = sessionStorage.listSessionResults({
      status: query.status,
      participantName: query.participantName,
    });
    res.json(results);
  });

  app.get("/api/staff/results/:id", requireStaff, validateParams(sessionIdParamSchema), (req, res) => {
    const { id } = req.validatedParams as { id: string };
    const result = sessionStorage.getSessionDetails(parseInt(id, 10));
    if (!result) {
      return res.status(404).json({ message: "Result not found" });
    }
    res.json(result);
  });

  app.get("/api/admin/staff", requireAdmin, adminRateLimiter, (_req, res) => {
    res.json(staffStorage.listStaff());
  });

  app.get("/api/admin/audit-logs", requireAdmin, adminRateLimiter, validateQuery(auditLogsQuerySchema), (req, res) => {
    const query = req.validatedQuery as z.infer<typeof auditLogsQuerySchema>;
    res.json(auditStorage.list(query));
  });

  app.delete("/api/admin/results/:id", requireAdmin, adminRateLimiter, validateParams(sessionIdParamSchema), (req, res) => {
    const { id } = req.validatedParams as { id: string };
    const sessionId = parseInt(id, 10);
    const session = sessionStorage.getSimulationSession(sessionId);
    if (!session) {
      return res.status(404).json({ message: "Сессия не найдена" });
    }

    const before = sessionStorage.getSessionDetails(sessionId);
    sessionStorage.deleteSessionResult(sessionId);
    recordAudit(req, {
      area: "admin",
      action: "simulation_result_deleted",
      entityType: "simulation-result",
      entityId: sessionId,
      summary: `Удалены результаты симуляции #${sessionId}`,
      before,
      after: null,
    });
    res.json({ ok: true, message: "Сессия и связанные данные удалены" });
  });

  app.put("/api/admin/settings", requireAdmin, adminRateLimiter, validateBody(adminSettingsSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof adminSettingsSchema>;
    const before = contentStorage.getSettings();
    const updated = contentStorage.updateSettings(body);
    recordAudit(req, {
      area: "admin",
      action: "settings_updated",
      entityType: "simulation-settings",
      entityId: updated?.id || before?.id || "default",
      summary: "Изменены системные параметры симуляции",
      before,
      after: updated,
    });
    res.json(updated);
  });

  app.post("/api/admin/assets", requireAdmin, heavyOperationRateLimiter, validateBody(mediaUploadSchema), (req, res, next) => {
    try {
      const body = req.validatedBody as z.infer<typeof mediaUploadSchema>;
      const upload = saveMediaUpload({
        data: body.data,
        mimeType: body.mimeType,
        originalFilename: body.originalFilename,
      });

      const asset = contentStorage.createAsset({
        name: body.name || body.originalFilename || "Медиафайл",
        kind: upload.kind,
        mimeType: body.mimeType,
        storagePath: upload.storagePath,
        originalFilename: upload.originalFilename,
        sizeBytes: upload.sizeBytes,
      });

      recordAudit(req, {
        area: "admin",
        action: "media_uploaded",
        entityType: "media-asset",
        entityId: asset.id,
        summary: `Загружен медиафайл: ${asset.name}`,
        after: asset,
        metadata: {
          mimeType: body.mimeType,
          originalFilename: body.originalFilename,
          sizeBytes: upload.sizeBytes,
        },
      });
      res.json(asset);
    } catch (error) {
      next(error);
    }
  });

  /**
   * Разбор прохождения (дебриф).
   *
   * Совместный разбор требует обеих сторон: если кто-то отключился, сервер
   * отказывает в записи. Проверять это только на клиенте нельзя — запрос
   * уходит напрямую, а объяснение, написанное в пустоту, никто не прочитает.
   */
  const assertDebriefWritable = (debrief: { mode: string; liveSessionId: string | null }) => {
    if (debrief.mode !== "joint") return null;
    const live = debrief.liveSessionId ? liveSessionService.getSessionById(debrief.liveSessionId) : null;
    if (!live) {
      return "Живая сессия не найдена — совместный разбор продолжить нельзя.";
    }
    const verdict = canContinueDebrief("joint", live.presence);
    return verdict.allowed ? null : verdict.reason || "Совместный разбор ждёт вторую сторону.";
  };

  app.get("/api/debriefs/:id", (req, res) => {
    const debrief = debriefStorage.getById(String(req.params.id));
    if (!debrief) {
      return res.status(404).json({ error: "debrief_not_found" });
    }
    const live = debrief.liveSessionId ? liveSessionService.getSessionById(debrief.liveSessionId) : null;
    const presence = live?.presence || { assessorConnected: false, studentConnected: false };
    res.json({
      debrief,
      reviews: debriefStorage.listReviews(debrief.id),
      messages: debriefStorage.listMessages(debrief.id),
      presence,
      gate: canContinueDebrief(debrief.mode, presence),
    });
  });

  app.post("/api/debriefs", requireStaff, validateBody(createDebriefSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof createDebriefSchema>;
    try {
      const debrief = debriefStorage.ensureForSession({
        sessionId: body.sessionId,
        liveSessionId: body.liveSessionId || null,
        mode: body.mode,
      });
      res.json({ debrief, reviews: debriefStorage.listReviews(debrief.id) });
    } catch (error) {
      res.status(400).json({ error: "debrief_create_failed", message: (error as Error).message });
    }
  });

  app.post("/api/debriefs/:id/reviews/:reviewId", validateBody(debriefExplanationSchema), (req, res) => {
    const debrief = debriefStorage.getById(String(req.params.id));
    if (!debrief) {
      return res.status(404).json({ error: "debrief_not_found" });
    }
    const blocked = assertDebriefWritable(debrief);
    if (blocked) {
      return res.status(409).json({ error: "debrief_waiting", message: blocked });
    }
    const body = req.validatedBody as z.infer<typeof debriefExplanationSchema>;
    debriefStorage.saveExplanation(debrief.id, String(req.params.reviewId), body.explanation.trim());
    res.json({ reviews: debriefStorage.listReviews(debrief.id), debrief: debriefStorage.getById(debrief.id) });
  });

  app.post("/api/debriefs/:id/messages", validateBody(debriefMessageSchema), (req, res) => {
    const debrief = debriefStorage.getById(String(req.params.id));
    if (!debrief) {
      return res.status(404).json({ error: "debrief_not_found" });
    }
    const blocked = assertDebriefWritable(debrief);
    if (blocked) {
      return res.status(409).json({ error: "debrief_waiting", message: blocked });
    }
    const body = req.validatedBody as z.infer<typeof debriefMessageSchema>;
    debriefStorage.addMessage({
      debriefId: debrief.id,
      author: body.author,
      authorName: body.authorName,
      text: body.text.trim(),
    });
    res.json({ messages: debriefStorage.listMessages(debrief.id) });
  });

  app.post("/api/debriefs/:id/complete", validateBody(debriefCompleteSchema), (req, res) => {
    const debrief = debriefStorage.getById(String(req.params.id));
    if (!debrief) {
      return res.status(404).json({ error: "debrief_not_found" });
    }
    const body = req.validatedBody as z.infer<typeof debriefCompleteSchema>;
    // Разбор без вывода и без действия — это «поговорили и разошлись».
    const reviews = debriefStorage.listReviews(debrief.id);
    const unanswered = reviews.filter((review) => !review.explanation.trim()).length;
    if (unanswered > 0) {
      return res.status(400).json({ error: "debrief_incomplete", unanswered });
    }
    debriefStorage.complete(debrief.id, {
      conclusion: body.conclusion.trim(),
      actionPlan: body.actionPlan.trim(),
    });
    res.json({ debrief: debriefStorage.getById(debrief.id) });
  });

  /**
   * Материалы справочника, добавленные людьми.
   *
   * Читать может любой сотрудник — справочник открыт и администратору, и
   * оценщику. Добавлять и удалять — только администратор.
   */
  app.get("/api/staff/wiki-notes", requireStaff, (_req, res) => {
    res.json({ notes: contentStorage.listWikiNotes() });
  });

  app.post("/api/admin/wiki-notes", requireAdmin, adminRateLimiter, validateBody(wikiNoteSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof wikiNoteSchema>;
    // Обязательность проверяется и здесь: форму можно обойти запросом напрямую.
    const missing = WIKI_NOTE_REQUIRED_FIELDS.filter((field) => !String(body[field] || "").trim());
    if (missing.length > 0) {
      return res.status(400).json({ error: "wiki_note_incomplete", missing });
    }
    const id = contentStorage.saveWikiNote({
      id: body.id || undefined,
      sectionId: body.sectionId,
      title: body.title.trim(),
      summary: body.summary.trim(),
      body: body.body.trim(),
      imageAssetId: body.imageAssetId,
      author: body.author?.trim() || "",
    });
    recordAudit(req, {
      area: "admin",
      action: body.id ? "wiki_note_update" : "wiki_note_create",
      entityType: "wiki_note",
      entityId: id,
      summary: `Материал справочника: ${body.title}`,
      after: { title: body.title, sectionId: body.sectionId },
    });
    res.json({ id, notes: contentStorage.listWikiNotes() });
  });

  app.delete("/api/admin/wiki-notes/:id", requireAdmin, adminRateLimiter, (req, res) => {
    const noteId = String(req.params.id);
    contentStorage.deleteWikiNote(noteId);
    recordAudit(req, {
      area: "admin",
      action: "wiki_note_delete",
      entityType: "wiki_note",
      entityId: noteId,
      summary: "Удалён материал справочника",
    });
    res.json({ notes: contentStorage.listWikiNotes() });
  });

  app.post("/api/admin/cases", requireAdmin, adminRateLimiter, validateBody(editableSimCaseSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof editableSimCaseSchema>;
    const validationIssues = validateCase(body as EditableSimCase);
    if (shouldBlockCaseSave(body.qaStatus, validationIssues, body.acceptedIssues)) {
      return res.status(400).json({ error: "case_validation_failed", issues: validationIssues });
    }
    const before = body.id ? getCaseSnapshot(body.id) : null;
    const id = contentStorage.saveCase(body as EditableSimCase);
    const after = getCaseSnapshot(id);
    recordAudit(req, {
      area: "admin",
      action: before ? "case_updated" : "case_created",
      entityType: "case",
      entityId: id,
      summary: `${before ? "Изменен" : "Создан"} кейс: ${after?.title || id}`,
      before,
      after,
    });
    res.json({ id, validationIssues });
  });

  app.post("/api/admin/cases/reorder", requireAdmin, adminRateLimiter, validateBody(adminCaseReorderSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof adminCaseReorderSchema>;
    const before = contentStorage.getPublicContent(true).cases.map((item) => ({ id: item.id, title: item.title, sortOrder: item.sortOrder }));
    contentStorage.reorderCases(body.ids);
    const after = contentStorage.getPublicContent(true).cases.map((item) => ({ id: item.id, title: item.title, sortOrder: item.sortOrder }));
    recordAudit(req, {
      area: "admin",
      action: "cases_reordered",
      entityType: "case-order",
      entityId: "all",
      summary: "Изменен порядок основных кейсов",
      before,
      after,
    });
    res.json({ ok: true });
  });

  app.delete("/api/admin/cases/:id", requireAdmin, adminRateLimiter, validateParams(stringIdParamSchema), (req, res) => {
    const { id } = req.validatedParams as z.infer<typeof stringIdParamSchema>;
    const before = getCaseSnapshot(id);
    contentStorage.deleteCase(id);
    recordAudit(req, {
      area: "admin",
      action: "case_deleted",
      entityType: "case",
      entityId: id,
      summary: `Удален кейс: ${before?.title || id}`,
      before,
      after: null,
    });
    res.json({ ok: true });
  });

  app.post("/api/admin/chats", requireAdmin, adminRateLimiter, validateBody(editableChatSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof editableChatSchema>;
    const before = body.id ? getChatSnapshot(body.id) : null;
    const id = contentStorage.saveMessengerChat(body);
    const after = getChatSnapshot(id);
    recordAudit(req, {
      area: "admin",
      action: before ? "chat_updated" : "chat_created",
      entityType: "chat",
      entityId: id,
      summary: `${before ? "Изменен" : "Создан"} чат: ${after?.name || id}`,
      before,
      after,
    });
    res.json({ id });
  });

  app.delete("/api/admin/chats/:id", requireAdmin, adminRateLimiter, validateParams(stringIdParamSchema), (req, res) => {
    const { id } = req.validatedParams as z.infer<typeof stringIdParamSchema>;
    const before = getChatSnapshot(id);
    contentStorage.deleteMessengerChat(id);
    recordAudit(req, {
      area: "admin",
      action: "chat_deleted",
      entityType: "chat",
      entityId: id,
      summary: `Удален чат: ${before?.name || id}`,
      before,
      after: null,
    });
    res.json({ ok: true });
  });

  app.post("/api/admin/email-cases", requireAdmin, adminRateLimiter, validateBody(editableEmailCaseSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof editableEmailCaseSchema>;
    const before = body.id ? getEmailSnapshot(body.id) : null;
    const id = contentStorage.saveEmailCase(body as EditableEmailCase);
    const after = getEmailSnapshot(id);
    recordAudit(req, {
      area: "admin",
      action: before ? "email_updated" : "email_created",
      entityType: "email",
      entityId: id,
      summary: `${before ? "Изменено" : "Создано"} письмо: ${after?.subject || id}`,
      before,
      after,
    });
    res.json({ id });
  });

  app.post("/api/admin/messenger-cases", requireAdmin, adminRateLimiter, validateBody(editableMessengerCaseSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof editableMessengerCaseSchema>;
    const before = body.id ? getMessengerSnapshot(body.id) : null;
    const id = contentStorage.saveMessengerCase(body as EditableMessengerCase);
    const after = getMessengerSnapshot(id);
    recordAudit(req, {
      area: "admin",
      action: before ? "messenger_updated" : "messenger_created",
      entityType: "messenger",
      entityId: id,
      summary: `${before ? "Изменено" : "Создано"} сообщение: ${after?.senderName || id}`,
      before,
      after,
    });
    res.json({ id });
  });

  app.post("/api/admin/video-cases", requireAdmin, adminRateLimiter, validateBody(editableVideoCaseSchema), (req, res) => {
    const body = req.validatedBody as z.infer<typeof editableVideoCaseSchema>;
    const before = body.id ? getVideoSnapshot(body.id) : null;
    const id = contentStorage.saveVideoCase(body as EditableVideoCase);
    const after = getVideoSnapshot(id);
    recordAudit(req, {
      area: "admin",
      action: before ? "video_updated" : "video_created",
      entityType: "video",
      entityId: id,
      summary: `${before ? "Изменено" : "Создано"} видео: ${after?.title || id}`,
      before,
      after,
    });
    res.json({ id });
  });

  app.delete("/api/admin/channel-items/:id", requireAdmin, adminRateLimiter, validateParams(stringIdParamSchema), (req, res) => {
    const { id } = req.validatedParams as z.infer<typeof stringIdParamSchema>;
    const before = getChannelEntitySnapshot(id);
    contentStorage.deleteChannelItem(id);
    recordAudit(req, {
      area: "admin",
      action: `${before.entityType}_deleted`,
      entityType: before.entityType,
      entityId: id,
      summary: `Удален элемент канала: ${id}`,
      before: before.value,
      after: null,
    });
    res.json({ ok: true });
  });

  app.post("/api/export-pdf", heavyOperationRateLimiter, validateBody(pdfExportSchema), requireAuthorizedExport, async (req, res, next) => {
    try {
      const payload = req.validatedBody as z.infer<typeof pdfExportSchema>;

      const scriptPath = path.resolve(__dirname, "generate_pdf.py");
      if (!fs.existsSync(scriptPath)) {
        next(internalApiError(
          "PDF_EXPORT_FAILED",
          "Не удалось сформировать PDF.",
          new Error(`PDF generator not found: ${scriptPath}`),
        ));
        return;
      }

      const pdf = await generatePdfBuffer(payload, scriptPath);

      const dateStr = new Date().toISOString().slice(0, 10);
      const safeName = `report_${dateStr}.pdf`;
      const utf8Name = encodeURIComponent(`${getPdfFilenamePart(payload.participantName)}_${dateStr}.pdf`);

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}"; filename*=UTF-8''${utf8Name}`);
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
      res.setHeader("Pragma", "no-cache");
      res.send(pdf);
    } catch (error) {
      next(internalApiError(
        "PDF_EXPORT_FAILED",
        "Не удалось сформировать PDF.",
        error,
      ));
    }
  });

  // «Связаться с пользователем» — оценщик пишет участнику на его корпоративную почту.
  app.post("/api/staff/mail/contact-participant", requireStaff, heavyOperationRateLimiter, validateBody(contactParticipantMailSchema), async (req, res, next) => {
    try {
      const body = req.validatedBody as z.infer<typeof contactParticipantMailSchema>;
      const staff = req.session.staff;
      await sendContactParticipantMail({
        to: body.to,
        participantName: body.participantName,
        evaluatorName: staff?.displayName || "",
        subject: body.subject,
        message: body.message,
      });
      recordAudit(req, {
        area: "evaluator",
        action: "participant_contacted",
        actor: staff || null,
        entityType: "mail",
        summary: `Письмо участнику ${body.participantName} (${body.to})`,
      });
      res.json({ ok: true });
    } catch (error) {
      if (error instanceof FeedbackMailNotConfiguredError) {
        res.status(503).json({ message: "Почта не настроена. Сообщите администратору.", code: "MAIL_NOT_CONFIGURED" });
        return;
      }
      next(internalApiError("MAIL_CONTACT_FAILED", "Не удалось отправить письмо участнику.", error));
    }
  });

  // «Отправить обратную связь на почту» — итоги/отчёт участнику; PDF формируется тем же генератором, что и /api/export-pdf.
  app.post("/api/staff/mail/send-results", requireStaff, heavyOperationRateLimiter, validateBody(sendResultsMailSchema), async (req, res, next) => {
    try {
      const body = req.validatedBody as z.infer<typeof sendResultsMailSchema>;
      const staff = req.session.staff;

      const scriptPath = path.resolve(__dirname, "generate_pdf.py");
      if (!fs.existsSync(scriptPath)) {
        next(internalApiError("PDF_EXPORT_FAILED", "Не удалось сформировать PDF.", new Error(`PDF generator not found: ${scriptPath}`)));
        return;
      }
      const pdf = await generatePdfBuffer(body.pdfPayload, scriptPath);
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = `${getPdfFilenamePart(body.participantName)}_${dateStr}.pdf`;

      await sendResultsMail({
        to: body.to,
        participantName: body.participantName,
        evaluatorName: staff?.displayName || "",
        summary: body.summary,
        attachments: [{ filename, content: pdf }],
      });
      recordAudit(req, {
        area: "evaluator",
        action: "results_mailed",
        actor: staff || null,
        entityType: "mail",
        summary: `Результаты отправлены участнику ${body.participantName} (${body.to})`,
      });
      res.json({ ok: true });
    } catch (error) {
      if (error instanceof FeedbackMailNotConfiguredError) {
        res.status(503).json({ message: "Почта не настроена. Сообщите администратору.", code: "MAIL_NOT_CONFIGURED" });
        return;
      }
      next(internalApiError("MAIL_RESULTS_FAILED", "Не удалось отправить результаты на почту.", error));
    }
  });

  // «Назначить обучение на определённую дату».
  app.post("/api/staff/mail/schedule-training", requireStaff, heavyOperationRateLimiter, validateBody(scheduleTrainingMailSchema), async (req, res, next) => {
    try {
      const body = req.validatedBody as z.infer<typeof scheduleTrainingMailSchema>;
      const staff = req.session.staff;
      await sendTrainingScheduleMail({
        to: body.to,
        participantName: body.participantName,
        evaluatorName: staff?.displayName || "",
        trainingDate: body.trainingDate,
        note: body.note,
      });
      recordAudit(req, {
        area: "evaluator",
        action: "training_scheduled_mail_sent",
        actor: staff || null,
        entityType: "mail",
        summary: `Уведомление об обучении отправлено ${body.participantName} (${body.to}) на ${body.trainingDate}`,
      });
      res.json({ ok: true });
    } catch (error) {
      if (error instanceof FeedbackMailNotConfiguredError) {
        res.status(503).json({ message: "Почта не настроена. Сообщите администратору.", code: "MAIL_NOT_CONFIGURED" });
        return;
      }
      next(internalApiError("MAIL_TRAINING_FAILED", "Не удалось отправить уведомление об обучении.", error));
    }
  });

  app.post("/api/export-xlsx", heavyOperationRateLimiter, validateBody(excelExportSchema), requireAuthorizedExport, (req, res, next) => {
    try {
      const body = req.validatedBody as z.infer<typeof excelExportSchema>;
      const sheets = Array.isArray(body.sheets) ? body.sheets : [];
      if (sheets.length === 0) {
        return res.status(400).json({ message: "Не переданы листы для экспорта" });
      }

      const workbook = buildWorkbookBuffer({
        sheets: sheets.map((sheet: any, index: number) => ({
          name: typeof sheet?.name === "string" ? sheet.name : `Лист ${index + 1}`,
          rows: Array.isArray(sheet?.rows) ? sheet.rows : [],
        })),
      });

      const dateStr = new Date().toISOString().slice(0, 10);
      const safeName = `results_${dateStr}.xlsx`;

      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
      res.setHeader("Pragma", "no-cache");
      res.send(workbook);
    } catch (error) {
      next(internalApiError(
        "XLSX_EXPORT_FAILED",
        "Не удалось сформировать Excel.",
        error,
      ));
    }
  });

  return httpServer;
}
