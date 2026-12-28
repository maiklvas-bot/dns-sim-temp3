/** Каналы: письма, сообщения ТёркоГрамма и видео — список, редактор, влияние. */
import { useState } from "react";
import { MessageSquare, Pause, Play, Plus, Trash2 } from "lucide-react";
import type { CompetencyDefinition, EmailCase, MessengerCase, VideoCase } from "@shared/simulation-content";
import { CabDialog, Segmented } from "@/features/cabinet/CabDialog";
import { StructuredOptionsEditor } from "../cases/CaseEditors";
import { createEmptyChat, getChannelEntityDescription, getChannelEntityTitle, nextNumber, nextOrder } from "../admin-model";
import type { AdminWorkspaceApi } from "../hooks/useAdminWorkspace";
import ConfirmDialog from "./ConfirmDialog";
import FileButton from "./FileButton";
import { Area, Legacy, Select, Text } from "./fields";

const CHANNELS = [["email", "Почта"], ["messenger", "ТёркоГрамм"], ["video", "Видео"]] as const;
const PARTS = [["view", "Что увидит участник"], ["options", "Ответы"], ["timing", "Сроки и звук"]] as const;
const AUDIO_TYPES = "audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/ogg,audio/webm,audio/mp4,audio/x-m4a,audio/aac";
const VIDEO_TYPES = "video/mp4,video/webm,video/quicktime";
const IMAGE_TYPES = "image/png,image/jpeg,image/webp";

type Guard = (action: () => void) => () => void;

export default function AdminChannels({ admin, guard }: { admin: AdminWorkspaceApi; guard: Guard }) {
  const { channelTab, contentQuery, drafts, saving, uploading } = admin;
  const [part, setPart] = useState<(typeof PARTS)[number][0]>("view");
  const [asking, setAsking] = useState(false);
  const [chatsOpen, setChatsOpen] = useState(false);

  const content = contentQuery.data as any;
  const lists = {
    email: { items: content.emailCases as EmailCase[], selected: admin.selectedEmailId, select: admin.setSelectedEmailId, draft: admin.emailDraft as any, set: admin.setEmailDraft as (value: any) => void, state: drafts.email, name: (item: any) => item.subject || item.id },
    messenger: { items: content.messengerCases as MessengerCase[], selected: admin.selectedMessengerId, select: admin.setSelectedMessengerId, draft: admin.messengerDraft as any, set: admin.setMessengerDraft as (value: any) => void, state: drafts.messenger, name: (item: any) => item.senderName || item.id },
    video: { items: content.videoCases as VideoCase[], selected: admin.selectedVideoId, select: admin.setSelectedVideoId, draft: admin.videoDraft as any, set: admin.setVideoDraft as (value: any) => void, state: drafts.video, name: (item: any) => item.title || item.id },
  };
  const list = lists[channelTab];
  const { draft, state } = list;
  const title = CHANNELS.find(([id]) => id === channelTab)![1];

  return (
    <>
      <header className="cab-hd">
        <div className="cab-hd-title"><h1>{title}</h1><small>{state.dirty ? "Есть несохранённые изменения" : `Всего: ${list.items.length}`}</small></div>
        {channelTab === "messenger" && <button type="button" className="cab-btn" onClick={() => setChatsOpen(true)} data-testid="adm-chats"><MessageSquare />Чаты</button>}
        <button type="button" className="cab-btn" onClick={guard(() => admin.openSignalWizard(channelTab))} data-testid="adm-signal-new"><Plus />Новое</button>
        <button type="button" className="cab-btn cab-danger" onClick={() => setAsking(true)} disabled={!list.selected} data-testid="adm-signal-delete"><Trash2 />Удалить</button>
        {state.dirty && <button type="button" className="cab-btn" onClick={state.discard} data-testid="adm-signal-discard">Отменить правки</button>}
        <button type="button" className="cab-btn cab-primary" onClick={admin.saveCurrent} disabled={saving || uploading || !draft} data-testid="adm-signal-save">{saving ? "Сохраняем…" : "Сохранить"}</button>
      </header>
      <Segmented label="Канал" value={channelTab} options={CHANNELS} onChange={(next) => next !== channelTab && guard(() => admin.setChannelTab(next))()} />
      <div className="adm-channel">
        <section className="cab-pn">
          <div className="cab-stack" data-testid="adm-signals">
            {list.items.length === 0 && <p className="cab-mute">Пока пусто.</p>}
            {list.items.map((item: any) => (
              <button key={item.id} type="button" className={`cab-tile${list.selected === item.id ? " cab-on" : ""}`} aria-pressed={list.selected === item.id} onClick={() => item.id !== list.selected && guard(() => list.select(item.id))()}>
                <b>{list.name(item)}</b>
                <small>{item.id}</small>
              </button>
            ))}
          </div>
        </section>
        <section className="cab-pn" data-testid="adm-signal-editor">
          <Segmented label="Раздел редактора" value={part} options={PARTS.map(([id, label]) => [id, id === "options" ? `${label} ${draft?.options?.length || 0}` : label] as const)} onChange={setPart} />
          {!draft ? <p className="cab-mute">Выберите сигнал слева.</p>
            : part === "view" ? <ViewPart admin={admin} draft={draft} onChange={list.set} />
              : part === "options" ? (
                <Legacy>
                  <StructuredOptionsEditor title="Варианты ответа" options={draft.options || []} competencies={admin.competencies} onChange={(options) => list.set({ ...draft, options })} />
                </Legacy>
              ) : <TimingPart admin={admin} draft={draft} onChange={list.set} />}
        </section>
        <Influence admin={admin} draft={draft} />
      </div>
      {asking && (
        <ConfirmDialog title="Удалить сигнал?" text={`«${draft ? list.name(draft) : list.selected}» будет удалён. Это действие нельзя отменить.`} testId="adm-signal-confirm"
          onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); void admin.handleDeleteCurrent(); }} />
      )}
      {chatsOpen && <Chats admin={admin} onClose={() => setChatsOpen(false)} />}
    </>
  );
}

