export function getSimulationTickStep(speedMultiplier: number) {
  return Math.max(1, Math.round(speedMultiplier || 1));
}

export function getNotificationIntervalSeconds(channel: "email" | "messenger", reminderIntervalSeconds?: number | null) {
  if (reminderIntervalSeconds != null && reminderIntervalSeconds > 0) {
    return Math.max(5, Math.round(reminderIntervalSeconds));
  }
  return channel === "email" ? 240 : 90;
}
