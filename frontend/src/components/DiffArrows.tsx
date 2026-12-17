import { useMemo } from 'react';
import type { MovedGuest, Table } from '../types/contract';

export interface HoveredArrowInfo {
  moved: MovedGuest;
  midX: number;
  midY: number;
}

interface DiffArrowsProps {
  moved: MovedGuest[];
  tables: Table[];
  hoveredArrow: HoveredArrowInfo | null;
  onHoverArrow: (info: HoveredArrowInfo | null) => void;
}

interface ComputedArrow {
  moved: MovedGuest;
  pathD: string;
  midX: number;
  midY: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export function DiffArrows({
  moved,
  tables,
  hoveredArrow,
  onHoverArrow,
}: DiffArrowsProps) {
  const arrows = useMemo<ComputedArrow[]>(() => {
    const tableById = new Map<string, Table>(tables.map((t) => [t.id, t]));
    const pairOffsetCount = new Map<string, number>();
    const results: ComputedArrow[] = [];

    for (const item of moved) {
      const from = tableById.get(item.from_table_id);
      const to = tableById.get(item.to_table_id);
      if (!from || !to || from.id === to.id) continue;

      const pairKey = `${from.id}->${to.id}`;
      const idx = pairOffsetCount.get(pairKey) ?? 0;
      pairOffsetCount.set(pairKey, idx + 1);

      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      // Trim start/end slightly outside table node radius (~34px)
      const startX = from.x + ux * 36;
      const startY = from.y + uy * 36;
      const endX = to.x - ux * 40;
      const endY = to.y - uy * 40;

      // Normal vector for smooth curve arc; fan parallel moves between the same two tables
      const nx = -uy;
      const ny = ux;
      const curveDirection = idx % 2 === 0 ? -1 : 1;
      const curveMagnitude = 42 + Math.floor(idx / 2) * 26;
      const ctrlX = (startX + endX) / 2 + nx * curveMagnitude * curveDirection;
      const ctrlY = (startY + endY) / 2 + ny * curveMagnitude * curveDirection;

      // Quadratic Bezier midpoint at t=0.5
      const midX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
      const midY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;

      results.push({
        moved: item,
        pathD: `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`,
        midX,
        midY,
        startX,
        startY,
        endX,
        endY,
      });
    }

    return results;
  }, [moved, tables]);

  if (arrows.length === 0) {
    return null;
  }

  return (
    <g className="diff-arrows-layer" aria-label="Moved guest diff arrows">
      <defs>
        <marker
          id="diff-arrowhead"
          markerWidth="9"
          markerHeight="7"
          refX="7"
          refY="3.5"
          orient="auto"
        >
          <polygon points="0 0, 9 3.5, 0 7" fill="#d97706" />
        </marker>
        <marker
          id="diff-arrowhead-active"
          markerWidth="10"
          markerHeight="8"
          refX="8"
          refY="4"
          orient="auto"
        >
          <polygon points="0 0, 10 4, 0 8" fill="#b45309" />
        </marker>
      </defs>

      {arrows.map((arrow) => {
        const isHovered = hoveredArrow?.moved.guest_id === arrow.moved.guest_id;
        return (
          <g
            key={`${arrow.moved.guest_id}-${arrow.moved.from_table_id}-${arrow.moved.to_table_id}`}
            className={`diff-arrow-item ${isHovered ? 'is-hovered' : ''}`}
            onMouseEnter={() =>
              onHoverArrow({
                moved: arrow.moved,
                midX: arrow.midX,
                midY: arrow.midY,
              })
            }
            onMouseLeave={() => onHoverArrow(null)}
          >
            {/* Wide invisible hit target for easy hovering */}
            <path d={arrow.pathD} fill="none" stroke="transparent" strokeWidth={18} />

            {/* Soft glow under-stroke */}
            <path
              d={arrow.pathD}
              fill="none"
              stroke={isHovered ? 'rgba(180, 83, 9, 0.28)' : 'rgba(217, 119, 6, 0.18)'}
              strokeWidth={isHovered ? 7 : 5}
              strokeLinecap="round"
            />

            {/* Animated curved SVG arrow */}
            <path
              d={arrow.pathD}
              className="diff-arrow-path"
              fill="none"
              stroke={isHovered ? '#b45309' : '#d97706'}
              strokeWidth={isHovered ? 3 : 2.3}
              strokeDasharray="7 5"
              strokeLinecap="round"
              markerEnd={isHovered ? 'url(#diff-arrowhead-active)' : 'url(#diff-arrowhead)'}
            />

            {/* Midpoint pill badge */}
            <g transform={`translate(${arrow.midX.toFixed(1)}, ${arrow.midY.toFixed(1)})`}>
              <rect
                x={-34}
                y={-11}
                width={68}
                height={22}
                rx={11}
                fill={isHovered ? '#92400e' : '#fffbeb'}
                stroke={isHovered ? '#78350f' : '#f59e0b'}
                strokeWidth={1.3}
              />
              <text
                x={0}
                y={4}
                textAnchor="middle"
                fontSize={10}
                fontWeight={700}
                fill={isHovered ? '#ffffff' : '#92400e'}
              >
                {arrow.moved.from_table_id}→{arrow.moved.to_table_id}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
}
