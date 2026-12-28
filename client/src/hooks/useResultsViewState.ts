import { useState } from "react";

/**
 * Что открыто на итогах нового вида. Живёт в странице, а не в виде: при смене ширины
 * вид подменяется старым и возвращается, а вкладка, план и окно письма остаются.
 */
export function useResultsViewState() {
  const [tab, setTab] = useState(0);
  const [plan, setPlan] = useState("");
  const [mail, setMail] = useState(false);
  return { tab, setTab, plan, setPlan, mail, setMail };
}
