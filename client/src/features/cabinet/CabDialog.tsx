/** Окно нового вида: порталом, с той же темой и классом-областью. */
import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCabScope } from "./CabShell";

export function CabDialog({ title, description, onClose, wide = false, side = false, testId, children }: {
  title: string;
  description?: string;
  onClose: () => void;
  wide?: boolean;
  /** Панель у правого края: справка поверх текущего экрана. */
  side?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const { scope } = useCabScope();
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className={`${scope} cab-dialog ${side ? "cab-side" : wide ? "max-w-4xl" : "max-w-xl"}`} data-testid={testId} {...(description ? {} : { "aria-describedby": undefined })}>
        <div className="cab-dialog-frame">
          <DialogHeader className="text-left">
            <DialogTitle className="cab-dialog-title">{title}</DialogTitle>
            {description && <DialogDescription className="cab-mute">{description}</DialogDescription>}
          </DialogHeader>
          {/* Прокручивается только содержимое: заголовок окна всегда на виду. */}
          <div className="cab-stack cab-dialog-body">{children}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Переключатель из двух и более равноправных значений. */
export function Segmented<T extends string | number>({ label, value, options, onChange, disabled }: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="cab-sg" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} className={value === id ? "cab-on" : undefined} onClick={() => onChange(id)} disabled={disabled}>
          {text}
        </button>
      ))}
    </div>
  );
}
