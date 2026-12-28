import type { SimulationRuntimeSettings } from "@shared/simulation-content";
import { getSimulationContentSnapshot, getSimulationSettingsSnapshot, resolveSimulationBriefingHtml } from "@/lib/runtime-content";

/** Инструктаж участнику из настроек симуляции. */
export function useBriefingHtml() {
  const settings = getSimulationSettingsSnapshot<SimulationRuntimeSettings>();
  return resolveSimulationBriefingHtml({
    instructionHtml: settings?.preSimulationInstructionHtml,
    instructionVideoAssetId: settings?.preSimulationInstructionVideoAssetId,
    assets: getSimulationContentSnapshot().assets,
  });
}
