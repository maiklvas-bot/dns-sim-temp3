// System notification sounds
import audioRingtone from "@assets/audio_ringtone.mp3";
import audioMessenger from "@assets/audio_messenger.mp3";
import audioNotification from "@assets/audio_notification.mp3";
import audioVideocall from "@assets/audio_videocall.mp3";
import { getSimulationContentSnapshot } from "@/lib/runtime-content";

export { audioRingtone, audioMessenger, audioVideocall };

export type NotificationChannelKey = "call" | "messenger" | "video" | "email";

export interface SignalSoundOption {
  value: string;
  label: string;
  description: string;
  isPreset: boolean;
}

const DEFAULT_CHANNEL_SOUND_MAP: Record<NotificationChannelKey, string> = {
  call: audioRingtone,
  email: audioNotification,
  messenger: audioMessenger,
  video: audioVideocall,
};

const PRESET_SOUND_OPTIONS: Record<NotificationChannelKey, SignalSoundOption[]> = {
  call: [
    {
      value: "preset:call-classic",
      label: "Классический звонок",
      description: "Стандартный телефонный рингтон для звонка от магазина.",
      isPreset: true,
    },
    {
      value: "preset:call-soft",
      label: "Мягкий короткий сигнал",
      description: "Более спокойный сигнал без длинного рингтона.",
      isPreset: true,
    },
  ],
  email: [
    {
      value: "preset:email-classic",
      label: "Классический e-mail",
      description: "Обычный короткий сигнал нового письма.",
      isPreset: true,
    },
    {
      value: "preset:email-soft",
      label: "Мягкое уведомление",
      description: "Спокойный системный сигнал без резкого акцента.",
      isPreset: true,
    },
  ],
  messenger: [
    {
      value: "preset:messenger-classic",
      label: "Классический мессенджер",
      description: "Короткий двухтональный сигнал нового сообщения.",
      isPreset: true,
    },
    {
      value: "preset:messenger-soft",
      label: "Мягкий чат-сигнал",
      description: "Менее навязчивое уведомление для ТёрКограммы.",
      isPreset: true,
    },
  ],
  video: [
    {
      value: "preset:video-classic",
      label: "Классический видеозвонок",
      description: "Стандартный сигнал входящего видеозвонка.",
      isPreset: true,
    },
    {
      value: "preset:video-call",
      label: "Сигнал пропущенного вызова",
      description: "Короткий повторяемый сигнал для эмуляции пропущенного звонка.",
      isPreset: true,
    },
  ],
};

const PRESET_SOUND_SOURCE_MAP: Record<string, string> = {
  "preset:call-classic": audioRingtone,
  "preset:call-soft": audioNotification,
  "preset:email-classic": audioNotification,
  "preset:email-soft": audioMessenger,
  "preset:messenger-classic": audioMessenger,
  "preset:messenger-soft": audioNotification,
  "preset:video-classic": audioVideocall,
  "preset:video-call": audioRingtone,
};

export function getMediaAssetUrl(assetId?: string | null): string | null {
  if (!assetId) {
    return null;
  }

  return getSimulationContentSnapshot().assets.find((asset) => asset.id === assetId && asset.kind === "audio")?.publicUrl || null;
}

export function getSignalSoundOptions(channel: NotificationChannelKey, assetOptions: SignalSoundOption[] = []): SignalSoundOption[] {
  return [...PRESET_SOUND_OPTIONS[channel], ...assetOptions];
}

export function getDefaultChannelSound(channel: NotificationChannelKey): string {
  return DEFAULT_CHANNEL_SOUND_MAP[channel];
}

export function resolveChannelSoundSource(
  selection: string | null | undefined,
  channel: NotificationChannelKey,
): string {
  if (selection?.startsWith("preset:")) {
    return PRESET_SOUND_SOURCE_MAP[selection] || DEFAULT_CHANNEL_SOUND_MAP[channel];
  }

  return getMediaAssetUrl(selection) || DEFAULT_CHANNEL_SOUND_MAP[channel];
}

