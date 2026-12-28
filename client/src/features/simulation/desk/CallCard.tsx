import { MessageCircle, Phone, Video } from "lucide-react";
import { CALL_MESSAGES, RING_SECONDS, type PendingCall } from "./call-controller";
import { caller } from "./desk-model";

/** Звонок поверх обоих мониторов: взять трубку или ответить сообщением и остаться в зале. */
export default function CallCard({ call, leftMs, frozen, onAnswer, onMessage }: {
  call: PendingCall;
  leftMs: number;
  frozen: boolean;
  onAnswer: () => void;
  onMessage: (message: string) => void;
}) {
  const video = call.kind === "video";
  const { name, role } = caller(call);
  const Icon = video ? Video : Phone;
  const label = video ? "Видеозвонок" : "Звонок";
  return (
    <div className="sd-call-wrap">
      <div className={`sd-call sd-glass ${frozen ? "sd-off" : ""}`} role="alertdialog" aria-label={`${label}: ${name}`} data-testid="desk-call">
        <span className="sd-ava"><Icon /></span>
        <span className="sd-who">
          <small>{label}</small>
          <b>{name}</b>
          <small>{role}</small>
        </span>
        <button type="button" className="sd-btn sd-primary" disabled={frozen} onClick={onAnswer} data-testid="call-answer">
          <Icon />Ответить
        </button>
        <span className="sd-msgs" role="group" aria-label="Или ответить сообщением">
          {CALL_MESSAGES.map((message, index) => (
            <button key={message} type="button" className="sd-btn" disabled={frozen} onClick={() => onMessage(message)} data-testid={`call-message-${index}`}>
              <MessageCircle />{message}
            </button>
          ))}
        </span>
        <span className="sd-ln"><i style={{ width: `${Math.max(0, Math.min(100, (leftMs / (RING_SECONDS * 1000)) * 100))}%` }} /></span>
      </div>
    </div>
  );
}
