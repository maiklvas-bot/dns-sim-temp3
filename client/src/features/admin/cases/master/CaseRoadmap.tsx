import { useMemo, useState } from "react";
import { FloatingCard } from "@/components/floating-card";
import type { SimCase } from "@shared/simulation-content";
import { validateCase } from "@shared/case-validation";
import { buildRoadmapLayout, type NodeState, type RoadmapNode } from "./case-roadmap-layout";
import type { MasterStepId } from "./case-master-support";
import { useCaseFloat } from "../words-context";

/**
 * Дерево кейса — мастер целиком: карточка, пять этапов, подблоки каждого этапа
 * и добавленные автором элементы. Наборы свёрнуты под «+», раскрывает их автор.
 *
 * Незакрытое уходит в тень, заполненное светится, активный этап подсвечен.
 * Вписывается в панель через viewBox, поэтому полос прокрутки нет.
 *
 * Единственное действие — раскрыть или свернуть набор. Переходов по клику нет:
 * это карта, а не навигация.
 */

// Цвета берутся из переменных темы: SVG-заливки задаются атрибутами, а ремап
// хардкод-хексов в admin.css работает по классам и до них не дотягивается.
const STATE_STYLE: Record<NodeState, { fill: string; stroke: string; text: string; opacity: number }> = {
  dim: {
    fill: "var(--roadmap-dim-fill)",
    stroke: "var(--roadmap-dim-stroke)",
    text: "var(--roadmap-dim-text)",
    opacity: 0.65,
  },
  partial: {
    fill: "var(--roadmap-partial-fill)",
    stroke: "var(--dns-orange-hex)",
    text: "var(--roadmap-partial-text)",
    opacity: 1,
  },
  bright: {
    fill: "var(--roadmap-bright-fill)",
    stroke: "#54d28c",
    text: "var(--roadmap-bright-text)",
    opacity: 1,
  },
};

/** Длина строки в узле зависит от его ширины: обрезаем, чтобы текст не выезжал. */
function clipToWidth(text: string, width: number, fontSize: number): string {
  const perChar = fontSize * 0.55;
  const limit = Math.max(3, Math.floor((width - 8) / perChar));
  const value = (text || "").trim();
  return value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;
}

export function CaseRoadmap({
  caseInput,
  activeStepId,
  scale,
}: {
  caseInput: SimCase;
  /** Активный этап мастера подсвечивается в дереве — но переход по клику не предусмотрен. */
  activeStepId: MasterStepId | null;
  /** Без него схема вписывается в панель; с ним рисуется в этом масштабе и прокручивается. */
  scale?: number;
}) {
  const floatClass = useCaseFloat();
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [hovered, setHovered] = useState<{ node: RoadmapNode; x: number; y: number } | null>(null);

  const layout = useMemo(() => {
    const issues = validateCase(caseInput);
    return buildRoadmapLayout(caseInput, issues.length, expandedKeys);
  }, [caseInput, expandedKeys]);

  const toggle = (key: string) => {
    setExpandedKeys((keys) => (keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key]));
  };

  return (
    <div className="dns-master-roadmap flex h-full min-h-0 flex-col">
      <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8aa2c4]">
        Дерево кейса
      </div>
      <div className="dns-master-hint mt-1">
        Мастер целиком. «+» раскрывает набор, наведение объясняет блок.
      </div>

      {/* Холст вписывается в панель: viewBox масштабирует схему, прокрутки не появляется. */}
      <div
        className="dns-master-roadmap-canvas relative mt-2 min-h-0 flex-1 overflow-hidden"
        onMouseLeave={() => setHovered(null)}
      >
        <svg
          width={scale ? layout.width * scale : "100%"}
          height={scale ? layout.height * scale : "100%"}
          // Стилем, а не только атрибутом: общие правила задают svg ширину по панели.
          style={scale ? { width: layout.width * scale, height: layout.height * scale, maxWidth: "none" } : undefined}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          preserveAspectRatio="xMinYMin meet"
          role="img"
          aria-label="Дерево кейса: этапы мастера, их подблоки, шаги и варианты ответа"
        >
          {layout.edges.map((edge) => (
            <path
              key={edge.key}
              d={edge.path}
              fill="none"
              stroke="var(--roadmap-edge)"
              strokeWidth={1.2}
              opacity={edge.dimmed ? 0.25 : 0.7}
            />
          ))}

          {layout.nodes.map((node) => {
            const style = STATE_STYLE[node.state];
            const active = node.stepId !== null && node.stepId === activeStepId;
            const fontSize = node.depth === 0 ? 12 : node.depth === 1 ? 11 : 10;
            const togglable = node.hasChildren && node.depth > 0;
            const textX = node.x + (togglable ? 20 : 7);
            return (
              <g
                key={node.key}
                opacity={style.opacity}
                onMouseEnter={(event) =>
                  // Координаты окна, а не контейнера: карточка живёт в портале.
                  setHovered({ node, x: event.clientX, y: event.clientY })
                }
              >
                <rect
                  x={node.x}
                  y={node.y}
                  width={node.width}
                  height={node.height}
                  rx={node.depth === 0 ? node.height / 2 : 5}
                  fill={style.fill}
                  stroke={active ? "var(--dns-orange-hex)" : style.stroke}
                  strokeWidth={active ? 2 : 1}
                />

                {togglable && (
                  /* Единственное действие в дереве: раскрыть или свернуть набор. */
                  <g
                    className="cursor-pointer"
                    onClick={() => toggle(node.key)}
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.collapsed ? "Раскрыть" : "Свернуть"} ${node.title}`}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") toggle(node.key);
                    }}
                  >
                    <rect
                      x={node.x + 4}
                      y={node.y + 5}
                      width={12}
                      height={12}
                      rx={3}
                      fill="var(--roadmap-dim-fill)"
                      stroke={style.stroke}
                      strokeWidth={1}
                    />
                    <path
                      d={
                        node.collapsed
                          ? `M ${node.x + 10} ${node.y + 8} L ${node.x + 10} ${node.y + 14} M ${node.x + 7} ${node.y + 11} L ${node.x + 13} ${node.y + 11}`
                          : `M ${node.x + 7} ${node.y + 11} L ${node.x + 13} ${node.y + 11}`
                      }
                      stroke={style.text}
                      strokeWidth={1.6}
                      strokeLinecap="round"
                    />
                  </g>
                )}

                <text
                  x={textX}
                  y={node.y + node.height / 2 + fontSize / 3}
                  fontSize={fontSize}
                  fontWeight={node.depth <= 1 ? 700 : 500}
                  fill={style.text}
                >
                  {clipToWidth(node.title, node.width - (textX - node.x), fontSize)}
                </text>
              </g>
            );
          })}
        </svg>

        {hovered && (
          <FloatingCard anchor={{ x: hovered.x, y: hovered.y }} className={floatClass}>
            <div className="text-[12px] font-bold text-white">{hovered.node.title}</div>
            <div className="mt-1 text-[12px] leading-relaxed text-[#b8c7df]">{hovered.node.hint}</div>
            {hovered.node.hasChildren && (
              <div className="mt-1.5 text-[11px] text-[#8ec5ff]">
                {hovered.node.collapsed
                  ? `Внутри элементов: ${hovered.node.childCount}. Нажмите «+», чтобы раскрыть.`
                  : `Раскрыто, элементов: ${hovered.node.childCount}.`}
              </div>
            )}
          </FloatingCard>
        )}
      </div>
    </div>
  );
}
