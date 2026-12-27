import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import type { NextFunction, Request, Response } from "express";
import { csrfProtection, generateCsrfToken } from "../server/middleware/csrf";
import {
  clearFailedAttempts,
  getFailedLoginAttemptState,
  loginFailedAttemptLimiter,
  recordFailedLogin,
} from "../server/middleware/rate-limiter";
import {
  adminCaseReorderSchema,
  addSessionAnswerSchema,
  addSessionMetricsSchema,
  adminSettingsSchema,
  auditLogsQuerySchema,
  createSimulationSessionSchema,
  decideSchema,
  editableSimCaseSchema,
  excelExportSchema,
  listResultsQuerySchema,
  liveRecoverSessionParamSchema,
  patchSessionSchema,
  pdfExportSchema,
  safeParse,
  sessionIdParamSchema,
  staffElevationBodySchema,
  upsertSessionResultSchema,
} from "../server/middleware/validation";
import { createMediaNotFoundHandler } from "../server/media-static";
import {
  ApiError,
  apiErrorHandler,
  internalApiError,
} from "../server/middleware/error-handler";

const requiredFiles = [
  "package.json",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.staging.yml",
  "docker-compose.prod.yml",
  ".env.example",
  "client/src/App.tsx",
  "server/index.ts",
  "shared/schema.ts",
];

const missing = requiredFiles.filter((file) => !existsSync(file));
if (missing.length > 0) {
  throw new Error(`Missing required files: ${missing.join(", ")}`);
}

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
for (const scriptName of ["build", "check", "lint", "test"]) {
  if (!packageJson.scripts?.[scriptName]) {
    throw new Error(`Missing npm script: ${scriptName}`);
  }
}

type MediaAssetFile = {
  name: string;
  mimeType: string;
  storagePath: string;
};

function normalizeMediaStoragePath(storagePath: string) {
  const normalized = storagePath.replace(/\\/g, "/");
  const parts = normalized.split("/");
  assertCondition(
    normalized.length > 0 && !path.isAbsolute(normalized) && !parts.includes(".."),
    `Unsafe media storage path: ${storagePath}`,
  );

  return normalized;
}

function resolveMediaStoragePath(storagePath: string) {
  const normalized = normalizeMediaStoragePath(storagePath);
  if (normalized.startsWith("library/")) {
    return path.resolve("attached_assets", normalized.slice("library/".length));
  }

  if (normalized.startsWith("uploads/")) {
    return path.resolve("uploads", normalized.slice("uploads/".length));
  }

  throw new Error(`Unsupported media storage path: ${storagePath}`);
}

