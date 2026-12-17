import { useMemo } from 'react';
import type { MovedGuest, Table } from '../types/contract';
import { formatMovedReason, getTableDisplayCoords } from '../utils/seating';

export interface ActiveArrowInfo {
  moved: MovedGuest;
  midX: number;
  midY: number;
  pinned?: boolean;
}

interface DiffArrowsProps {
  moved: MovedGuest[];
  tables: Table[];
  activeArrow: ActiveArrowInfo | null;
  onHoverArrow: (info: ActiveArrowInfo | null) => void;
  onTapArrow: (info: ActiveArrowInfo) => void;
}

interface ComputedArrow {
  moved: MovedGuest;
  pathD: string;
  midX: number;
  midY: number;
  pillX: number;
  pillY: number;
}

export function DiffArrows({
  moved,
  tables,
  activeArrow,
  onHoverArrow,
  onTapArrow,
}: DiffArrowsProps) {
  const arrows = useMemo<ComputedArrow[]>(() => {
    const displayById = new Map<string, { x: number; y: number }>();
    const allPoints: Array<{ x: number; y: number }> = [];
    for (const t of tables) {
      const pos = getTableDisplayCoords(t);
      displayById.set(t.table_id, pos);
      allPoints.push(pos);
    }

    const pairOffsetCount = new Map<string, number>();
    const placedPills: Array<{ x: number; y: number }> = [];
    const results: ComputedArrow[] = [];

    for (const item of moved) {
      if (!item.from_table) continue;
      const from = displayById.get(item.from_table);
      const to = displayById.get(item.to_table);
      if (!from || !to || item.from_table === item.to_table) continue;

      const pairKey = `${item.from_table}->${item.to_table}`;
      const idx = pairOffsetCount.get(pairKey) ?? 0;
      pairOffsetCount.set(pairKey, idx + 1);

      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      // Trim cleanly outside the r=50 table halo
      const startX = from.x + ux * 54;
      const startY = from.y + uy * 54;
      const endX = to.x - ux * 58;
      const endY = to.y - uy * 58;

      const nx = -uy;
      const ny = ux;
      const curveDirection = idx % 2 === 0 ? 1 : -1;
      const curveMagnitude = 76 + Math.floor(idx / 2) * 38;
      const ctrlX = (startX + endX) / 2 + nx * curveMagnitude * curveDirection;
      const ctrlY = (startY + endY) / 2 + ny * curveMagnitude * curveDirection;

      const midX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
      const midY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;

      // Find a non-overlapping pill position near the curve midpoint
      let pillX = midX;
      let pillY = midY;
      for (let step = 0; step < 8; step++) {
        const collidesTable = allPoints.some(
          (pt) => Math.abs(pt.x - pillX) < 88 && Math.abs(pt.y - pillY) < 74
        );
        const collidesPill = placedPills.some(
          (p) => Math.abs(p.x - pillX) < 134 && Math.abs(p.y - pillY) < 34
        );
        if (!collidesTable && !collidesPill) break;
        const nudge = (step + 1) * 26 * (step % 2 === 0 ? 1 : -1);
        pillX = midX + nx * nudge;
        pillY = midY + ny * nudge;
      }
      placedPills.push({ x: pillX, y: pillY });

      results.push({
        moved: item,
        pathD: `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`,
        midX,
        midY,
        pillX,
        pillY,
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
          markerWidth="12"
          markerHeight="9"
          refX="9.5"
          refY="4.5"
          orient="auto"
        >
          <polygon points="0 0, 12 4.5, 0 9" fill="#d97706" />
        </marker>
        <marker
          id="diff-arrowhead-active"
          markerWidth="13"
          markerHeight="10"
          refX="10"
          refY="5"
          orient="auto"
        >
          <polygon points="0 0, 13 5, 0 10" fill="#92400e" />
        </marker>
      </defs>

      {arrows.map((arrow) => {
        const isActive = activeArrow?.moved.guest_id === arrow.moved.guest_id;
        const badgeLabel = `${arrow.moved.guest_id}: ${arrow.moved.from_table} → ${arrow.moved.to_table}`;
        const pillWidth = Math.max(126, badgeLabel.length * 7.2 + 20);

        const info: ActiveArrowInfo = {
          moved: arrow.moved,
          midX: arrow.pillX,
          midY: arrow.pillY,
        };

        return (
          <g
            key={`${arrow.moved.guest_id}-${arrow.moved.from_table}-${arrow.moved.to_table}`}
            className={`diff-arrow-item ${isActive ? 'is-hovered' : ''}`}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'touch') {
                onHoverArrow(info);
              }
            }}
            onPointerLeave={(e) => {
              if (e.pointerType !== 'touch') {
                onHoverArrow(null);
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              onTapArrow({ ...info, pinned: true });
            }}
            style={{ cursor: 'pointer' }}
          >
            {/* Wide invisible touch hit target */}
            <path d={arrow.pathD} fill="none" stroke="transparent" strokeWidth={32} />

            {/* Soft contrast halo under-stroke */}
            <path
              d={arrow.pathD}
              fill="none"
              stroke={isActive ? 'rgba(146, 64, 14, 0.34)' : 'rgba(217, 119, 6, 0.24)'}
              strokeWidth={isActive ? 12 : 9}
              strokeLinecap="round"
            />

            {/* Crisp white outline for legibility over grid lines */}
            <path
              d={arrow.pathD}
              fill="none"
              stroke="#ffffff"
              strokeWidth={isActive ? 6.5 : 5.5}
              strokeLinecap="round"
              opacity={0.78}
            />

            {/* Animated curved SVG arrow */}
            <path
              d={arrow.pathD}
              className="diff-arrow-path"
              fill="none"
              stroke={isActive ? '#92400e' : '#d97706'}
              strokeWidth={isActive ? 4.4 : 3.5}
              strokeDasharray="10 6"
              strokeLinecap="round"
              markerEnd={isActive ? 'url(#diff-arrowhead-active)' : 'url(#diff-arrowhead)'}
            />

            {/* Non-overlapping route pill */}
            <g transform={`translate(${arrow.pillX.toFixed(1)}, ${arrow.pillY.toFixed(1)})`}>
              <rect
                x={-pillWidth / 2}
                y={-14}
                width={pillWidth}
                height={28}
                rx={14}
                fill={isActive ? '#92400e' : '#fffbeb'}
                stroke={isActive ? '#78350f' : '#d97706'}
                strokeWidth={2}
              />
              <text
                x={0}
                y={4.5}
                textAnchor="middle"
                fontSize={11}
                fontWeight={800}
                fill={isActive ? '#ffffff' : '#92400e'}
              >
                {badgeLabel}
              </text>
              <title>{`${arrow.moved.name}: ${formatMovedReason(arrow.moved.reason)} (${arrow.moved.reason})`}</title>
            </g>
          </g>
        );
      })}
    </g>
  );
}