function ViewPart({ admin, draft, onChange }: { admin: AdminWorkspaceApi; draft: any; onChange: (value: any) => void }) {
  const { channelTab, assets, uploading } = admin;
  const update = (patch: Record<string, unknown>) => onChange({ ...draft, ...patch });
  const field = (key: string, label: string, options?: string[]) => <Text label={label} value={draft[key]} options={options} onChange={(value) => update({ [key]: value })} testId={`adm-signal-${key}`} />;
  const area = (key: string, label: string, rows?: number) => <Area label={label} rows={rows} value={draft[key]} onChange={(value) => update({ [key]: value })} testId={`adm-signal-${key}`} />;
  const kind = channelTab === "video" ? "video" : "image";
  const files = (assets as any[]).filter((asset) => asset.kind === kind);
  const assetKey = kind === "video" ? "videoAssetId" : "imageAssetId";
  // У видео ролик заменяет картинку, как в прежнем редакторе.
  const setAsset = (id: string | null) => update(kind === "video" ? { videoAssetId: id, imageAssetId: null } : { imageAssetId: id });
  const video = kind === "video" ? files.find((asset) => asset.id === draft.videoAssetId) : null;

  return (
    <>
      {channelTab === "email" && (
        <>
          {field("subject", "Тема")}
          <div className="cab-equal cab-col2">
            {field("from", "Отправитель", admin.emailSenderOptions)}
            {field("department", "Подразделение", admin.emailDepartmentOptions)}
          </div>
          {field("departmentColor", "Цвет отдела")}
        </>
      )}
      {channelTab === "messenger" && (
        <>
          <div className="cab-equal cab-col2">
            {field("senderName", "Отправитель", admin.messengerSenderOptions)}
            {field("senderRole", "Роль", admin.messengerRoleOptions)}
            {field("senderAvatar", "Аватар")}
            <Select label="Чат" empty="Выберите чат" value={draft.chatId} onChange={(chatId) => update({ chatId })} options={(admin.chats as any[]).map((chat) => ({ value: chat.id, label: chat.name }))} testId="adm-signal-chat" />
          </div>
        </>
      )}
      {channelTab === "video" && (
        <>
          {field("title", "Заголовок")}
          <div className="cab-equal cab-col2">
            {field("sender", "Отправитель", admin.videoSenderOptions)}
            {field("role", "Роль", admin.videoRoleOptions)}
            {field("senderAvatar", "Аватар")}
            {field("duration", "Длительность")}
          </div>
        </>
      )}
      <Select label="Компетенция" empty="Не выбрано" value={draft.primaryCompetency} onChange={(primaryCompetency) => update({ primaryCompetency })} options={(admin.competencies as CompetencyDefinition[]).map((item) => ({ value: item.id, label: item.name }))} />
      {channelTab === "email" && <>{area("preview", "Короткое превью письма", 2)}{area("body", "Текст письма", 8)}</>}
      {channelTab === "messenger" && area("message", "Сообщение")}
      {channelTab === "video" && area("situation", "Ситуация")}
      <Select label={kind === "video" ? "Видеофайл" : "Картинка"} empty={kind === "video" ? "Без видеофайла" : "Без изображения"} value={draft[assetKey]} onChange={(id) => setAsset(id || null)} options={files.map((asset) => ({ value: asset.id, label: asset.name }))} testId="adm-signal-asset" />
      <FileButton label={kind === "video" ? "Загрузить ролик" : "Загрузить картинку"} accept={kind === "video" ? VIDEO_TYPES : IMAGE_TYPES} disabled={uploading} testId="adm-signal-upload" onFile={async (file) => {
        const id = await admin.handleUploadAsset(file);
        if (id) setAsset(id);
      }} />
      {kind === "video" && <small>Без ролика участник увидит цифровой аватар. MP4, 16:9, 1280×720 или 1920×1080, до 150 МБ; лицо держите в центре кадра.</small>}
      {video?.publicUrl && <video className="adm-preview" controls playsInline preload="metadata" src={video.publicUrl} />}
    </>
  );
}

