/**
 * Черновик, который знает, что пришло с сервера: по расхождению виден
 * несохранённый. Новый вид не даёт обновлению контента затереть такую правку.
 */
import { useRef, useState } from "react";

const NEW = "new";

export function useTrackedDraft<T>(initial: T) {
  const [draft, setDraft] = useState<T>(initial);
  const baseline = useRef("");
  // Что было загружено до нового объекта: отмена возвращает к нему.
  const before = useRef("");
  const latest = useRef(draft);
  latest.current = draft;

  const differs = () => latest.current !== null && baseline.current !== "" && JSON.stringify(latest.current) !== baseline.current;

  return {
    draft,
    setDraft,
    dirty: differs(),
    /** Принять то, что пришло с сервера; keep бережёт правку того же объекта. */
    load: (next: T, keep = false) => {
      const current = latest.current as { id?: string } | null;
      if (keep && next !== null && current?.id === (next as { id?: string }).id && differs()) return;
      baseline.current = next === null ? "" : JSON.stringify(next);
      setDraft(next);
    },
    /** Ещё не сохранённый объект: несохранён целиком. */
    start: (next: T) => {
      if (baseline.current !== NEW) before.current = baseline.current;
      baseline.current = NEW;
      setDraft(next);
    },
    markSaved: (value: T) => { baseline.current = JSON.stringify(value); },
    discard: () => {
      if (baseline.current === NEW) {
        baseline.current = before.current;
        setDraft(before.current ? JSON.parse(before.current) : (null as T));
      } else if (baseline.current) setDraft(JSON.parse(baseline.current));
    },
  };
}