function detectMediaMime(filePath: string) {
  const bytes = readFileSync(filePath);
  if (bytes.length >= 8 && bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") {
    return "image/png";
  }

  if (bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp") {
    return "video/mp4";
  }

  if (
    (bytes.length >= 3 && bytes.subarray(0, 3).toString("ascii") === "ID3") ||
    (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return "audio/mpeg";
  }

  return "unknown";
}

function assertMediaFileExists(asset: MediaAssetFile, source: string) {
  const filePath = resolveMediaStoragePath(asset.storagePath);
  assertCondition(existsSync(filePath), `${source} references missing media file: ${asset.storagePath}`);

  const detectedMime = detectMediaMime(filePath);
  const expectedMime = asset.mimeType;
  if (["audio/mpeg", "image/png", "video/mp4"].includes(expectedMime)) {
    assertCondition(
      detectedMime === expectedMime,
      `${source} media type mismatch for ${asset.storagePath}: expected ${expectedMime}, got ${detectedMime}`,
    );
  }
}

function loadBootstrapMediaAssets() {
  const raw = JSON.parse(readFileSync("script/bootstrap-content.json", "utf8")) as { assets?: MediaAssetFile[] };
  return raw.assets || [];
}

function loadLocalDatabaseMediaAssets() {
  if (!existsSync("data.db")) {
    return [];
  }

  const sqlite = new Database("data.db", { readonly: true });
  try {
    return sqlite.prepare(`
      select name, mime_type as mimeType, storage_path as storagePath
      from media_assets
      order by storage_path
    `).all() as MediaAssetFile[];
  } finally {
    sqlite.close();
  }
}

function runMediaAssetFileChecks() {
  for (const asset of loadBootstrapMediaAssets()) {
    assertMediaFileExists(asset, "Bootstrap content");
  }

  for (const asset of loadLocalDatabaseMediaAssets()) {
    assertMediaFileExists(asset, "Local data.db");
  }
}

runMediaAssetFileChecks();

function runAdminRouteContractChecks() {
  const routesSource = readFileSync("server/routes.ts", "utf8");

  assertCondition(routesSource.includes('app.get("/api/health"'), "Admin acceptance requires the health endpoint");
  assertCondition(routesSource.includes('app.get("/api/admin/staff"'), "Admin acceptance requires staff list endpoint");
  assertCondition(
    routesSource.includes('"/api/staff/elevate"'),
    "Evaluator acceptance requires protected admin elevation endpoint",
  );
  assertCondition(
    routesSource.includes('app.delete("/api/admin/results/:id"'),
    "Admin acceptance requires result deletion endpoint",
  );
  assertCondition(
    routesSource.includes('app.get("/api/admin/audit-logs"'),
    "Admin acceptance requires protected audit log endpoint",
  );
  assertCondition(routesSource.includes('app.post("/api/export-pdf"'), "Admin acceptance requires PDF export endpoint");
  assertCondition(routesSource.includes('app.post("/api/export-xlsx"'), "Admin acceptance requires XLSX export endpoint");
  assertCondition(
    !/api\/export-json|exportJson|export-json/i.test(routesSource),
    "JSON export endpoint must not be exposed",
  );
}

async function runAdminStorageAcceptanceChecks() {
  const previousEnv = {
    SQLITE_PATH: process.env.SQLITE_PATH,
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    ADMIN_DISPLAY_NAME: process.env.ADMIN_DISPLAY_NAME,
    EVALUATOR_USERNAME: process.env.EVALUATOR_USERNAME,
    EVALUATOR_PASSWORD: process.env.EVALUATOR_PASSWORD,
    EVALUATOR_DISPLAY_NAME: process.env.EVALUATOR_DISPLAY_NAME,
  };
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "dns-task023-"));

  process.env.SQLITE_PATH = path.join(tempDir, "acceptance.db");
  process.env.ADMIN_USERNAME = "task023-admin";
  process.env.ADMIN_PASSWORD = "Task023Admin!";
  process.env.ADMIN_DISPLAY_NAME = "Task 023 Admin";
  process.env.EVALUATOR_USERNAME = "task023-evaluator";
  process.env.EVALUATOR_PASSWORD = "Task023Evaluator!";
  process.env.EVALUATOR_DISPLAY_NAME = "Task 023 Evaluator";

  const { sqlite } = await import("../server/db");
  try {
    const { runMigrations } = await import("../server/migrations");
    runMigrations(sqlite);

    const { staffStorage } = await import("../server/staff-storage");
    const { sessionStorage } = await import("../server/session-storage");
    const { auditStorage } = await import("../server/audit-storage");
    const { contentStorage } = await import("../server/content-storage");

    await staffStorage.ensureDefaults();
    const staff = staffStorage.listStaff();
    assertCondition(staff.admins.length === 1, "Admin staff list must include the seeded admin account");
    assertCondition(staff.evaluators.length === 1, "Admin staff list must include the seeded evaluator account");
    assertCondition(staff.admins[0]?.role === "admin", "Admin staff list must preserve admin role");
    assertCondition(staff.evaluators[0]?.role === "evaluator", "Admin staff list must preserve evaluator role");
    assertCondition(!("passwordHash" in (staff.admins[0] || {})), "Admin staff list must not expose password hashes");
    assertCondition(!("passwordHash" in (staff.evaluators[0] || {})), "Evaluator staff list must not expose password hashes");
    assertCondition(
      Boolean(await staffStorage.authenticate({ role: "admin", username: "task023-admin", password: "Task023Admin!" })),
      "Seeded admin account must authenticate in the acceptance database",
    );
    assertCondition(
      Boolean(await staffStorage.authenticate({ role: "evaluator", username: "task023-evaluator", password: "Task023Evaluator!" })),
      "Seeded evaluator account must authenticate in the acceptance database",
    );
    assertCondition(
      (await staffStorage.authenticateAdminByPassword("Task023Admin!"))?.role === "admin",
      "Existing admin password must authorize evaluator role elevation",
    );
    assertCondition(
      (await staffStorage.authenticateAdminByPassword("Task023Evaluator!")) === null,
      "Evaluator password must not authorize admin role elevation",
    );

    contentStorage.saveCase({
      id: "TASK-CYCLE-META",
      title: "Cycle metadata acceptance",
      description: "Checks nested case persistence",
      primaryCompetencies: [],
      secondaryCompetencies: [],
      trigger: { type: "message", source: "Acceptance", text: "Start" },
      zones_affected: ["торговый_зал"],
      cycles: [{
        id: "TASK-CYCLE-META-C1",
        cycle: 1,
        title: "Escalation",
        description: "Full nested case",
        source: "Store manager",
        situation: "Acceptance situation",
        zonesAffected: ["склад"],
        timing: { decisionDeadlineSeconds: 240, reminderIntervalSeconds: 60 },
        status: "active",
        isFinal: true,
        priority: "critical",
        criticality: "risk",
        imageAssetId: null,
        audioAssetId: null,
        signal: { type: "message", content: "Acceptance signal" },
        options: [],
      }],
      imageAssetId: null,
      audioAssetId: null,
      timing: { decisionDeadlineSeconds: 300, reminderIntervalSeconds: 60 },
      sortOrder: 1,
      isActive: true,
    });
    const persistedCase = contentStorage.getPublicContent(true).cases.find((item) => item.id === "TASK-CYCLE-META");
    const persistedCycle = persistedCase?.cycles[0];
    assertCondition(persistedCycle?.title === "Escalation", "Cycle title must survive persistence");
    assertCondition(persistedCycle?.source === "Store manager", "Cycle source must survive persistence");
    assertCondition(persistedCycle?.timing?.decisionDeadlineSeconds === 240, "Cycle timing must survive persistence");
    assertCondition(persistedCycle?.zonesAffected?.[0] === "склад", "Cycle zones must survive persistence");
    assertCondition(persistedCycle?.isFinal === true, "Cycle final flag must survive persistence");
    assertCondition(persistedCycle?.priority === "critical", "Cycle priority must survive persistence");
    assertCondition(persistedCycle?.criticality === "risk", "Cycle criticality must survive persistence");

    const { validateCase, shouldBlockCaseSave } = await import("../shared/case-validation");
    const incompleteDossierCase = {
      id: "TASK-030-DOSSIER-INCOMPLETE",
      title: "Dossier gate acceptance",
      description: "Checks the 4 auto-checks gate",
      primaryCompetencies: [],
      secondaryCompetencies: [],
      trigger: { type: "message" as const, source: "Acceptance", text: "Start" },
      zones_affected: [],
      cycles: [{
        id: "TASK-030-DOSSIER-INCOMPLETE-C1",
        cycle: 1,
        situation: "Situation",
        signal: { type: "message" as const, content: "Signal" },
        options: [
          { id: "OPT-1", level: 1, text: "Option one", score: 1, effects: { queue: 0, conversion: 0, morale: 0, revenue_impact: 0, delivery_status: 0 }, competency_scores: {} },
        ],
      }],
      imageAssetId: null,
      imageUrl: null,
      audioAssetId: null,
      audioUrl: null,
      sortOrder: 2,
      isActive: true,
    };
    const gateIssues = validateCase(incompleteDossierCase as Parameters<typeof validateCase>[0]);
    assertCondition(
      gateIssues.some((issue) => issue.check === "diagnostics") && gateIssues.some((issue) => issue.check === "effect_reality"),
      "Case missing dossier and real effects must fail diagnostics and effect_reality checks",
    );

    contentStorage.saveCase({
      id: "TASK-030-DOSSIER-COMPLETE",
      title: "Dossier persistence acceptance",
      description: "Checks case dossier persists end to end",
      primaryCompetencies: [],
      secondaryCompetencies: [],
      trigger: { type: "message", source: "Acceptance", text: "Start" },
      zones_affected: [],
      cycles: [{
        id: "TASK-030-DOSSIER-COMPLETE-C1",
        cycle: 1,
        situation: "Situation",
        signal: { type: "message", content: "Signal" },
        options: [
          { id: "OPT-2", level: 1, text: "Option one", score: 1, effects: { queue: 5, conversion: 0, morale: 0, revenue_impact: 0, delivery_status: 0 }, competency_scores: { planning: 1 } },
        ],
      }],
      businessProblem: "Test business problem",
      hiddenCause: "Root cause",
      dataPoints: [{ label: "Report", costToRequest: null }],
      falseTrails: ["Distraction"],
      qaStatus: "ready_prototype",
      imageAssetId: null,
      audioAssetId: null,
      sortOrder: 3,
      isActive: true,
    });
    const persistedDossierCase = contentStorage.getPublicContent(true).cases.find((item) => item.id === "TASK-030-DOSSIER-COMPLETE");
    assertCondition(persistedDossierCase?.hiddenCause === "Root cause", "Hidden cause must survive persistence");
    assertCondition(persistedDossierCase?.dataPoints?.[0]?.label === "Report", "Data point content must survive persistence");
    assertCondition(persistedDossierCase?.falseTrails?.[0] === "Distraction", "False trail content must survive persistence");
    assertCondition(persistedDossierCase?.qaStatus === "ready_prototype", "QA status must survive persistence");

    // Осознанно принятое замечание должно пережить сохранение: без записи в saveCase
    // обоснование терялось при перезагрузке, и замечание снова блокировало кейс.
    contentStorage.saveCase({
      ...(persistedDossierCase as Parameters<typeof contentStorage.saveCase>[0]),
      acceptedIssues: [
        {
          check: "effect_reality",
          cycleId: "TASK-030-DOSSIER-COMPLETE-C1",
          optionId: "OPT-2",
          reason: "В этом варианте бездействие и должно быть без последствий",
          acceptedForMessage: "Вариант \"OPT-2\": все эффекты на состояние равны нулю",
        },
      ],
    });
    const persistedAccepted = contentStorage
      .getPublicContent(true)
      .cases.find((item) => item.id === "TASK-030-DOSSIER-COMPLETE");
    assertCondition(
      persistedAccepted?.acceptedIssues?.length === 1,
      "Accepted issue must survive persistence",
    );
    assertCondition(
      persistedAccepted?.acceptedIssues?.[0]?.reason?.startsWith("В этом варианте"),
      "Accepted issue reason must survive persistence — without it the author's justification is lost",
    );
    assertCondition(
      persistedAccepted?.acceptedIssues?.[0]?.optionId === "OPT-2",
      "Accepted issue must keep its option binding — otherwise acceptance stops being addressable",
    );

    // Контракт гейта на уровне обработчика: без этой проверки удаление гейта из routes.ts
    // не уронило бы ни один тест — валидация и сохранение покрыты по отдельности.
    const gateHandler = (body: Parameters<typeof validateCase>[0] & { qaStatus?: string }) => {
      const validationIssues = validateCase(body);
      if (shouldBlockCaseSave(body.qaStatus, validationIssues)) {
        return { status: 400, payload: { error: "case_validation_failed", issues: validationIssues } };
      }
      return { status: 200, payload: { id: body.id, validationIssues } };
    };

    const defectiveReadyCase = { ...incompleteDossierCase, qaStatus: "ready_launch" } as Parameters<typeof gateHandler>[0];
    const blocked = gateHandler(defectiveReadyCase);
    assertCondition(blocked.status === 400, "Gate must reject a defective case marked ready for launch");
    assertCondition(
      (blocked.payload as { error?: string }).error === "case_validation_failed",
      "Gate rejection must name the validation failure",
    );

    const defectiveDraft = { ...incompleteDossierCase, qaStatus: "draft" } as Parameters<typeof gateHandler>[0];
    const allowed = gateHandler(defectiveDraft);
    assertCondition(allowed.status === 200, "Gate must let a defective draft through");
    assertCondition(
      Array.isArray((allowed.payload as { validationIssues?: unknown }).validationIssues)
        && ((allowed.payload as { validationIssues: unknown[] }).validationIssues.length > 0),
      "A saved draft must carry its validation issues back to the author",
    );

    const legacyClientCase = { ...incompleteDossierCase } as Parameters<typeof gateHandler>[0];
    delete legacyClientCase.qaStatus;
    assertCondition(
      gateHandler(legacyClientCase).status === 200,
      "Existing admin clients that never send qaStatus must keep working",
    );

    const auditRequest = {
      session: {
        staff: {
          id: staff.admins[0].id,
          username: staff.admins[0].username,
          displayName: staff.admins[0].displayName,
          role: "admin",
        },
      },
      headers: { "user-agent": "TASK-031 acceptance" },
      ip: "127.0.0.31",
      socket: { remoteAddress: "127.0.0.31" },
      get(name: string) {
        return name.toLowerCase() === "user-agent" ? "TASK-031 acceptance" : undefined;
      },
    } as unknown as Request;

    auditStorage.record(auditRequest, {
      area: "admin",
      action: "settings_updated",
      entityType: "simulation-settings",
      entityId: "1",
      summary: "TASK-031 audit acceptance",
      before: { signalInterval: 40, password: "must-not-be-stored" },
      after: { signalInterval: 60, passwordHash: "must-not-be-stored" },
      metadata: { csrfToken: "must-not-be-stored" },
    });
    const auditResult = auditStorage.list({
      area: "admin",
      actor: staff.admins[0].username,
      action: "settings_updated",
      limit: 50,
      offset: 0,
    });
    assertCondition(auditResult.total === 1, "Audit storage must filter administrator changes");
    assertCondition(auditResult.items[0]?.ipAddress === "127.0.0.31", "Audit storage must preserve request IP");
    assertCondition(
      auditResult.items[0]?.changedFields.includes("signalInterval"),
      "Audit storage must list changed data fields",
    );
    const serializedAudit = JSON.stringify(auditResult.items[0]);
    assertCondition(!serializedAudit.includes("must-not-be-stored"), "Audit storage must redact passwords and security tokens");
    assertCondition(serializedAudit.includes("[REDACTED]"), "Audit storage must mark redacted sensitive values");

    const { requireAdmin } = await import("../server/route-utils");
    const deniedRequest = {
      ...auditRequest,
      method: "GET",
      path: "/api/admin/audit-logs",
      session: {
        staff: {
          id: staff.evaluators[0].id,
          username: staff.evaluators[0].username,
          displayName: staff.evaluators[0].displayName,
          role: "evaluator",
        },
      },
    } as unknown as Request;
    let deniedStatus = 200;
    let deniedNextCalled = false;
    const deniedResponse = {
      status(code: number) {
        deniedStatus = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Response;
    requireAdmin(deniedRequest, deniedResponse, (() => {
      deniedNextCalled = true;
    }) as NextFunction);
    assertCondition(deniedStatus === 403, "Evaluator access to administrator routes must remain forbidden");
    assertCondition(!deniedNextCalled, "Denied administrator access must not continue to the route handler");
    const deniedAudit = auditStorage.list({
      area: "security",
      actor: staff.evaluators[0].username,
      action: "admin_access_denied",
      outcome: "failure",
      limit: 50,
      offset: 0,
    });
    assertCondition(deniedAudit.total === 1, "Denied administrator access must be written to the security journal");
    assertCondition(
      deniedAudit.items[0]?.entityId === "/api/admin/audit-logs",
      "Denied administrator access must identify the protected route",
    );

    const now = new Date().toISOString();
    const session = sessionStorage.createSimulationSession({
      participantId: null,
      participantName: "Task 023 Participant",
      evaluatorAccountId: null,
      evaluatorName: "Task 023 Admin",
      difficulty: "medium",
      selectedCaseIdsJson: JSON.stringify(["CASE-01"]),
      enabledChannelsJson: JSON.stringify({ audio: true, email: true, messenger: true, video: false }),
      manualSelection: false,
      timeLimit: 60,
      isTestMode: true,
      speedMultiplier: 1,
      startedAt: now,
      completedAt: now,
      technicalStatus: "completed",
    });

    sessionStorage.addSessionAnswer({
      sessionId: session.id,
      sourceType: "main_case",
      contentId: "CASE-01",
      caseTitle: "Task 023 Case",
      cycle: 1,
      optionLevel: 3,
      optionText: "Acceptance answer",
      score: 4,
      rawEffectsJson: JSON.stringify({ queue: -1 }),
      competencyScoresJson: JSON.stringify({ planning: 4 }),
      detailsJson: JSON.stringify({ baseScore: 4 }),
      timestamp: now,
      simTime: "09:10",
    });
    sessionStorage.addSessionMetrics({
      sessionId: session.id,
      timestamp: now,
      queue: 10,
      conversion: 50,
      morale: 70,
      revenueImpact: 100,
      deliveryStatus: 5,
    });
    sessionStorage.upsertSessionResult({
      sessionId: session.id,
      totalScore: 42,
      averageScore: 4,
      competencyAveragesJson: JSON.stringify({ planning: 4 }),
      finalMetricsJson: JSON.stringify({ queue: 10 }),
      timersJson: JSON.stringify([]),
      pausesJson: JSON.stringify([]),
      exportedAt: now,
    });

    assertCondition(sessionStorage.getSessionDetails(session.id) !== null, "Acceptance session must be readable before deletion");
    sessionStorage.deleteSessionResult(session.id);
    assertCondition(sessionStorage.getSimulationSession(session.id) === undefined, "Result deletion must remove the session row");
    assertCondition(sessionStorage.getSessionAnswers(session.id).length === 0, "Result deletion must remove session answers");
    assertCondition(sessionStorage.getSessionMetrics(session.id).length === 0, "Result deletion must remove session metrics");
    assertCondition(sessionStorage.getSessionResult(session.id) === undefined, "Result deletion must remove session result");

    await runLiveSessionRecoveryAcceptanceChecks(sqlite, tempDir);
    await runConcurrentLiveSessionAcceptanceChecks(sqlite, tempDir);
  } finally {
    sqlite.close();
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    rmSync(tempDir, { recursive: true, force: true });
  }
}

runAdminRouteContractChecks();

async function runLiveSessionRecoveryAcceptanceChecks(sqlite: Database.Database, tempDir: string) {
  const { LiveSessionService, normalizeLiveAccessCode } = await import("../server/live-session-service");
  const storePath = path.join(tempDir, "live-sessions.json");
  const service = new LiveSessionService({ sqlite, storePath });
  const sessionInput = {
    assessorName: "Task 024 Assessor",
    participantName: "Task 024 Participant",
    participantRole: "Deputy store manager",
    difficulty: "medium" as const,
    selectedCaseIds: ["CASE-01"],
    selectedChannelItemIds: { email: ["EMAIL-01"], messenger: [], video: [] },
    manualSelection: true,
    repeatCases: false,
    timeLimit: 60,
    isTestMode: true,
    speedMultiplier: 1,
    enabledChannels: { audio: true, email: true, messenger: true, video: false },
    initialMetrics: {
      customersInStore: 12,
      avgCheck: 0,
      conversion: 44,
      nps: 3.3,
      pickupSpeed: 18,
      warehouseLoad: 21,
      teamMorale: 7,
      dailyRevenue: 10000,
    },
  };

  const config = service.createSession(sessionInput);
  assertCondition(config.liveSessionId.length > 0, "Live session creation must assign a stable id");
  assertCondition(/^[A-Z0-9]{6}$/.test(config.accessCode), "Live session creation must assign a six-character access code");
  assertCondition(
    normalizeLiveAccessCode(` ${config.accessCode.toLowerCase()} `) === config.accessCode,
    "Live access codes must normalize case and whitespace",
  );
  assertCondition(service.getSessionByAccessCode(config.accessCode.toLowerCase())?.config.liveSessionId === config.liveSessionId, "Live session lookup must normalize access codes");

  const rejectedSync = service.syncStudentState(config.liveSessionId, "WRONG1", { status: "running" });
  assertCondition(rejectedSync === null, "Live session student sync must reject mismatched access codes");

  const snapshot = {
    liveSessionId: config.liveSessionId,
    updatedAt: Date.now(),
    state: {
      sessionId: 24024,
      isRunning: true,
      isPaused: false,
      isCompleted: false,
      elapsedSeconds: 180,
      timeRemaining: 3420,
      decisions: [
        { score: 4, caseTitle: "Task 024 Case" },
        { score: 5, caseTitle: "Task 024 Follow-up" },
      ],
    },
  };

  const synced = service.syncStudentState(config.liveSessionId, config.accessCode.toLowerCase(), {
    snapshot,
    status: "running",
  });
  assertCondition(synced?.status === "running", "Live session student sync must move the session to running");
  assertCondition(synced?.presence.studentConnected === true, "Live session student sync must mark student presence");
  assertCondition((synced?.snapshot?.state as any)?.elapsedSeconds === 180, "Live session student sync must store snapshots");

  const summary = service.listSessions()[0];
  assertCondition(summary?.runtimeSessionId === 24024, "Live session monitor summary must expose runtime session id");
  assertCondition(summary?.decisionsCount === 2, "Live session monitor summary must count decisions from snapshot");
  assertCondition(summary?.currentAverageScore === 4.5, "Live session monitor summary must average snapshot decision scores");
  assertCondition(summary?.progressPercent === 5, "Live session monitor summary must derive progress from elapsed time");

  service.flushPersistence();
  const persistedRows = sqlite.prepare("SELECT payload FROM app_live_sessions").all() as Array<{ payload: string }>;
  assertCondition(persistedRows.length === 1, "Running live sessions must persist to SQLite");
  assertCondition(!existsSync(storePath), "Running live sessions must not recreate the legacy JSON store");

  const restarted = new LiveSessionService({ sqlite, storePath });
  restarted.restorePersistedSessions();
  const restored = restarted.getSessionById(config.liveSessionId);
  assertCondition(restored?.status === "running", "Restarted service must restore running live sessions");
  assertCondition(restored?.presence.assessorConnected === false, "Restored live session assessor presence must start disconnected");
  assertCondition(restored?.presence.studentConnected === false, "Restored live session student presence must start disconnected");
  assertCondition(restored?.config.accessCode === config.accessCode, "Restored live session must preserve access code");
  assertCondition((restored?.snapshot?.state as any)?.sessionId === 24024, "Restored live session must preserve snapshot state");
  assertCondition(
    restarted.getSessionByAccessCode(config.accessCode.toLowerCase())?.config.liveSessionId === config.liveSessionId,
    "Restarted service must restore access-code lookup",
  );

  const completed = restarted.syncStudentState(config.liveSessionId, config.accessCode, {
    status: "completed",
    snapshot: {
      ...snapshot,
      updatedAt: Date.now(),
      state: {
        ...snapshot.state,
        isCompleted: true,
      },
    },
  });
  assertCondition(completed?.status === "completed", "Live session completion must be recorded");
  const blockedRegression = restarted.syncStudentState(config.liveSessionId, config.accessCode, { status: "running" });
  assertCondition(blockedRegression?.status === "completed", "Completed live sessions must not regress to running");

  restarted.flushPersistence();
  const remainingRows = sqlite.prepare("SELECT payload FROM app_live_sessions").all() as Array<{ payload: string }>;
  assertCondition(remainingRows.length === 0, "Completed live sessions must not persist as active restart candidates");
  assertCondition(!existsSync(storePath), "Completed live sessions must not recreate the legacy JSON store");

  const afterCompletedRestart = new LiveSessionService({ sqlite, storePath });
  afterCompletedRestart.restorePersistedSessions();
  assertCondition(
    afterCompletedRestart.getSessionById(config.liveSessionId) === null,
    "Restarted service must not restore completed live sessions",
  );
}

async function runConcurrentLiveSessionAcceptanceChecks(sqlite: Database.Database, tempDir: string) {
  const { LiveSessionService } = await import("../server/live-session-service");
  const storePath = path.join(tempDir, "concurrent-live-sessions.json");
  const service = new LiveSessionService({ sqlite, storePath });
  const sessionCount = 10;
  const configs = Array.from({ length: sessionCount }, (_, index) =>
    service.createSession({
      assessorName: "Task 027 Assessor",
      participantName: `Task 027 Participant ${index + 1}`,
      participantRole: "Deputy store manager",
      difficulty: "medium",
      selectedCaseIds: [`CASE-${String(index + 1).padStart(2, "0")}`],
      selectedChannelItemIds: { email: [], messenger: [], video: [] },
      manualSelection: true,
      repeatCases: false,
      timeLimit: 60,
      isTestMode: true,
      speedMultiplier: 1,
      enabledChannels: { audio: true, email: true, messenger: true, video: false },
      initialMetrics: {
        customersInStore: 10 + index,
        avgCheck: 0,
        conversion: 40 + index,
        nps: 3,
        pickupSpeed: 15,
        warehouseLoad: 20,
        teamMorale: 7,
        dailyRevenue: 10000,
      },
    }),
  );

  assertCondition(service.listSessions().length === sessionCount, "Ten live sessions must coexist in one service");
  assertCondition(
    new Set(configs.map((config) => config.liveSessionId)).size === sessionCount,
    "Concurrent live sessions must have unique ids",
  );
  assertCondition(
    new Set(configs.map((config) => config.accessCode)).size === sessionCount,
    "Concurrent live sessions must have unique access codes",
  );

  configs.forEach((config, index) => {
    const synced = service.syncStudentState(config.liveSessionId, config.accessCode, {
      status: "running",
      snapshot: {
        liveSessionId: config.liveSessionId,
        updatedAt: Date.now(),
        state: {
          sessionId: 27000 + index,
          isRunning: true,
          isPaused: false,
          isCompleted: false,
          elapsedSeconds: index * 30,
          timeRemaining: 3600 - index * 30,
          decisions: [{ score: (index % 5) + 1, caseTitle: `Task 027 Case ${index + 1}` }],
        },
      },
    });

    assertCondition(synced?.status === "running", `Concurrent session ${index + 1} must start independently`);
    assertCondition(
      (synced?.snapshot?.state as any)?.sessionId === 27000 + index,
      `Concurrent session ${index + 1} must preserve its own snapshot`,
    );
  });

  const firstConfig = configs[0];
  const secondConfig = configs[1];
  assertCondition(
    service.syncStudentState(firstConfig.liveSessionId, secondConfig.accessCode, { status: "completed" }) === null,
    "A participant access code must not update another concurrent session",
  );
  assertCondition(
    service.getSessionById(firstConfig.liveSessionId)?.status === "running",
    "Rejected cross-session sync must leave the target session unchanged",
  );

  service.flushPersistence();
  const persistedRows = sqlite.prepare("SELECT payload FROM app_live_sessions").all() as Array<{ payload: string }>;
  assertCondition(persistedRows.length === sessionCount, "All concurrent sessions must persist to SQLite");
  assertCondition(!existsSync(storePath), "Concurrent sessions must not recreate the legacy JSON store");

  const restarted = new LiveSessionService({ sqlite, storePath });
  restarted.restorePersistedSessions();
  assertCondition(
    restarted.listSessions().length === sessionCount,
    "Restarted service must restore all concurrent sessions",
  );

  configs.forEach((config, index) => {
    const restored = restarted.getSessionById(config.liveSessionId);
    assertCondition(restored?.config.accessCode === config.accessCode, `Session ${index + 1} access code must survive restart`);
    assertCondition(
      (restored?.snapshot?.state as any)?.sessionId === 27000 + index,
      `Session ${index + 1} snapshot must remain isolated after restart`,
    );
  });

  assertCondition(restarted.closeSession(firstConfig.liveSessionId), "One concurrent session must close successfully");
  assertCondition(restarted.getSessionById(firstConfig.liveSessionId) === null, "Closed session must be removed");
  assertCondition(
    restarted.listSessions().length === sessionCount - 1,
    "Closing one concurrent session must not remove the other sessions",
  );
  assertCondition(
    restarted.getSessionById(secondConfig.liveSessionId)?.status === "running",
    "Closing one concurrent session must not change another session",
  );

  configs.slice(1).forEach((config) => {
    restarted.closeSession(config.liveSessionId);
  });
  restarted.flushPersistence();
  assertCondition(
    (sqlite.prepare("SELECT COUNT(*) AS count FROM app_live_sessions").get() as { count: number }).count === 0,
    "Concurrent session acceptance cleanup must leave no active persisted sessions",
  );
}

type MockCsrfRequest = Pick<Request, "method" | "path" | "headers"> & {
  session?: Partial<Request["session"]>;
};

function runCsrfCheck(req: MockCsrfRequest) {
  let nextCalled = false;
  let statusCode = 200;
  let jsonBody: unknown = null;

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
  } as Response;

  csrfProtection(
    req as Request,
    res,
    (() => {
      nextCalled = true;
    }) as NextFunction,
  );

  return {
    nextCalled,
    statusCode,
    jsonBody,
  };
}

