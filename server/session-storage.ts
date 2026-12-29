import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { taskKey } from "@shared/skipped-tasks";
import {
  participants,
  sessionAnswers,
  sessionCallLog,
  sessionTaskEvents,
  sessionMetrics,
  sessionResults,
  simulationSessions,
  type InsertSessionAnswer,
  type InsertSessionMetrics,
  type InsertSessionResult,
  type InsertSimulationSession,
} from "@shared/schema";
import { db } from "./db";
import { parseJsonArray, parseJsonObject } from "./data-utils";

export interface SessionListFilters {
  status?: string;
  participantName?: string;
}

function ruleOfSnapshot(json: string | null): number {
  return Number((parseJsonObject(json || "{}", {}) as { scoringRule?: number }).scoringRule) || 1;
}

function escapeLikePattern(value: string): string {
  return value.trim().replace(/[\\%_]/g, (match) => `\\${match}`);
}

export class SessionStorage {
  createOrFindParticipant(fullName: string, externalId?: string | null) {
    const normalized = fullName.trim();
    if (!normalized) {
      return null;
    }

    if (externalId) {
      const byExternal = db.select().from(participants).where(eq(participants.externalId, externalId)).get();
      if (byExternal) {
        return byExternal;
      }
    }

    const byName = db.select().from(participants).where(eq(participants.fullName, normalized)).get();
    if (byName) {
      return byName;
    }

    return db.insert(participants).values({
      fullName: normalized,
      externalId: externalId || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }).returning().get();
  }

  createSimulationSession(input: InsertSimulationSession) {
    return db.insert(simulationSessions).values({
      ...input,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }).returning().get();
  }

  getSimulationSession(id: number) {
    return db.select().from(simulationSessions).where(eq(simulationSessions.id, id)).get();
  }

  updateSimulationSession(id: number, updates: Partial<InsertSimulationSession>) {
    return db.update(simulationSessions).set({
      ...updates,
      updatedAt: new Date().toISOString(),
    }).where(eq(simulationSessions.id, id)).returning().get();
  }

  addSessionAnswer(input: InsertSessionAnswer) {
    return db.insert(sessionAnswers).values(input).returning().get();
  }

  findDecision(sessionId: number, decisionKey: string) {
    return db.select().from(sessionAnswers)
      .where(and(eq(sessionAnswers.sessionId, sessionId), eq(sessionAnswers.decisionKey, decisionKey))).get();
  }

  countSessionAnswers(sessionId: number) {
    return db.select({ count: sql<number>`count(*)` }).from(sessionAnswers)
      .where(eq(sessionAnswers.sessionId, sessionId)).get()!.count;
  }

  addSessionMetrics(input: InsertSessionMetrics) {
    return db.insert(sessionMetrics).values(input).returning().get();
  }

  upsertSessionResult(input: InsertSessionResult) {
    const existing = db.select().from(sessionResults).where(eq(sessionResults.sessionId, input.sessionId)).get();
    if (existing) {
      return db.update(sessionResults).set(input).where(eq(sessionResults.sessionId, input.sessionId)).returning().get();
    }
    return db.insert(sessionResults).values({
      ...input,
      createdAt: new Date().toISOString(),
    }).returning().get();
  }

  /** Повтор ничего не меняет: остаётся время первого сообщения. */
  addTaskEvent(sessionId: number, taskKey: string, kind: "shown", shownElapsed: number | null) {
    db.insert(sessionTaskEvents).values({ sessionId, taskKey, kind, shownElapsed, createdAt: new Date().toISOString() })
      .onConflictDoNothing().run();
  }

  getTaskEvents(sessionId: number) {
    return db.select().from(sessionTaskEvents).where(eq(sessionTaskEvents.sessionId, sessionId)).all();
  }

  addCall(sessionId: number, callKey: string, payload: unknown, limit: number) {
    if (this.getCallLog(sessionId).length >= limit) return;
    db.insert(sessionCallLog).values({ sessionId, callKey, payloadJson: JSON.stringify(payload), createdAt: new Date().toISOString() })
      .onConflictDoNothing().run();
  }

  getCallLog(sessionId: number) {
    return db.select().from(sessionCallLog).where(eq(sessionCallLog.sessionId, sessionId)).all()
      .map((row) => parseJsonObject(row.payloadJson, {}) as Record<string, any>)
      .sort((left, right) => Number(left.elapsed || 0) - Number(right.elapsed || 0));
  }

