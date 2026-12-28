/** Мелкие элементы нового вида: переключатель и копирование кода. */
import { Copy } from "lucide-react";
import { TipButton } from "./CabShell";

export function Switch({ checked, onChange, label, testId }: { checked: boolean; onChange: (value: boolean) => void; label: string; testId?: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="cab-sw" onClick={() => onChange(!checked)} data-testid={testId} />;
}

export function CodeButton({ code, copied, onCopy }: { code: string; copied: boolean; onCopy: () => void }) {
  return (
    <TipButton tip={copied ? "Скопировано" : "Скопировать"} className="cab-btn cab-code-copy" aria-label={`Скопировать код ${code}`} onClick={onCopy}>
      <span className="cab-n">{code}</span><Copy />
    </TipButton>
  );
}
