/** Поля нового вида и обёртка для частей прежнего кабинета, встроенных как есть. */
import { useId, type ReactNode } from "react";
import { useDnsTheme } from "@/components/theme-toggle";
import { useCabTheme } from "@/features/cabinet/CabShell";
import { CaseFloat, CaseWords } from "../cases/words-context";
import { stagesText } from "./words";

export function Text({ label, value, onChange, options, testId, numeric }: {
  label: string;
  value: unknown;
  onChange: (value: string) => void;
  options?: string[];
  testId?: string;
  numeric?: boolean;
}) {
  const listId = useId();
  return (
    <label className="cab-label">
      <span>{label}</span>
      <input className="cab-field" list={options ? listId : undefined} inputMode={numeric ? "numeric" : undefined} value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} data-testid={testId} />
      {options && <datalist id={listId}>{options.map((option) => <option key={option} value={option} />)}</datalist>}
    </label>
  );
}

export function Area({ label, value, onChange, testId, rows = 5 }: {
  label: string;
  value: unknown;
  onChange: (value: string) => void;
  testId?: string;
  rows?: number;
}) {
  return (
    <label className="cab-label">
      <span>{label}</span>
      <textarea className="cab-field" rows={rows} value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} data-testid={testId} />
    </label>
  );
}

export function Select({ label, value, onChange, options, empty, testId }: {
  label: string;
  value: unknown;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  empty: string;
  testId?: string;
}) {
  return (
    <label className="cab-label">
      <span>{label}</span>
      <select className="cab-field" value={String(value || "")} onChange={(event) => onChange(event.target.value)} data-testid={testId}>
        <option value="">{empty}</option>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

/** Части прежнего кабинета берут его стили и тему; цвета заменяют токены (admin-cabinet.css). */
export function Legacy({ children }: { children: ReactNode }) {
  const { themeClass } = useDnsTheme();
  const { scope } = useCabTheme();
  return (
    <CaseWords.Provider value={stagesText}>
      <CaseFloat.Provider value={`${scope} adm-legacy adm-float`}>
        <div className={`adm-legacy dns-product-shell dns-admin-shell ${themeClass}`}>{children}</div>
      </CaseFloat.Provider>
    </CaseWords.Provider>
  );
}
