import { cn } from "@/lib/utils";

/**
 * Авторская планка продукта — одна строка по центру внизу основного экрана.
 * Версия продукта (системная инфо) — мелким текстом в правом нижнем углу.
 * Использовать на основных экранах: авторизация, администратор, оценщик, симуляция.
 *
 * className может переопределять позиционирование (напр. "fixed inset-x-0 bottom-0").
 * Используем cn (tailwind-merge), чтобы переданный position корректно перекрывал базовый relative.
 */
export function ProductFooter({
  version = "Product UI v4.2",
  className = "",
  onVersionClick,
  licenses = false,
}: {
  version?: string;
  className?: string;
  /** Клик по версии открывает историю изменений. Без обработчика версия остаётся подписью. */
  onVersionClick?: () => void;
  /** Ссылка на уведомления о сторонних материалах. */
  licenses?: boolean;
}) {
  return (
    <div className={cn("dns-product-footer relative z-10 mt-6 flex items-center justify-center px-4 py-3", className)}>
      <span className="dns-product-footer-text text-center text-[11px] font-medium leading-none">
        Developed by MV &amp; AL72o.&nbsp;&nbsp;Copyright © 2026 DNS Retail LLC. All rights reserved.
      </span>
      {licenses && (
        <a href="/THIRD_PARTY_NOTICES.txt" target="_blank" rel="noreferrer" className="absolute bottom-2 left-4 text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/60 underline decoration-dotted underline-offset-2 transition hover:text-foreground">
          Лицензии
        </a>
      )}
      {version ? (
        onVersionClick ? (
          <button
            type="button"
            onClick={onVersionClick}
            title="История изменений продукта"
            className="absolute bottom-2 right-4 hidden text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/60 underline decoration-dotted underline-offset-2 transition hover:text-foreground sm:block"
          >
            {version}
          </button>
        ) : (
          <span className="pointer-events-none absolute bottom-2 right-4 hidden text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/50 sm:block">
            {version}
          </span>
        )
      ) : null}
    </div>
  );
}