function createLoginRateLimitRequest(username: string, ip: string) {
  return {
    body: { username },
    ip,
    socket: { remoteAddress: ip },
  } as unknown as Request;
}

function runLoginFailedAttemptCheck(req: Request) {
  let nextCalled = false;
  let statusCode = 200;
  let jsonBody: unknown = null;

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
  } as Response;

  loginFailedAttemptLimiter(
    req,
    res,
    (() => {
      nextCalled = true;
    }) as NextFunction,
  );

  return {
    nextCalled,
    statusCode,
    jsonBody,
  };
}

function runMediaNotFoundCheck() {
  let statusCode = 200;
  let jsonBody: unknown = null;

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
  } as Response;

  createMediaNotFoundHandler()({} as Request, res);

  return {
    statusCode,
    jsonBody,
  };
}

function runApiErrorHandlerCheck(error: unknown) {
  let nextCalled = false;
  let statusCode = 200;
  let jsonBody: unknown = null;
  const headers = new Map<string, string>();
  const originalConsoleError = console.error;
  const originalConsoleWarn = console.warn;

  const req = {
    method: "POST",
    originalUrl: "/api/task-032-test",
    path: "/api/task-032-test",
    url: "/api/task-032-test",
  } as Request;
  const res = {
    headersSent: false,
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), String(value));
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
  } as unknown as Response;

  try {
    console.error = () => undefined;
    console.warn = () => undefined;
    apiErrorHandler(
      error,
      req,
      res,
      (() => {
        nextCalled = true;
      }) as NextFunction,
    );
  } finally {
    console.error = originalConsoleError;
    console.warn = originalConsoleWarn;
  }

  return {
    nextCalled,
    statusCode,
    jsonBody,
    requestIdHeader: headers.get("x-request-id") || "",
  };
}

