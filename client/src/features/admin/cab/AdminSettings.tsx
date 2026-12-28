/** Настройки: ритм смены, звуки и картинки, инструкция участнику, почта сервера. */
import { Pause, Play } from "lucide-react";
import { getSignalSoundOptions, resolveChannelSoundSource, type SignalSoundOption } from "@/data/audio-map";
import {
  DEFAULT_SIMULATION_BRIEFING_HTML, SIMULATION_BRIEFING_VIDEO_PLACEHOLDER, SIMULATION_BRIEFING_VIDEO_SNIPPET,
  resolveSimulationBriefingHtml,
} from "@/lib/runtime-content";
import { CASE_AUTHORING_WIKI } from "../admin-wiki-content";
import { EXPECTATION_LABELS, getSystemSoundChannel, SETTINGS_FIELD_INFO, TIME_PROFILE_CONFIG } from "../admin-model";
import type { SystemSoundSettingKey } from "../admin-types";
import type { AdminWorkspaceApi } from "../hooks/useAdminWorkspace";

export type SettingsSection = "rhythm" | "media" | "briefing" | "mail";
export const SETTINGS_SECTIONS: ReadonlyArray<readonly [SettingsSection, string]> = [
  ["rhythm", "Ритм смены"], ["media", "Звуки и картинки"], ["briefing", "Инструкция участнику"], ["mail", "Почта сервера"],
];

/** Эти четыре значения движок смены не читает: сохраняются, но ни на что не влияют. */
const UNUSED = new Set(["firstSignalMinSeconds", "firstSignalMaxSeconds", "signalIntervalMinSeconds", "signalIntervalMaxSeconds"]);
const SOUNDS: Array<{ key: SystemSoundSettingKey; label: string; hint: string }> = [
  { key: "callSoundAssetId", label: "Звонок", hint: "Основной сигнал входящего звонка" },
  { key: "emailSoundAssetId", label: "Почта", hint: "Одиночный сигнал корпоративной почты" },
  { key: "messengerSoundAssetId", label: "ТёркоГрамм", hint: "Короткий сигнал и повтор “пилик-пилик”" },
  { key: "videoSoundAssetId", label: "Видео", hint: "Сигнал видеовызова" },
];
const COEFFICIENT = { easy: "-5% к итоговой оценке", medium: "Без поправки к итоговой оценке", hard: "+8% к итоговой оценке" };
const AUDIO_TYPES = "audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/ogg,audio/webm,audio/mp4,audio/x-m4a,audio/aac";

export default function AdminSettings({ admin, section, onSection }: {
  admin: AdminWorkspaceApi;
  section: SettingsSection;
  onSection: (section: SettingsSection) => void;
}) {
  const { saving, uploading, saveCurrent, settingsDirty } = admin;
  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>Настройки</h1><small>{settingsDirty ? "Есть несохранённые изменения" : "Темп, звуки, инструкция и почта"}</small></div>
        {settingsDirty && <button type="button" className="cab-btn" onClick={admin.discardSettings} data-testid="adm-settings-discard">Отменить изменения</button>}
        <button type="button" className="cab-btn cab-primary" onClick={saveCurrent} disabled={saving || uploading} data-testid="adm-settings-save">
          {saving ? "Сохранение..." : "Сохранить"}
        </button>
      </header>
      <div className="cab-sg" role="group" aria-label="Раздел настроек">
        {SETTINGS_SECTIONS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={section === id} className={section === id ? "cab-on" : undefined} onClick={() => onSection(id)}>{label}</button>
        ))}
      </div>
      {section === "rhythm" && <Rhythm admin={admin} />}
      {section === "media" && <Media admin={admin} />}
      {section === "briefing" && <Briefing admin={admin} />}
      {section === "mail" && <Mail admin={admin} />}
    </>
  );
}

