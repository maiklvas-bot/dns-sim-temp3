import { useState, type ReactNode } from "react";
import { FloatingCard } from "@/components/floating-card";

/** Подсказка стола: порталом в body, поэтому её не режут ни монитор, ни колонка. */
export function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; title: string; text?: string; above?: boolean } | null>(null);
  /** side: сбоку от кнопки, чтобы не закрывать соседние пункты списка. */
  const bind = (title: string, text?: string, place?: "side") => {
    const show = (event: { currentTarget: Element }) => {
      const box = event.currentTarget.getBoundingClientRect();
      // Внизу окна (панель кнопок) подсказка открывается над кнопкой, не закрывая её.
      const low = box.bottom > window.innerHeight * 0.8;
      setTip(place === "side"
        ? { x: box.right, y: box.top - 8, title, text }
        : { x: box.left, y: low ? box.top : box.bottom, above: low, title, text });
    };
    const hide = () => setTip(null);
    // От щелчка фокус тоже приходит, но подсказка нужна только при наведении и с клавиатуры.
    const focus = (event: { currentTarget: Element }) => { if (event.currentTarget.matches(":focus-visible")) show(event); };
    return { onMouseEnter: show, onMouseLeave: hide, onFocus: focus, onBlur: hide, onPointerDown: hide };
  };
  const node: ReactNode = tip ? (
    <FloatingCard anchor={tip} width={260} gap={8} above={tip.above} className="sd-tip">
      <b className="block text-sm text-popover-foreground">{tip.title}</b>
      {tip.text && <span className="mt-1 block text-xs text-popover-foreground">{tip.text}</span>}
    </FloatingCard>
  ) : null;
  return { bind, node };
}

export type TipBind = ReturnType<typeof useTip>["bind"];