/** Письма принимает поддельный SMTP на 127.0.0.1: наружу ничего не уходит. */
async function runMailAddressChecks() {
  let envelope: string[] = [];
  let message = "";
  const server = net.createServer((socket) => {
    let inData = false;
    let buffer = "";
    socket.write("220 fake\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (let end = buffer.indexOf("\r\n"); end >= 0; end = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            socket.write("250 ok\r\n");
          } else message += `${line}\n`;
        } else if (line === "DATA") {
          inData = true;
          socket.write("354 go\r\n");
        } else if (line === "QUIT") {
          socket.end("221 bye\r\n");
        } else {
          if (/^(MAIL FROM|RCPT TO):/.test(line)) envelope.push(line.split(" BODY=")[0]);
          socket.write("250 ok\r\n");
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = {
    FEEDBACK_SMTP_HOST: "127.0.0.1",
    FEEDBACK_SMTP_PORT: String((server.address() as net.AddressInfo).port),
    FEEDBACK_SMTP_SECURE: "false",
    FEEDBACK_SMTP_USER: "",
    FEEDBACK_SMTP_REQUIRE_TLS: "false",
    FEEDBACK_RECIPIENTS: "team@example.invalid",
    FEEDBACK_FROM: "",
  };
  const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  try {
    const mail = await import("../server/mail");
    for (const from of [
      "sim@example.invalid",
      "DNS SimCenter <sim@example.invalid>",
      '"DNS SimCenter" <sim@example.invalid>',
      '"DNS SimCenter <sim@example.invalid>"',
      "'DNS SimCenter <sim@example.invalid>'",
      ' "sim@example.invalid" ',
    ]) {
      process.env.FEEDBACK_FROM = from;
      envelope = [];
      message = "";
      await mail.sendFeedbackMail({ category: "c", message: "hello" });
      assertCondition(
        envelope.join(" ") === "MAIL FROM:<sim@example.invalid> RCPT TO:<team@example.invalid>",
        `Wrong envelope for FEEDBACK_FROM=${from}: ${envelope.join(" ")}`,
      );
    }
    for (const [contact, replyTo] of [
      ["  ivan@example.invalid ", "ivan@example.invalid"],
      ["ivan@example.invalid, petr@example.invalid", null],
      ["Иван <ivan@example.invalid>", null],
      ["@ivan_telegram", null],
    ] as const) {
      message = "";
      await mail.sendFeedbackMail({ category: "c", message: "hello", contact });
      const header = /^Reply-To: (.*)$/m.exec(message)?.[1] ?? null;
      assertCondition(header === replyTo, `Wrong Reply-To for contact ${contact}: ${header}`);
    }
    process.env.FEEDBACK_FROM = "sim@example.invalid";
    for (const recipients of [
      '"a@example.invalid,b@example.invalid"',
      "'a@example.invalid, b@example.invalid'",
      ' "a@example.invalid, b@example.invalid" ',
      '"a@example.invalid","b@example.invalid"',
      '"a@example.invalid", b@example.invalid',
    ]) {
      process.env.FEEDBACK_RECIPIENTS = recipients;
      envelope = [];
      await mail.sendFeedbackMail({ category: "c", message: "hello" });
      assertCondition(
        envelope.join(" ") === "MAIL FROM:<sim@example.invalid> RCPT TO:<a@example.invalid> RCPT TO:<b@example.invalid>",
        `Wrong envelope for FEEDBACK_RECIPIENTS=${recipients}: ${envelope.join(" ")}`,
      );
    }
    process.env.FEEDBACK_FROM = '""';
    assertCondition(!mail.isFeedbackMailConfigured(), "An empty quoted FEEDBACK_FROM means mail is not configured");
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    server.close();
  }
}

function assertCondition(condition: unknown, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertSchemaAccepts(schema: Parameters<typeof safeParse>[0], payload: unknown, message: string) {
  const result = safeParse(schema, payload);
  assertCondition(result.success, message);
}

function assertSchemaRejects(schema: Parameters<typeof safeParse>[0], payload: unknown, message: string) {
  const result = safeParse(schema, payload);
  assertCondition(!result.success, message);
}

const csrfToken = generateCsrfToken();
assertCondition(/^[0-9a-f]{64}$/.test(csrfToken), "CSRF token must be a 64-character hex string");

const authenticatedSession = {
  staff: {
    id: 1,
    username: "admin",
    displayName: "Admin",
    role: "admin",
  },
  csrfToken,
};

const missingToken = runCsrfCheck({
  method: "POST",
  path: "/api/admin/settings",
  headers: {},
  session: authenticatedSession,
});
assertCondition(!missingToken.nextCalled, "Authenticated mutating request without CSRF token must not continue");
assertCondition(missingToken.statusCode === 403, "Authenticated mutating request without CSRF token must return 403");

const invalidToken = csrfToken[0] === "a" ? `b${csrfToken.slice(1)}` : `a${csrfToken.slice(1)}`;
const invalidTokenResult = runCsrfCheck({
  method: "POST",
  path: "/api/admin/settings",
  headers: { "x-csrf-token": invalidToken },
  session: authenticatedSession,
});
assertCondition(!invalidTokenResult.nextCalled, "Authenticated mutating request with invalid CSRF token must not continue");
assertCondition(invalidTokenResult.statusCode === 403, "Authenticated mutating request with invalid CSRF token must return 403");

const validTokenResult = runCsrfCheck({
  method: "POST",
  path: "/api/admin/settings",
  headers: { "x-csrf-token": csrfToken },
  session: authenticatedSession,
});
assertCondition(validTokenResult.nextCalled, "Authenticated mutating request with valid CSRF token must continue");

const safeMethodResult = runCsrfCheck({
  method: "GET",
  path: "/api/staff/me",
  headers: {},
});
assertCondition(safeMethodResult.nextCalled, "Safe HTTP methods must bypass CSRF protection");

const rateLimitUsername = `task020-user-${Date.now()}`;
const rateLimitReq = createLoginRateLimitRequest(rateLimitUsername, "203.0.113.20");
clearFailedAttempts(rateLimitReq);
for (let attempt = 1; attempt <= 5; attempt++) {
  const preLimitResult = runLoginFailedAttemptCheck(rateLimitReq);
  assertCondition(preLimitResult.nextCalled, `Login attempt ${attempt} must pass before the failed-attempt limit`);
  recordFailedLogin(rateLimitReq);
}

const limitedState = getFailedLoginAttemptState(rateLimitReq);
assertCondition(limitedState?.count === 5, "Failed login tracker must count five failed attempts");
assertCondition(limitedState?.limited === true, "Failed login tracker must mark the sixth attempt as limited");

const blockedLogin = runLoginFailedAttemptCheck(rateLimitReq);
const blockedBody = blockedLogin.jsonBody as { code?: string; retryAfterSeconds?: number } | null;
assertCondition(!blockedLogin.nextCalled, "Sixth failed login attempt must not continue");
assertCondition(blockedLogin.statusCode === 429, "Sixth failed login attempt must return 429");
assertCondition(blockedBody?.code === "LOGIN_RATE_LIMIT_EXCEEDED", "Login rate limit response must expose a stable code");
assertCondition(
  typeof blockedBody?.retryAfterSeconds === "number" && blockedBody.retryAfterSeconds > 0,
  "Login rate limit response must include positive retryAfterSeconds",
);

const sameIpOtherUser = createLoginRateLimitRequest(`${rateLimitUsername}-other`, "203.0.113.20");
assertCondition(
  runLoginFailedAttemptCheck(sameIpOtherUser).nextCalled,
  "Login failed-attempt limit must be isolated by username on the same IP",
);

const sameUserOtherIp = createLoginRateLimitRequest(rateLimitUsername, "203.0.113.21");
assertCondition(
  runLoginFailedAttemptCheck(sameUserOtherIp).nextCalled,
  "Login failed-attempt limit must be isolated by IP for the same username",
);

const recoveryReq = createLoginRateLimitRequest(`${rateLimitUsername}-recovery`, "203.0.113.22");
for (let attempt = 1; attempt <= 4; attempt++) {
  recordFailedLogin(recoveryReq);
}
const recoveryState = getFailedLoginAttemptState(recoveryReq);
assertCondition(recoveryState?.count === 4, "Failed login tracker must retain recoverable attempts before the limit");
assertCondition(recoveryState?.limited === false, "Failed login tracker must not block below the limit");
clearFailedAttempts(recoveryReq);
assertCondition(getFailedLoginAttemptState(recoveryReq) === null, "Successful login cleanup must clear failed attempts");
assertCondition(
  runLoginFailedAttemptCheck(recoveryReq).nextCalled,
  "Login must continue after failed-attempt cleanup",
);

const missingMedia = runMediaNotFoundCheck();
const missingMediaBody = missingMedia.jsonBody as { code?: string } | null;
assertCondition(missingMedia.statusCode === 404, "Missing media assets must return 404 before the SPA fallback");
assertCondition(
  missingMediaBody?.code === "MEDIA_ASSET_NOT_FOUND",
  "Missing media assets must expose a stable MEDIA_ASSET_NOT_FOUND code",
);

const secretInternalMessage = "SQLITE_CANTOPEN C:\\private\\production\\data.db";
const genericInternalError = runApiErrorHandlerCheck(new Error(secretInternalMessage));
const genericInternalBody = genericInternalError.jsonBody as {
  message?: string;
  code?: string;
  requestId?: string;
} | null;
assertCondition(genericInternalError.statusCode === 500, "Unhandled API errors must return status 500");
assertCondition(!genericInternalError.nextCalled, "Handled API errors must not continue through middleware");
assertCondition(
  genericInternalBody?.code === "INTERNAL_SERVER_ERROR",
  "Unhandled API errors must expose a stable INTERNAL_SERVER_ERROR code",
);
assertCondition(
  typeof genericInternalBody?.requestId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(genericInternalBody.requestId),
  "Internal API errors must expose a UUID requestId",
);
assertCondition(
  genericInternalError.requestIdHeader === genericInternalBody?.requestId,
  "Internal API error response header and body must use the same requestId",
);
assertCondition(
  !JSON.stringify(genericInternalBody).includes(secretInternalMessage),
  "Internal API responses must not expose database paths or technical exception messages",
);

const pdfInternalError = runApiErrorHandlerCheck(internalApiError(
  "PDF_EXPORT_FAILED",
  "Не удалось сформировать PDF.",
  new Error("python stderr: /srv/private/generate_pdf.py traceback"),
));
const pdfInternalBody = pdfInternalError.jsonBody as { message?: string; code?: string } | null;
assertCondition(pdfInternalError.statusCode === 500, "PDF internal errors must return status 500");
assertCondition(pdfInternalBody?.code === "PDF_EXPORT_FAILED", "PDF errors must expose a stable public code");
assertCondition(
  pdfInternalBody?.message === "Не удалось сформировать PDF.",
  "PDF errors must expose only the safe public message",
);
assertCondition(
  !JSON.stringify(pdfInternalBody).includes("traceback"),
  "PDF errors must not expose Python stderr",
);

const mediaInputError = runApiErrorHandlerCheck(new ApiError(
  400,
  "MEDIA_TYPE_NOT_ALLOWED",
  "Допустимый тип файла не выбран.",
));
const mediaInputBody = mediaInputError.jsonBody as { message?: string; code?: string } | null;
assertCondition(mediaInputError.statusCode === 400, "Known media input errors must preserve status 400");
assertCondition(
  mediaInputBody?.code === "MEDIA_TYPE_NOT_ALLOWED",
  "Known media input errors must preserve their stable public code",
);
assertCondition(
  mediaInputBody?.message === "Допустимый тип файла не выбран.",
  "Known media input errors must preserve their useful public message",
);

const malformedJsonError = new SyntaxError("Expected property name at position 17") as SyntaxError & {
  status: number;
  type: string;
};
malformedJsonError.status = 400;
malformedJsonError.type = "entity.parse.failed";
const malformedJsonResult = runApiErrorHandlerCheck(malformedJsonError);
const malformedJsonBody = malformedJsonResult.jsonBody as { message?: string; code?: string } | null;
assertCondition(malformedJsonResult.statusCode === 400, "Malformed JSON must preserve status 400");
assertCondition(malformedJsonBody?.code === "INVALID_JSON", "Malformed JSON must expose a stable INVALID_JSON code");
assertCondition(
  malformedJsonBody?.message === "Некорректный формат JSON в теле запроса.",
  "Malformed JSON must expose a safe public message",
);
assertCondition(
  !JSON.stringify(malformedJsonBody).includes("position 17"),
  "Malformed JSON responses must not expose parser offsets or technical details",
);

const unknownClientError = new Error("proxy parser leaked C:\\private\\gateway.conf") as Error & {
  status: number;
};
unknownClientError.status = 400;
const unknownClientResult = runApiErrorHandlerCheck(unknownClientError);
const unknownClientBody = unknownClientResult.jsonBody as { message?: string; code?: string } | null;
assertCondition(unknownClientResult.statusCode === 400, "Unknown client errors must preserve their safe HTTP status");
assertCondition(
  unknownClientBody?.message === "Некорректный запрос.",
  "Unknown client errors must use a neutral public message",
);
assertCondition(
  !JSON.stringify(unknownClientBody).includes("gateway.conf"),
  "Unknown client errors must not expose library or proxy details",
);

const routesErrorSource = readFileSync("server/routes.ts", "utf8");
assertCondition(
  !routesErrorSource.includes("detail: pythonResult.error.message") &&
    !routesErrorSource.includes("detail: stderr") &&
    !routesErrorSource.includes("detail: err.message"),
  "Export routes must not return process errors or stderr details",
);
assertCondition(
  !routesErrorSource.includes('message: error.message || "Не удалось сформировать Excel"'),
  "XLSX export must not return raw exception messages",
);

assertSchemaAccepts(
  auditLogsQuerySchema,
  {
    area: "security",
    actor: "admin",
    action: "login_success",
    outcome: "success",
    search: "127.0.0.1",
    limit: "50",
    offset: "0",
  },
  "Audit query filters must accept valid pagination and filter values",
);
assertSchemaRejects(
  auditLogsQuerySchema,
  { area: "unknown", limit: "5000" },
  "Audit query filters must reject unknown areas and oversized pages",
);

assertSchemaAccepts(
  adminCaseReorderSchema,
  { ids: ["CASE-01", "CASE-02"] },
  "Admin case reorder schema must accept string ID arrays",
);
assertSchemaRejects(
  adminCaseReorderSchema,
  { ids: "CASE-01" },
  "Admin case reorder schema must reject non-array ids",
);

assertSchemaAccepts(
  adminSettingsSchema,
  {
    firstSignalMinSeconds: 15,
    waitingImageAssetId: null,
    caseWeights: { "CASE-01": 100 },
    timeInfluenceEnabled: true,
  },
  "Admin settings schema must accept bounded settings payloads",
);
assertSchemaRejects(
  adminSettingsSchema,
  { firstSignalMinSeconds: "15" },
  "Admin settings schema must reject string numbers",
);

const validCasePayload = {
  id: "CASE-01",
  title: "",
  description: "",
  primaryCompetencies: [],
  secondaryCompetencies: [],
  trigger: { type: "message", source: "", text: "" },
  zones_affected: [],
  cycles: [{
    id: "",
    cycle: 1,
    situation: "",
    signal: { type: "message", content: "" },
    options: [],
  }],
  imageAssetId: null,
  audioAssetId: null,
  timing: { minIntervalSeconds: null, maxIntervalSeconds: null, decisionDeadlineSeconds: 180, reminderIntervalSeconds: 180 },
  sortOrder: 1,
  isActive: true,
};
assertSchemaAccepts(
  editableSimCaseSchema,
  validCasePayload,
  "Editable case schema must accept existing admin draft shape",
);
assertSchemaRejects(
  editableSimCaseSchema,
  { ...validCasePayload, cycles: "not-an-array" },
  "Editable case schema must reject malformed cycles",
);
assertSchemaAccepts(
  editableSimCaseSchema,
  { ...validCasePayload, hiddenCause: "Root cause", dataPoints: [{ label: "Report" }], falseTrails: ["Distraction"], qaStatus: "methodical_review" },
  "Editable case schema must accept a filled case dossier",
);
assertSchemaRejects(
  editableSimCaseSchema,
  { ...validCasePayload, qaStatus: "not-a-real-status" },
  "Editable case schema must reject unknown QA statuses",
);

assertSchemaRejects(
  liveRecoverSessionParamSchema,
  { sessionId: "not-a-number" },
  "Live session recovery params must reject non-numeric session ids",
);

assertSchemaAccepts(
  sessionIdParamSchema,
  { id: "123" },
  "Admin result deletion params must accept numeric session ids",
);
assertSchemaRejects(
  sessionIdParamSchema,
  { id: "1 OR 1=1" },
  "Admin result deletion params must reject SQL-like session ids",
);
assertSchemaRejects(
  sessionIdParamSchema,
  { id: "-1" },
  "Admin result deletion params must reject negative session ids",
);

assertSchemaAccepts(
  listResultsQuerySchema,
  { status: "completed", participantName: "Task 023 Participant" },
  "Admin results query schema must accept bounded filters",
);
assertSchemaRejects(
  listResultsQuerySchema,
  { status: "all" },
  "Admin results query schema must reject unsupported status filters",
);

assertSchemaAccepts(
  staffElevationBodySchema,
  { password: "Task030Admin!" },
  "Staff elevation schema must accept an administrative password",
);
assertSchemaRejects(
  staffElevationBodySchema,
  { password: "short" },
  "Staff elevation schema must reject undersized passwords",
);
assertSchemaRejects(
  staffElevationBodySchema,
  { password: "Task030Admin!", username: "unexpected" },
  "Staff elevation schema must reject unexpected credential fields",
);

assertSchemaAccepts(
  pdfExportSchema,
  {},
  "PDF export schema must accept minimal report payloads with defaults",
);
assertSchemaRejects(
  pdfExportSchema,
  { participantName: "Task 023 Participant", format: "json" },
  "PDF export schema must reject unknown JSON-export style fields",
);
assertSchemaAccepts(
  excelExportSchema,
  { sheets: [{ name: "Summary", rows: [["Score"], [4]] }] },
  "XLSX export schema must accept sheet payloads",
);
assertSchemaRejects(
  excelExportSchema,
  { sheets: [] },
  "XLSX export schema must reject empty workbook payloads",
);

// Поведение, которое переход на zod 4 менял бы без явных поправок в validation.ts.
const minimalPdf = safeParse(pdfExportSchema, {});
assertCondition(
  minimalPdf.success
    && JSON.stringify((minimalPdf.data as { verdict: unknown }).verdict) === '{"level":"","description":""}',
  "PDF export defaults must fill the nested verdict fields",
);
assertSchemaAccepts(
  patchSessionSchema,
  { completedAt: "2026-12-27T10:00Z" },
  "UTC timestamps without seconds must stay accepted",
);
assertSchemaRejects(
  patchSessionSchema,
  { completedAt: "2026-12-27T10:00:00+05:00" },
  "Timestamps with a timezone offset must stay rejected",
);
const badWeightKey = safeParse(adminSettingsSchema, { caseWeights: { "bad key": 1 } });
assertCondition(
  !badWeightKey.success && badWeightKey.errors === "caseWeights.bad key: ID содержит недопустимые символы",
  "Record key errors must keep the message of the key schema",
);
const wrongType = safeParse(staffElevationBodySchema, { password: [] });
assertCondition(
  !wrongType.success && !wrongType.errors.includes("Пароль"),
  "A wrong value type must not also report length errors",
);

// Схемы приёма решений: z.record, значения по умолчанию и числа после перехода на zod 4.
const answer = { sourceType: "email", contentId: "c1" };
const parsedAnswer = safeParse(addSessionAnswerSchema, answer);
assertCondition(
  parsedAnswer.success && JSON.stringify([parsedAnswer.data.rawEffects, parsedAnswer.data.details, parsedAnswer.data.competencyScores]) === "[{},{},{}]",
  "Answer records must default to empty objects",
);
assertSchemaAccepts(addSessionAnswerSchema, { ...answer, rawEffects: { a: 1 }, details: { b: { c: [1] } } }, "Answer records must keep free-form values");
for (const field of ["rawEffects", "details"]) {
  assertSchemaRejects(addSessionAnswerSchema, { ...answer, [field]: { blob: "a".repeat(20_001) } }, `Oversized answer ${field} must be rejected`);
  assertSchemaRejects(addSessionAnswerSchema, { ...answer, [field]: [] }, `Answer ${field} must stay an object`);
}
assertSchemaRejects(addSessionAnswerSchema, { ...answer, competencyScores: { c1: 101 } }, "Competency score above 100 must be rejected");
const decision = { sourceType: "email", contentId: "c1", cycle: 1, visit: 0, optionId: "o1", details: {} };
const parsedDecision = safeParse(decideSchema, decision);
assertCondition(
  parsedDecision.success && parsedDecision.data.caseTitle === "" && parsedDecision.data.details.channelLabel === ""
    && parsedDecision.data.details.timer === null,
  "Decision defaults must be applied",
);
assertSchemaAccepts(decideSchema, { ...decision, details: { timer: { wasOverdue: true } } }, "Decision timer must be accepted");
assertSchemaRejects(decideSchema, { ...decision, details: { timer: { blob: "a".repeat(20_001) } } }, "Oversized decision timer must be rejected");
assertSchemaRejects(decideSchema, { ...decision, details: undefined }, "Decision details are required");
assertSchemaAccepts(patchSessionSchema, { status: "interrupted", technicalStatus: "interrupted" }, "Interrupted status must be accepted");
assertSchemaAccepts(listResultsQuerySchema, { status: "interrupted" }, "Results can be filtered by interrupted status");
const result = { decisions: [{ sourceType: "email", contentId: "c1", cycle: 1, timer: { overdueSeconds: 5 } }] };
assertSchemaAccepts(upsertSessionResultSchema, result, "Result decisions must be accepted");
// Отличие от zod 3, оставлено: Infinity и целые за пределами 2^53 теперь отклоняются.
assertSchemaRejects(
  upsertSessionResultSchema,
  { decisions: [{ ...result.decisions[0], timer: { overdueSeconds: Infinity } }] },
  "Infinite overdue time must be rejected",
);
assertSchemaRejects(addSessionMetricsSchema, { revenueImpact: -Infinity }, "Infinite metrics must be rejected");
assertSchemaAccepts(createSimulationSessionSchema, { protocol: 2 }, "Protocol 2 must be accepted");
assertSchemaRejects(createSimulationSessionSchema, { protocol: 1e20 }, "Unsafe integer protocol must be rejected");

await runMailAddressChecks();
await runAdminStorageAcceptanceChecks();

console.log("CI smoke checks passed");