function Rhythm({ admin }: { admin: AdminWorkspaceApi }) {
  const { settingsDraft, setSettingsDraft, expectationLevel, recommendedDifficulty } = admin;
  return (
    <div className="cab-split">
      <section className="cab-pn">
        <h2>Параметры симуляции</h2>
        <p className="cab-note">Первые четыре значения сейчас не используются: движок распределяет события сам.</p>
        <div className="cab-equal cab-col2">
          {SETTINGS_FIELD_INFO.map((field) => (
            <div key={field.key} className="cab-tile">
              <label className="cab-label">
                <span>{field.label}</span>
                <input className="cab-field" inputMode="numeric" value={String(settingsDraft[field.key] ?? "")} data-testid={`adm-set-${field.key}`}
                  onChange={(event) => setSettingsDraft((current) => ({ ...current, [field.key]: Number(event.target.value) }))} />
              </label>
              {UNUSED.has(field.key) && <span className="cab-chip cab-warn">сейчас не используется</span>}
              <details className="cab-fold">
                <summary>Что это даёт</summary>
                <div className="cab-stack"><b>{field.shortName}</b><p>{field.description}</p><p className="cab-mute">{field.effect}</p><p>{field.downExample}</p><p>{field.upExample}</p></div>
              </details>
            </div>
          ))}
        </div>
      </section>
      <div className="cab-stack">
        <section className="cab-pn" data-testid="adm-expectation">
          <h2>Уровень ожиданий</h2>
          <div className="cab-row"><b className="cab-score adm-score cab-n">{expectationLevel} из 10</b><span>{EXPECTATION_LABELS[expectationLevel - 1]}</span></div>
          <small>Считается по суммарному весу кейсов и средней требовательности по компетенциям.</small>
          <div className="adm-scale">
            {EXPECTATION_LABELS.map((label, index) => <i key={label} title={`Уровень ${index + 1}`} className={index < expectationLevel ? "adm-on" : undefined} />)}
          </div>
          {(["easy", "medium", "hard"] as const).map((key) => (
            <div key={key} className={`cab-tile ${recommendedDifficulty === key ? "cab-on" : ""}`}>
              <b>{TIME_PROFILE_CONFIG[key].label}{recommendedDifficulty === key && <span className="cab-chip cab-ok">Рекомендуется</span>}</b>
              <small>{TIME_PROFILE_CONFIG[key].recommendation}</small>
              <small>{COEFFICIENT[key]}</small>
            </div>
          ))}
          <p className="cab-note cab-note-plain">
            {settingsDraft.timeInfluenceEnabled
              ? "Влияние времени включено: при сложном профиле итоговые компетенции усиливаются, при лёгком профиле слегка снижаются."
              : "Влияние времени сейчас выключено: рекомендации по времени показываются как ориентир и не меняют финальную оценку."}
          </p>
        </section>
        <section className="cab-pn">
          <h2>WIKI: составление кейсов</h2>
          {CASE_AUTHORING_WIKI.map((part) => (
            <details key={part.title} className="cab-fold">
              <summary>{part.title}</summary>
              <ul className="cab-list">{part.items.map((item) => <li key={item}>{item}</li>)}</ul>
            </details>
          ))}
          <p className="cab-note cab-note-plain">Пример: вариант “провести планёрку и перераспределить людей” может дать Команда / мораль +5, Выдача / скорость +3 и Финансы / выручка +3. Если решение грубое и без контроля, ставьте отрицательные значения там, где магазин реально проседает.</p>
        </section>
      </div>
    </div>
  );
}

function Upload({ label, accept, onUploaded, admin, testId }: {
  label: string;
  accept: string;
  onUploaded: (assetId: string) => void;
  admin: AdminWorkspaceApi;
  testId: string;
}) {
  return (
    <label className="cab-label">
      <span>{label}</span>
      <input type="file" accept={accept} className="cab-field adm-file" data-testid={testId} disabled={admin.uploading}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          const assetId = await admin.handleUploadAsset(file);
          if (assetId) onUploaded(assetId);
        }} />
    </label>
  );
}