function TimingPart({ admin, draft, onChange }: { admin: AdminWorkspaceApi; draft: any; onChange: (value: any) => void }) {
  const { channelTab, audioAssets, activePreviewKey, togglePreviewAudio, uploading } = admin;
  const update = (patch: Record<string, unknown>) => onChange({ ...draft, ...patch });
  const timing = (patch: Record<string, number | null>) => update({ timing: { ...draft.timing, arrivalMinute: draft.arrivalMinute, ...patch } });
  const number = (value: string) => (value ? Number(value) : null);
  const audio = (audioAssets as any[]).find((asset) => asset.id === draft.audioAssetId);
  const key = `${channelTab}:${draft.id}`;
  const url = audio?.publicUrl || draft.audioUrl || null;
  const playing = activePreviewKey === key;

  return (
    <>
      <div className="cab-equal cab-col2">
        <Text numeric label="Минута прихода" testId="adm-signal-minute" value={draft.timing?.arrivalMinute ?? draft.arrivalMinute ?? ""}
          onChange={(value) => update({ arrivalMinute: value ? Number(value) : 0, timing: { ...draft.timing, arrivalMinute: number(value) } })} />
        <Text numeric label="Срок решения, сек" testId="adm-signal-deadline" value={draft.timing?.decisionDeadlineSeconds ?? ""} onChange={(value) => timing({ decisionDeadlineSeconds: number(value) })} />
        <Text numeric label="Повтор напоминания, сек" value={draft.timing?.reminderIntervalSeconds ?? (channelTab === "messenger" ? 5 : 180)} onChange={(value) => timing({ reminderIntervalSeconds: number(value) })} />
        <Text numeric label="Порядок показа" value={draft.sortOrder} onChange={(value) => update({ sortOrder: Number(value) })} />
      </div>
      <Select label="Озвучка" empty="Без аудио" value={draft.audioAssetId} onChange={(id) => update({ audioAssetId: id || null })} options={(audioAssets as any[]).map((asset) => ({ value: asset.id, label: asset.name }))} testId="adm-signal-audio" />
      <FileButton label="Загрузить звук" accept={AUDIO_TYPES} disabled={uploading} testId="adm-signal-upload-audio" onFile={async (file) => {
        const id = await admin.handleUploadAsset(file);
        if (id) update({ audioAssetId: id });
      }} />
      <small>Без файла участник услышит только системный сигнал канала, текст роботом не озвучивается.</small>
      <div className="cab-row">
        <button type="button" className="cab-btn" onClick={() => togglePreviewAudio(key, url)} data-testid="adm-signal-play"><Play />Слушать</button>
        <button type="button" className="cab-btn" onClick={() => playing && togglePreviewAudio(key, url)}><Pause />Пауза</button>
        {playing && <span className="cab-chip cab-ok">Играет</span>}
      </div>
    </>
  );
}

function Influence({ admin, draft }: { admin: AdminWorkspaceApi; draft: any }) {
  const rows = (admin.channelDraftBarData as any[]).filter((row) => row.value > 0);
  return (
    <section className="cab-pn adm-influence" data-testid="adm-influence">
      <h2>Влияние сигнала</h2>
      {!draft ? <p className="cab-mute">Выберите сигнал слева.</p> : (
        <>
          <b>{getChannelEntityTitle(draft, admin.channelTab)}</b>
          <small className="adm-clamp">{getChannelEntityDescription(draft, admin.channelTab) || "Описание сигнала пока не заполнено."}</small>
          {rows.length === 0 && <p className="cab-mute">В вариантах ответа компетенции не заполнены.</p>}
          {rows.map((row) => (
            <div key={row.competencyId ?? row.competency ?? row.name} className="adm-comp">
              <span>{row.competency ?? row.name}</span>
              <span className="cab-ln"><i style={{ width: `${Math.min(100, row.value * 20)}%` }} /></span>
              <b className="cab-n">{Number(row.value).toFixed(1)}</b>
            </div>
          ))}
          <small>Среднее влияние вариантов ответа по каждой компетенции.</small>
        </>
      )}
    </section>
  );
}

