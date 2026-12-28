/**
 * Рингтон стола на своём элементе: открытое письмо или чат его не обрывают,
 * а поверх речи и ролика он молчит. Мелодия та же, что настроена для канала.
 */
import { isVoicePlaying, resolveChannelSoundSource } from "@/data/audio-map";
import { getSimulationSettingsSnapshot } from "@/lib/runtime-content";
import type { SimulationRuntimeSettings } from "@shared/simulation-content";
import type { CallKind } from "../../simulation-engine/simulation-types";

export function createRinger() {
  let audio: HTMLAudioElement | null = null;
  let playing: CallKind | null = null;
  const stop = () => {
    audio?.pause();
    audio = null;
    playing = null;
  };
  return {
    stop,
    /** kind: кто звонит; null или тишина выключают. */
    sync(kind: CallKind | null, allowed: boolean) {
      if (!kind || !allowed) return stop();
      if (playing !== kind) {
        stop();
        const settings = getSimulationSettingsSnapshot<SimulationRuntimeSettings>();
        const channel = kind === "video" ? "video" : "call";
        audio = new Audio(resolveChannelSoundSource(
          channel === "video" ? settings?.videoSoundAssetId : settings?.callSoundAssetId,
          channel,
        ));
        audio.loop = true;
        audio.volume = 0.75;
        playing = kind;
      }
      if (!audio) return;
      if (isVoicePlaying()) audio.pause();
      else if (audio.paused) audio.play().catch(() => undefined);
    },
  };
}
