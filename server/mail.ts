import nodemailer, { type Transporter } from "nodemailer";
import { z } from "zod";

/**
 * Единая почтовая служба SimCenter/ЗРД. Конфигурируется через .env (generic SMTP,
 * рассчитано на корпоративный Exchange). Если SMTP не задан — мягкий отказ
 * (NOT_CONFIGURED), без падения сервера. Ящик one-way (без обратной коммуникации) —
 * поэтому КАЖДОЕ письмо обязано нести служебную подпись MANDATORY_FOOTER.
 */

const DEFAULT_RECIPIENTS = ["vasilcov.m@dns-shop.ru", "Lyubimov.AI@dns-shop.ru"];

/** Обязательная подпись one-way ящика — добавляется в конец КАЖДОГО письма без исключений. */
const MANDATORY_FOOTER =
  "Данная рассылка автоматическая и не предполагает обратную коммуникацию с сервисом DNS Sim. " +
  "В случае необходимости просим обращаться на почту vasilcov.m@dns-shop.ru и Lyubimov.AI@dns-shop.ru";

function withFooter(bodyText: string): string {
  return `${bodyText}\n\n---\n${MANDATORY_FOOTER}`;
}

/** Снимает кавычки вокруг всего значения; "a","b" и "Имя" <a@b> не трогаются. */
function unquote(value: string): string {
  return value.trim().replace(/^(["'])((?:(?!\1).)*)\1$/, "$2").trim();
}

function getRecipients(): string[] {
  // Кавычки из .env бывают вокруг всего списка или вокруг отдельных адресов.
  const raw = unquote(process.env.FEEDBACK_RECIPIENTS ?? "");
  if (raw) {
    return raw
      .split(",")
      .map(unquote)
      .filter(Boolean);
  }
  return DEFAULT_RECIPIENTS;
}

/**
 * Адрес отправителя из FEEDBACK_FROM. Кавычки вокруг всего значения снимаются: часть загрузчиков
 * .env оставляет их в самом значении, парсер адресов считает такую строку именем без адреса,
 * и отправка падает с EENVELOPE. Кавычки только вокруг имени ("Имя" <a@b>) не трогаются.
 */
function getSender(): string {
  const raw = (process.env.FEEDBACK_FROM ?? "").trim();
  return raw.replace(/^(["'])(.*)\1$/, "$2").trim();
}

export function isFeedbackMailConfigured(): boolean {
  return Boolean(process.env.FEEDBACK_SMTP_HOST && getSender());
}

let cachedTransport: Transporter | null = null;

function getTransport(): Transporter | null {
  if (cachedTransport) {
    return cachedTransport;
  }
  const host = process.env.FEEDBACK_SMTP_HOST;
  if (!host || !getSender()) {
    return null;
  }
  const port = Number(process.env.FEEDBACK_SMTP_PORT || 587);
  const secure = String(process.env.FEEDBACK_SMTP_SECURE || "").toLowerCase() === "true" || port === 465;
  const user = process.env.FEEDBACK_SMTP_USER;
  const pass = process.env.FEEDBACK_SMTP_PASS;
  // On-prem Exchange часто имеет внутренний (self-signed/корпоративный CA) TLS-сертификат —
  // тогда нужно отключить строгую проверку: FEEDBACK_SMTP_TLS_REJECT_UNAUTHORIZED=false.
  const rejectUnauthorized = String(process.env.FEEDBACK_SMTP_TLS_REJECT_UNAUTHORIZED ?? "true").toLowerCase() !== "false";
  // Принудительный STARTTLS на 587 (Exchange submission), если сервер не отдаёт TLS сам.
  const requireTLS = String(process.env.FEEDBACK_SMTP_REQUIRE_TLS ?? "").toLowerCase() === "true";

  cachedTransport = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: requireTLS || undefined,
    auth: user && pass ? { user, pass } : undefined,
    tls: { rejectUnauthorized },
  });
  return cachedTransport;
}

/** Проверка соединения с почтовым сервером (для диагностики Exchange/SMTP без отправки письма). */
export async function verifyFeedbackTransport(): Promise<{ ok: boolean; error?: string }> {
  const transport = getTransport();
  if (!transport) {
    return { ok: false, error: "NOT_CONFIGURED" };
  }
  try {
    await transport.verify();
    return { ok: true };
  } catch (error: any) {
    return { ok: false, error: error?.message || String(error) };
  }
}

export class FeedbackMailNotConfiguredError extends Error {
  code = "NOT_CONFIGURED" as const;
  constructor() {
    super("Механизм отправки почты не настроен (нет SMTP-конфигурации).");
    this.name = "FeedbackMailNotConfiguredError";
  }
}

function requireTransport(): Transporter {
  const transport = getTransport();
  if (!transport) {
    throw new FeedbackMailNotConfiguredError();
  }
  return transport;
}

export interface FeedbackPayload {
  category: string;
  message: string;
  contact?: string | null;
  meta?: {
    role?: string | null;
    url?: string | null;
    userAgent?: string | null;
  };
}

/** Обратная связь разработчикам (внутренний канал — получатели из FEEDBACK_RECIPIENTS). */
export async function sendFeedbackMail(payload: FeedbackPayload): Promise<{ recipients: string[] }> {
  const transport = requireTransport();
  const recipients = getRecipients();
  const from = getSender();

  const lines = [
    `Категория: ${payload.category}`,
    `Контакт для ответа: ${payload.contact?.trim() ? payload.contact.trim() : "не указан"}`,
    payload.meta?.role ? `Роль отправителя: ${payload.meta.role}` : null,
    payload.meta?.url ? `Экран: ${payload.meta.url}` : null,
    payload.meta?.userAgent ? `User-Agent: ${payload.meta.userAgent}` : null,
    "",
    "Сообщение:",
    payload.message,
  ].filter((line): line is string => line !== null);

  // replyTo разбирает парсер адресов nodemailer: туда идёт только одиночный адрес.
  // Любой другой контакт остаётся строкой в тексте письма.
  const contact = z.string().trim().email().safeParse(payload.contact);
  const replyTo = contact.success ? contact.data : undefined;

  await transport.sendMail({
    from,
    to: recipients,
    subject: `[DNS SimCenter] Обратная связь · ${payload.category}`,
    text: withFooter(lines.join("\n")),
    replyTo,
  });

  return { recipients };
}

export interface MailAttachment {
  filename: string;
  content: Buffer;
}

/** «Связаться с пользователем» — оценщик пишет участнику напрямую с его корпоративной почты. */
export async function sendContactParticipantMail(input: {
  to: string;
  participantName: string;
  evaluatorName: string;
  subject: string;
  message: string;
}): Promise<void> {
  const transport = requireTransport();
  const from = getSender();
  const text = [
    `Здравствуйте, ${input.participantName}!`,
    "",
    input.message,
    "",
    `— ${input.evaluatorName || "Оценщик"}, DNS SimCenter`,
  ].join("\n");

  await transport.sendMail({
    from,
    to: input.to,
    subject: input.subject || "Сообщение от оценщика DNS SimCenter",
    text: withFooter(text),
  });
}

/** «Отправить обратную связь на почту» — итоги/отчёт участнику, с PDF-вложениями. */
export async function sendResultsMail(input: {
  to: string;
  participantName: string;
  evaluatorName: string;
  summary: string;
  attachments?: MailAttachment[];
}): Promise<void> {
  const transport = requireTransport();
  const from = getSender();
  const text = [
    `Здравствуйте, ${input.participantName}!`,
    "",
    "Ваши результаты прохождения симуляции DNS SimCenter:",
    "",
    input.summary,
    "",
    `— ${input.evaluatorName || "Оценщик"}, DNS SimCenter`,
  ].join("\n");

  await transport.sendMail({
    from,
    to: input.to,
    subject: `Результаты симуляции — ${input.participantName}`,
    text: withFooter(text),
    attachments: input.attachments?.map((a) => ({ filename: a.filename, content: a.content })),
  });
}

/** «Назначить обучение на определённую дату» — уведомление участнику о дате обучения. */
export async function sendTrainingScheduleMail(input: {
  to: string;
  participantName: string;
  evaluatorName: string;
  trainingDate: string;
  note?: string;
}): Promise<void> {
  const transport = requireTransport();
  const from = getSender();
  const text = [
    `Здравствуйте, ${input.participantName}!`,
    "",
    `Вам назначено обучение на ${input.trainingDate}.`,
    input.note?.trim() ? "" : null,
    input.note?.trim() || null,
    "",
    `— ${input.evaluatorName || "Оценщик"}, DNS SimCenter`,
  ].filter((line): line is string => line !== null).join("\n");

  await transport.sendMail({
    from,
    to: input.to,
    subject: "Назначено обучение — DNS SimCenter",
    text: withFooter(text),
  });
}