  /** Смену вернули в работу: неотвеченное покажут заново, прежний конец смены недействителен. */
  reopenShift(sessionId: number) {
    const answered = new Set(this.getSessionAnswers(sessionId)
      .map((answer) => taskKey(answer.sourceType, answer.contentId, answer.cycle)));
    for (const event of this.getTaskEvents(sessionId)) {
      if (answered.has(event.taskKey)) continue;
      db.delete(sessionTaskEvents).where(eq(sessionTaskEvents.id, event.id)).run();
    }
    db.update(sessionResults).set({ shiftEndJson: null }).where(eq(sessionResults.sessionId, sessionId)).run();
  }

  updateSessionResultScores(
    sessionId: number,
    scores: Pick<InsertSessionResult, "totalScore" | "averageScore" | "competencyAveragesJson" | "scoreSource" | "taskReportJson">,
  ) {
    db.update(sessionResults).set(scores).where(eq(sessionResults.sessionId, sessionId)).run();
  }

  getSessionAnswers(sessionId: number) {
    return db.select().from(sessionAnswers).where(eq(sessionAnswers.sessionId, sessionId)).all();
  }

  getSessionMetrics(sessionId: number) {
    return db.select().from(sessionMetrics).where(eq(sessionMetrics.sessionId, sessionId)).all();
  }

  getSessionResult(sessionId: number) {
    return db.select().from(sessionResults).where(eq(sessionResults.sessionId, sessionId)).get();
  }

  deleteSessionResult(sessionId: number): void {
    db.delete(simulationSessions).where(eq(simulationSessions.id, sessionId)).run();
  }

  listSessionResults(filters: SessionListFilters = {}) {
    const conditions: SQL[] = [];
    if (filters.status) {
      conditions.push(eq(simulationSessions.technicalStatus, filters.status));
    }
    if (filters.participantName) {
      const participantName = escapeLikePattern(filters.participantName);
      if (participantName) {
        conditions.push(sql`${simulationSessions.participantName} LIKE ${`%${participantName}%`} ESCAPE '\\'`);
      }
    }

    const baseQuery = db
      .select({
        session: simulationSessions,
        result: sessionResults,
      })
      .from(simulationSessions)
      .leftJoin(sessionResults, eq(sessionResults.sessionId, simulationSessions.id))
      .orderBy(desc(simulationSessions.startedAt));

    const rows = conditions.length > 0 ? baseQuery.where(and(...conditions)).all() : baseQuery.all();

    return rows.map(({ session, result }) => ({
      id: session.id,
      participantName: session.participantName,
      participantEmail: session.participantEmail,
      evaluatorName: session.evaluatorName,
      difficulty: session.difficulty,
      technicalStatus: session.technicalStatus,
      startedAt: session.startedAt,
      completedAt: session.completedAt,
      totalScore: result?.totalScore || 0,
      averageScore: result?.averageScore || 0,
      // По записанным компетенциям список отличает настоящий ноль от «не считали».
      competencyAverages: parseJsonObject(result?.competencyAveragesJson || "{}", {}) as Record<string, number>,
      scoringRule: result?.scoringRule ?? ruleOfSnapshot(session.scoringSnapshotJson),
      ignoredCount: Number((parseJsonObject(result?.taskReportJson || "{}", {}) as { ignoredCount?: number }).ignoredCount || 0),
    }));
  }

  getSessionDetails(sessionId: number) {
    const session = this.getSimulationSession(sessionId);
    if (!session) {
      return null;
    }

    const answers = this.getSessionAnswers(sessionId).map((item) => ({
      ...item,
      rawEffects: parseJsonObject(item.rawEffectsJson, {}),
      competencyScores: parseJsonObject(item.competencyScoresJson, {}),
      details: parseJsonObject(item.detailsJson, {}),
    }));
    const metrics = this.getSessionMetrics(sessionId);
    const result = this.getSessionResult(sessionId);

    const { scoringSnapshotJson, ...rest } = session;
    const publicSession = {
      ...rest,
      scoringRule: result?.scoringRule ?? ruleOfSnapshot(scoringSnapshotJson),
      /** Пусто у смен, начатых до перемешивания вариантов. */
      optionOrder: (parseJsonObject(scoringSnapshotJson, {}) as { optionOrder?: string }).optionOrder ?? null,
    };

    return {
      session: publicSession,
      answers,
      metrics,
      calls: this.getCallLog(sessionId),
      result: result
        ? {
            ...result,
            taskReport: parseJsonObject(result.taskReportJson || "null", null) as unknown,
            competencyAverages: parseJsonObject(result.competencyAveragesJson, {}),
            finalMetrics: parseJsonObject(result.finalMetricsJson, {}),
            timers: parseJsonArray(result.timersJson, []),
            pauses: parseJsonArray(result.pausesJson, []),
          }
        : null,
    };
  }
}

export const sessionStorage = new SessionStorage();
