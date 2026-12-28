import type { RrsId, AiLevel } from "@shared/zrd/match-types";

export type SeatMode = "human" | "ai" | "off";
export interface SeatDraft { rrsId: RrsId; mode: SeatMode; name: string; aiLevel: AiLevel }