// ─── Global audio queue to prevent overlapping ───────────────────────────────
let currentAudio: HTMLAudioElement | null = null;
let currentNarration: SpeechSynthesisUtterance | null = null;
let loopingAudio: HTMLAudioElement | null = null;
let loopingSrc: string | null = null;
const audioQueue: Array<{ src: string; volume: number }> = [];
let isPlaying = false;
let audioUnlocked = false;
let nonCriticalAudioSuppressed = false;
/** Разовые сигналы из очереди: это не речь, открытие события их не обрывает. */
const queuedSignals = new WeakSet<object>();
const voiceWaiters = new Set<() => void>();
/** Кнопка «Звук» на столе. По умолчанию выключено, старый экран не меняется. */
let muted = false;

export function setAudioMuted(value: boolean): void {
  muted = value;
  if (currentAudio) currentAudio.muted = value;
  if (loopingAudio) loopingAudio.muted = value;
}

/** Звучит ли сейчас запись речи (не короткий сигнал из очереди). */
export function isVoicePlaying(): boolean {
  return Boolean(currentAudio && !queuedSignals.has(currentAudio) && !currentAudio.ended && !currentAudio.paused);
}

/** Пауза смены останавливает речь на месте; возвращает продолжение. */
export function holdVoice(): () => void {
  const voice = currentAudio;
  if (!voice || voice.paused || voice.ended) return () => {};
  voice.pause();
  return () => {
    if (currentAudio === voice) voice.play().catch(() => dropVoice(voice));
  };
}

/** Будит ждущих конца речи после текущего вызова: ролик на старте сначала снимает подавление, потом ставит. */
function notifyVoiceWaiters() {
  queueMicrotask(() => Array.from(voiceWaiters).forEach((wake) => wake()));
}

/** Запись не загрузилась или не запустилась: освобождаем место, чтобы ничего её не ждало. */
function dropVoice(audio: HTMLAudioElement) {
  if (currentAudio !== audio) return;
  currentAudio = null;
  isPlaying = false;
  notifyVoiceWaiters();
}

function normalizeAudioSrc(src: string) {
  try {
    return new URL(src, typeof window !== "undefined" ? window.location.href : "http://localhost").href;
  } catch {
    return src;
  }
}

function normalizeAudioVolume(volume: number) {
  return Math.max(0, Math.min(1, volume));
}

export async function primeAudioPlayback(): Promise<boolean> {
  if (audioUnlocked) {
    return true;
  }

  try {
    const audio = new Audio(audioNotification);
    audio.volume = 0.001;
    audio.muted = false;
    await audio.play();
    audio.pause();
    audio.currentTime = 0;
    audioUnlocked = true;
    return true;
  } catch {
    return false;
  }
}

function playNext() {
  if (audioQueue.length === 0) {
    isPlaying = false;
    return;
  }
  isPlaying = true;
  const { src, volume } = audioQueue.shift()!;
  try {
    const audio = new Audio(src);
    audio.volume = normalizeAudioVolume(volume);
    audio.muted = muted;
    currentAudio = audio;
    queuedSignals.add(audio);
    audio.addEventListener("ended", () => {
      currentAudio = null;
      // Small gap between sounds
      setTimeout(playNext, 300);
    });
    audio.addEventListener("error", () => {
      dropVoice(audio);
      setTimeout(playNext, 100);
    });
    audio.play().catch(() => {
      dropVoice(audio);
      setTimeout(playNext, 100);
    });
  } catch {
    setTimeout(playNext, 100);
  }
}

// Play audio helper — queues instead of overlapping
export function playAudioFile(src: string, volume = 0.6): void {
  if (nonCriticalAudioSuppressed || loopingAudio) {
    return;
  }
  audioQueue.push({ src, volume: normalizeAudioVolume(volume) });
  if (!isPlaying) playNext();
}