function Chats({ admin, onClose }: { admin: AdminWorkspaceApi; onClose: () => void }) {
  const { chatDraft, setChatDraft, selectedChatId, setSelectedChatId, drafts } = admin;
  const chats = admin.chats as any[];
  const [asking, setAsking] = useState<"delete" | (() => void) | null>(null);
  // Строку участников держим как набрана: разбор на лету съедал бы запятую.
  const [members, setMembers] = useState<{ id: string; text: string } | null>(null);
  const update = (patch: Record<string, unknown>) => setChatDraft((current) => (current ? { ...current, ...patch } : current));
  const guard = (action: () => void) => () => (drafts.chat.dirty ? setAsking(() => action) : action());
  const membersText = chatDraft && members?.id === chatDraft.id ? members.text : (chatDraft?.members || []).join(", ");

  return (
    <CabDialog title="Чаты и участники групп" description="Чаты ТёркоГрамма, куда приходят сообщения" onClose={guard(onClose)} wide testId="adm-chats-dialog">
      <div className="cab-row cab-wrap">
        {chats.map((chat) => (
          <button key={chat.id} type="button" className={`cab-btn${selectedChatId === chat.id ? " cab-primary" : ""}`} aria-pressed={selectedChatId === chat.id}
            onClick={() => {
              // Клик по выбранному чату из нового, ещё не сохранённого, возвращает к нему.
              if (chat.id === selectedChatId && chatDraft?.id === chat.id) return;
              guard(() => { drafts.chat.discard(); setSelectedChatId(chat.id); })();
            }}>{chat.name || chat.id}</button>
        ))}
        <button type="button" className="cab-btn" onClick={guard(() => drafts.chat.start(createEmptyChat(nextNumber(chats), nextOrder(chats))))} data-testid="adm-chat-new"><Plus />Новый чат</button>
      </div>
      {chatDraft && (
        <>
          <div className="cab-equal cab-col3">
            <Text numeric label="Порядок" value={chatDraft.sortOrder} onChange={(value) => update({ sortOrder: Number(value) })} />
            <Text label="Название" value={chatDraft.name} onChange={(name) => update({ name })} testId="adm-chat-name" />
            <Text label="Аватар" value={chatDraft.avatar} onChange={(avatar) => update({ avatar })} />
            <Text label="Роль" value={chatDraft.role || ""} onChange={(role) => update({ role })} />
            <Text label="Иконка" value={chatDraft.icon || ""} onChange={(icon) => update({ icon })} />
            <Text label="Участники через запятую" value={membersText} testId="adm-chat-members" onChange={(text) => {
              setMembers({ id: chatDraft.id, text });
              update({ members: text.split(",").map((item) => item.trim()).filter(Boolean) });
            }} />
          </div>
          <label className="cab-row"><input type="checkbox" className="adm-check" checked={chatDraft.isGroup} onChange={(event) => update({ isGroup: event.target.checked })} />Групповой чат</label>
          <div className="cab-row cab-end">
            <button type="button" className="cab-btn cab-danger" onClick={() => setAsking("delete")} disabled={!selectedChatId || chatDraft.id !== selectedChatId} data-testid="adm-chat-delete"><Trash2 />Удалить чат</button>
            <button type="button" className="cab-btn cab-primary" onClick={admin.saveChatDraft} data-testid="adm-chat-save">Сохранить чат</button>
          </div>
        </>
      )}
      {asking && (
        <div className="cab-note cab-note-bad" role="alert" data-testid="adm-chat-ask">
          <p>{asking === "delete" ? `Удалить чат «${chatDraft?.name}»? Это действие нельзя отменить.` : "Изменения в чате не сохранены. Отменить их?"}</p>
          <div className="cab-row cab-end">
            <button type="button" className="cab-btn" onClick={() => setAsking(null)}>Оставить</button>
            <button type="button" className="cab-btn cab-danger" data-testid="adm-chat-yes" onClick={() => {
              setAsking(null);
              if (asking === "delete") void admin.deleteChatDraft();
              else { drafts.chat.discard(); asking(); }
            }}>{asking === "delete" ? "Удалить" : "Отменить правки"}</button>
          </div>
        </div>
      )}
    </CabDialog>
  );
}