function Media({ admin }: { admin: AdminWorkspaceApi }) {
  const { settingsDraft, setSettingsDraft, imageAssets, audioAssets, activePreviewKey, togglePreviewAudio } = admin;
  const set = (key: string, value: string | null) => setSettingsDraft((current) => ({ ...current, [key]: value }));
  return (
    <div className="cab-equal cab-col2">
      <section className="cab-pn">
        <h2>Экран ожидания</h2>
        <select className="cab-field" aria-label="Картинка ожидания" value={settingsDraft.waitingImageAssetId || ""} onChange={(event) => set("waitingImageAssetId", event.target.value || null)} data-testid="adm-set-waiting">
          <option value="">Стандартное изображение ожидания</option>
          {imageAssets.map((asset: any) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
        </select>
        <Upload admin={admin} label="Загрузить картинку" accept="image/png,image/jpeg,image/webp" testId="adm-upload-waiting" onUploaded={(id) => set("waitingImageAssetId", id)} />
        {settingsDraft.waitingImageAssetId && (
          <img className="adm-preview" alt="Экран ожидания" src={imageAssets.find((asset: any) => asset.id === settingsDraft.waitingImageAssetId)?.publicUrl} />
        )}
      </section>
      {SOUNDS.map((field) => {
        const channel = getSystemSoundChannel(field.key);
        const uploaded: SignalSoundOption[] = audioAssets.map((asset: any) => ({ value: asset.id, label: asset.name, description: "Загруженный аудиофайл из медиатеки", isPreset: false }));
        const options = getSignalSoundOptions(channel, uploaded);
        const selected = options.find((option) => option.value === settingsDraft[field.key]);
        const previewKey = `settings:${field.key}`;
        const playing = activePreviewKey === previewKey;
        const url = resolveChannelSoundSource(settingsDraft[field.key], channel);
        return (
          <section key={field.key} className="cab-pn">
            <div className="cab-row"><h2 className="cab-sp">{field.label}</h2>{playing && <span className="cab-chip cab-ok">Играет</span>}</div>
            <small>{field.hint}</small>
            <select className="cab-field" aria-label={`Сигнал: ${field.label}`} value={settingsDraft[field.key] || ""} onChange={(event) => set(field.key, event.target.value || null)} data-testid={`adm-set-${field.key}`}>
              <option value="">Сигнал по умолчанию</option>
              {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            {selected && <small>{selected.description}</small>}
            <Upload admin={admin} label="Загрузить звук" accept={AUDIO_TYPES} testId={`adm-upload-${field.key}`} onUploaded={(id) => set(field.key, id)} />
            <div className="cab-row">
              <button type="button" className="cab-btn" onClick={() => togglePreviewAudio(previewKey, url)} data-testid={`adm-play-${field.key}`}><Play />Плей</button>
              <button type="button" className="cab-btn" onClick={() => playing && togglePreviewAudio(previewKey, url)}><Pause />Пауза</button>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Briefing({ admin }: { admin: AdminWorkspaceApi }) {
  const { settingsDraft, setSettingsDraft, videoAssets, assets } = admin;
  const set = (key: string, value: string | null) => setSettingsDraft((current) => ({ ...current, [key]: value }));
  const insertVideo = () => setSettingsDraft((current) => {
    const html = String(current.preSimulationInstructionHtml || "");
    return html.includes(SIMULATION_BRIEFING_VIDEO_PLACEHOLDER) ? current
      : { ...current, preSimulationInstructionHtml: `${html.trim()}\n\n${SIMULATION_BRIEFING_VIDEO_SNIPPET}`.trim() };
  });
  return (
    <div className="cab-split">
      <section className="cab-pn">
        <h2>Инструктаж перед стартом</h2>
        <small>HTML-инструкция показывается космонавту до начала симуляции. Поддерживаются базовые теги section, h1-h4, p, ul, ol, li, strong, em, a, video, source.</small>
        <div className="cab-row cab-wrap">
          <button type="button" className="cab-btn" onClick={() => set("preSimulationInstructionHtml", DEFAULT_SIMULATION_BRIEFING_HTML)} data-testid="adm-briefing-template">Шаблон</button>
          <button type="button" className="cab-btn" onClick={insertVideo} data-testid="adm-briefing-video">Вставить видео-блок</button>
        </div>
        <select className="cab-field" aria-label="Видеоинструктаж" value={settingsDraft.preSimulationInstructionVideoAssetId || ""} onChange={(event) => set("preSimulationInstructionVideoAssetId", event.target.value || null)}>
          <option value="">Без видеоинструктажа</option>
          {videoAssets.map((asset: any) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
        </select>
        <Upload admin={admin} label="Загрузить видео" accept="video/mp4,video/webm,video/quicktime" testId="adm-upload-briefing" onUploaded={(id) => set("preSimulationInstructionVideoAssetId", id)} />
        {settingsDraft.preSimulationInstructionVideoAssetId && (
          <video className="adm-preview" controls playsInline preload="metadata" src={videoAssets.find((asset: any) => asset.id === settingsDraft.preSimulationInstructionVideoAssetId)?.publicUrl} />
        )}
        <p className="cab-note cab-note-plain">Маркер для встраивания ролика в нужное место HTML: {SIMULATION_BRIEFING_VIDEO_PLACEHOLDER}. Если маркер не указан, выбранное видео будет добавлено в конец инструкции автоматически.</p>
        <textarea className="cab-field adm-code" rows={16} aria-label="HTML инструкции" value={String(settingsDraft.preSimulationInstructionHtml ?? "")} onChange={(event) => set("preSimulationInstructionHtml", event.target.value)} data-testid="adm-briefing-html" />
        <details className="cab-fold"><summary>Пример блока с видео</summary><pre className="adm-pre">{SIMULATION_BRIEFING_VIDEO_SNIPPET}</pre></details>
      </section>
      <section className="cab-pn">
        <h2>Предпросмотр</h2>
        <div className="cab-rich" data-testid="adm-briefing-preview" dangerouslySetInnerHTML={{
          __html: resolveSimulationBriefingHtml({
            instructionHtml: settingsDraft.preSimulationInstructionHtml,
            instructionVideoAssetId: settingsDraft.preSimulationInstructionVideoAssetId,
            assets,
          }),
        }} />
      </section>
    </div>
  );
}

function Mail({ admin }: { admin: AdminWorkspaceApi }) {
  const { mailDiag, runMailDiagnostics } = admin;
  const result = mailDiag.result;
  return (
    <section className="cab-pn">
      <h2>Почта (SMTP / Exchange)</h2>
      <small>Настраивается в .env сервера (FEEDBACK_SMTP_*). Проверка соединяется с сервером почты, письмо не отправляет.</small>
      <div className="cab-row">
        <button type="button" className="cab-btn" disabled={mailDiag.loading} onClick={runMailDiagnostics} data-testid="adm-mail-check">
          {mailDiag.loading ? "Проверяем..." : "Проверить соединение"}
        </button>
      </div>
      {result && (
        <p className={`cab-note ${result.ok ? "cab-note-ok" : "cab-note-bad"}`} role="status">
          {result.ok
            ? "Соединение и авторизация на почтовом сервере успешны — отправка писем должна работать."
            : !result.configured
              ? "SMTP не сконфигурирован: сервер не видит FEEDBACK_SMTP_HOST/FEEDBACK_FROM. Проверьте, что рядом с приложением лежит .env и сервер запущен через npm start (флаг --env-file-if-exists)."
              : `Конфигурация есть, но соединение не удалось: ${result.error || "неизвестная ошибка"}. Типовые причины: порт 587 закрыт файрволом с хоста сервера; неверный пароль; нужен FEEDBACK_SMTP_TLS_REJECT_UNAUTHORIZED=false для внутреннего сертификата Exchange.`}
        </p>
      )}
    </section>
  );
}
