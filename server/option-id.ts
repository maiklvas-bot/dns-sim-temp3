import crypto from "node:crypto";
import type { SessionSourceType } from "@shared/simulation-content";
import { getSessionSecret } from "./staff-session";

/** Id варианта, который видит участник: по нему не угадать ни уровень, ни настоящий id. */
export function publicOptionId(sourceType: SessionSourceType, contentId: string, optionId: string): string {
  return "o_" + crypto.createHmac("sha256", getSessionSecret())
    .update(`option:${sourceType}:${contentId}:${optionId}`)
    .digest("base64url")
    .slice(0, 22);
}
