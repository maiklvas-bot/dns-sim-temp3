/**
 * Каркас нового вида кабинетов: фон, боковое меню, прокручиваемая середина.
 * Подсказки и окна идут порталом и получают тот же класс и тему (useCabScope).
 */
import { createContext, Fragment, useContext, useEffect, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { Moon, PanelLeftClose, Sun } from "lucide-react";
import storeBg from "@assets/store_bg.png";
import { FloatingCard } from "@/components/floating-card";
import { useDnsTheme } from "@/components/theme-toggle";
import { BRAND_ASSETS } from "@/lib/brand-assets";
import "@/styles/cabinet.css";

const NAV_KEY = "dns-simcenter-cab-nav";

const CabContext = createContext<{ scope: string; light: boolean; toggleTheme: () => void }>({
  scope: "cab-scope dns-glass-dark",
  light: false,
  toggleTheme: () => {},
});

export const useCabScope = () => useContext(CabContext);

/** Тема нового вида: для самой страницы и для окон, которые живут вне неё. */
export function useCabTheme() {
  const { theme, toggleTheme } = useDnsTheme();
  const light = theme === "light";
  return { scope: `cab-scope ${light ? "dns-glass-light cab-light" : "dns-glass-dark"}`, light, toggleTheme };
}

export function CabTheme({ children }: { children: ReactNode }) {
  return <CabContext.Provider value={useCabTheme()}>{children}</CabContext.Provider>;
}

/** Вкладки с клавиатуры: стрелки по кругу, Home и End; фокус идёт за выбором. */
export function onTabKeys(event: KeyboardEvent<HTMLElement>, index: number, count: number, select: (index: number) => void) {
  const next = { ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count, Home: 0, End: count - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  select(next);
  (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
}

export function CabLogo({ className = "cab-logo" }: { className?: string }) {
  const { light } = useCabScope();
  return <img className={className} src={light ? BRAND_ASSETS.logos.dnsSimcenterLight : BRAND_ASSETS.logos.dnsSimcenterDark} alt="DNS SimCenter" />;
}

/** Кнопка с подсказкой порталом: для значков без подписи и свёрнутого меню. */
export function TipButton({ tip, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tip: string; "data-testid"?: string }) {
  const { scope } = useCabScope();
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const show = (element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    setAnchor({ x: box.right - 4, y: box.bottom - 4 });
  };
  return (
    <>
      <button
        type="button"
        aria-label={tip}
        {...props}
        onMouseEnter={(event) => show(event.currentTarget)}
        onMouseLeave={() => setAnchor(null)}
        onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) show(event.currentTarget); }}
        onBlur={() => setAnchor(null)}
      >
        {children}
      </button>
      {anchor && (
        <FloatingCard anchor={anchor} width={220} className={`${scope} cab-tip`}>{tip}</FloatingCard>
      )}
    </>
  );
}

export interface CabMenuItem {
  id: string;
  icon: ReactNode;
  label: string;
  active?: boolean;
  /** Счётчик справа: сколько смен идёт или завершено. */
  count?: number;
  /** Подразделы открытого раздела. */
  children?: Array<{ id: string; label: string; active: boolean; onClick: () => void }>;
  onClick: () => void;
}

export interface CabMenu {
  items: CabMenuItem[];
  bottom: CabMenuItem[];
  user?: string;
  /** Много пунктов: строки плотнее, на низком окне нижняя группа — значками с подсказкой. */
  dense?: boolean;
}

function useShortWindow() {
  const [short, setShort] = useState(() => window.matchMedia("(max-height: 899px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(max-height: 899px)");
    const update = () => setShort(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return short;
}

function MenuButton({ item, collapsed }: { item: CabMenuItem; collapsed: boolean }) {
  const content = <>{item.icon}<span className="cab-tx">{item.label}</span>{item.count ? <span className="cab-tx cab-count cab-n">{item.count}</span> : null}</>;
  const props = {
    className: `cab-item${item.active ? " cab-on" : ""}`,
    onClick: item.onClick,
    "aria-current": item.active ? ("page" as const) : undefined,
    "data-testid": `cab-menu-${item.id}`,
  };
  return collapsed
    ? <TipButton tip={item.label} {...props}>{content}</TipButton>
    : <button type="button" {...props}>{content}</button>;
}

function CabNav({ items, bottom, user, dense }: CabMenu) {
  const short = useShortWindow();
  const { light, toggleTheme } = useCabScope();
  const [collapsed, setCollapsed] = useState(() => window.localStorage.getItem(NAV_KEY) === "collapsed");
  const toggle = () => {
    window.localStorage.setItem(NAV_KEY, collapsed ? "open" : "collapsed");
    setCollapsed(!collapsed);
  };
  const theme: CabMenuItem = { id: "theme", icon: light ? <Moon /> : <Sun />, label: light ? "Тёмная тема" : "Светлая тема", onClick: toggleTheme };
  // Тема стоит после обратной связи, как в образце; без неё — первой.
  const after = bottom.findIndex((item) => item.id === "feedback") + 1;
  const order = [...bottom.slice(0, after), theme, ...bottom.slice(after)];
  const icons = !!dense && short && !collapsed;
  return (
    <nav className={`cab-nav${collapsed ? " cab-collapsed" : ""}${dense ? " cab-dense" : ""}`} aria-label="Меню">
      <div className="cab-nav-head">
        <CabLogo className="" />
        <TipButton tip={collapsed ? "Развернуть меню" : "Свернуть меню"} className="cab-toggle" onClick={toggle} data-testid="cab-menu-toggle">
          <PanelLeftClose />
        </TipButton>
      </div>
      {/* Разделы прокручиваются внутри; нижняя группа («К ролям», «Выйти») видна всегда. */}
      <div className="cab-nav-items">
        {items.map((item) => (
          <Fragment key={item.id}>
            <MenuButton item={item} collapsed={collapsed} />
            {!collapsed && item.active && item.children?.map((child) => (
              <button key={child.id} type="button" className={`cab-item cab-sub${child.active ? " cab-on" : ""}`} aria-current={child.active ? "page" : undefined} onClick={child.onClick} data-testid={`cab-menu-${child.id}`}>
                <span className="cab-tx">{child.label}</span>
              </button>
            ))}
          </Fragment>
        ))}
      </div>
      <div className={`cab-nav-bottom${icons ? " cab-icons" : ""}`}>
        {!collapsed && user && <small className="cab-user">{user}</small>}
        {order.map((item) => <MenuButton key={item.id} item={item} collapsed={collapsed || icons} />)}
      </div>
    </nav>
  );
}

export function CabShell({ menu, entry = false, children }: { entry?: boolean; menu?: CabMenu; children: ReactNode }) {
  const cab = useCabTheme();
  const { scope } = cab;
  return (
    <CabContext.Provider value={cab}>
      <div className={`cab2 ${scope}${entry ? " cab-entry" : ""}`} data-testid="cab2">
        <div className="cab-scene" aria-hidden="true">
          <img src={storeBg} alt="" />
          <i className="cab-glow-cool" />
          <i className="cab-glow-warm" />
        </div>
        {menu && <CabNav {...menu} />}
        {children}
      </div>
    </CabContext.Provider>
  );
}