export function playLoopingAudio(src: string, volume = 0.6): HTMLAudioElement | null {
  try {
    if (loopingAudio && loopingSrc === src) {
      loopingAudio.volume = normalizeAudioVolume(volume);
      return loopingAudio;
    }

    stopLoopingAudio();
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
    audioQueue.length = 0;
    isPlaying = false;

    const audio = new Audio(src);
    audio.loop = true;
    audio.volume = normalizeAudioVolume(volume);
    audio.muted = muted;
    loopingAudio = audio;
    loopingSrc = src;
    audio.play().catch(() => {
      loopingAudio = null;
      loopingSrc = null;
    });
    return audio;
  } catch {
    return null;
  }
}

export function stopLoopingAudio(): void {
  if (!loopingAudio) {
    loopingSrc = null;
    return;
  }

  loopingAudio.pause();
  loopingAudio.currentTime = 0;
  loopingAudio = null;
  loopingSrc = null;
}

export function playTwoToneNotification(src: string, volume = 0.55, gapMs = 180): void {
  if (nonCriticalAudioSuppressed || loopingAudio) {
    return;
  }

  playAudioFile(src, volume);
  if (typeof window !== "undefined") {
    window.setTimeout(() => playAudioFile(src, volume), gapMs);
  }
}

// Stop current audio immediately
export function stopCurrentAudio(): void {
  stopLoopingAudio();
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  currentNarration = null;
  audioQueue.length = 0;
  isPlaying = false;
}

/** Обрывает речь. Повторяющийся звонок и короткие сигналы не трогает. */
export function stopVoiceAudio(): void {
  if (!currentAudio || queuedSignals.has(currentAudio)) return;
  if ([audioRingtone, audioMessenger, audioNotification, audioVideocall].some(isCurrentAudioSource)) return;
  currentAudio.pause();
  currentAudio.currentTime = 0;
  currentAudio = null;
  isPlaying = false;
  if (audioQueue.length) playNext();
}

/**
 * Выполняет действие после текущей записи (доиграла, оборвана или не запустилась),
 * а если ничего не играет — сразу. Пока идёт ролик, действие ждёт и его конца.
 * Так ждёт только отложенный звонок: новый звонит сразу, в том числе поверх ролика.
 * Возвращает отмену.
 */
export function afterCurrentVoice(action: () => void): () => void {
  let detach = () => {};
  const cancel = () => {
    voiceWaiters.delete(wait);
    detach();
  };
  function wait() {
    detach();
    const voice = currentAudio;
    const sounding = Boolean(voice && !voice.ended && !voice.paused && !voice.error);
    if (!sounding && !nonCriticalAudioSuppressed) {
      cancel();
      action();
      return;
    }
    voiceWaiters.add(wait);
    if (!voice || !sounding) return;
    const events = ["ended", "pause", "error"];
    events.forEach((type) => voice.addEventListener(type, wait));
    detach = () => {
      events.forEach((type) => voice.removeEventListener(type, wait));
      detach = () => {};
    };
  }
  wait();
  return cancel;
}

export function isCurrentAudioSource(src: string | null | undefined): boolean {
  if (!currentAudio || !src) {
    return false;
  }

  const currentSrc = currentAudio.currentSrc || currentAudio.src;
  return currentSrc === normalizeAudioSrc(src);
}

// Play a file immediately (for replay button — skip queue)
export function playAudioImmediate(src: string, volume = 0.7): HTMLAudioElement | null {
  if (nonCriticalAudioSuppressed) {
    return null;
  }
  try {
    stopCurrentAudio();
    const audio = new Audio(src);
    audio.volume = normalizeAudioVolume(volume);
    audio.muted = muted;
    currentAudio = audio;
    audio.addEventListener("ended", () => { currentAudio = null; isPlaying = false; });
    audio.addEventListener("error", () => dropVoice(audio));
    audio.play().catch(() => dropVoice(audio));
    isPlaying = true;
    return audio;
  } catch {
    return null;
  }
}

export function speakNarration(text: string): void {
  // Robot narration is intentionally disabled.
  void text;
}

export { audioNotification };

export function setNonCriticalAudioSuppressed(value: boolean): void {
  nonCriticalAudioSuppressed = value;
  if (value) {
    stopCurrentAudio();
  } else {
    notifyVoiceWaiters();
  }
}
