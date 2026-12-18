import { useMemo } from 'react';
import type { MovedGuest, Table } from '../types/contract';
import { formatMovedReason, getTableDisplayCoords } from '../utils/seating';

export interface ActiveArrowInfo {
  moved: MovedGuest;
  guestsOnRoute: MovedGuest[];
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
  routeKey: string;
  primary: MovedGuest;
  guestsOnRoute: MovedGuest[];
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
      if (Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
        displayById.set(t.table_id, pos);
        allPoints.push(pos);
      }
    }

    // Group moves sharing the same (from_table -> to_table) corridor cleanly
    const routeGroups = new Map<string, MovedGuest[]>();
    for (const item of moved) {
      if (!item.from_table || item.from_table === item.to_table) continue;
      if (!displayById.has(item.from_table) || !displayById.has(item.to_table)) continue;
      const key = `${item.from_table}->${item.to_table}`;
      const list = routeGroups.get(key) ?? [];
      list.push(item);
      routeGroups.set(key, list);
    }

    const placedPills: Array<{ x: number; y: number }> = [];
    const results: ComputedArrow[] = [];
    let routeIdx = 0;

    for (const [routeKey, guestsOnRoute] of routeGroups.entries()) {
      const primary = guestsOnRoute[0];
      const from = displayById.get(primary.from_table!)!;
      const to = displayById.get(primary.to_table)!;

      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      // Trim cleanly outside the r=50 table ring
      const startX = from.x + ux * 54;
      const startY = from.y + uy * 54;
      const endX = to.x - ux * 58;
      const endY = to.y - uy * 58;

      const nx = -uy;
      const ny = ux;
      const curveDirection = routeIdx % 2 === 0 ? 1 : -1;
      const curveMagnitude = Math.min(115, Math.max(70, dist * 0.14));
      const ctrlX = (startX + endX) / 2 + nx * curveMagnitude * curveDirection;
      const ctrlY = (startY + endY) / 2 + ny * curveMagnitude * curveDirection;

      const midX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
      const midY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;

      let pillX = midX;
      let pillY = midY;
      // Avoid table circles/badges, other pills, and zone header banners
      const zoneHeaderRects = [
        { minX: 40, maxX: 380, minY: 344, maxY: 384 },
        { minX: 374, maxX: 700, minY: 636, maxY: 678 },
      ];
      for (let step = 0; step < 16; step++) {
        const collidesTable = allPoints.some(
          (pt) => Math.abs(pt.x - pillX) < 120 && pt.y - 76 < pillY + 20 && pt.y + 60 > pillY - 20
        );
        const collidesZoneLabel = zoneHeaderRects.some(
          (r) => pillX + 108 > r.minX && pillX - 108 < r.maxX && pillY + 20 > r.minY && pillY - 20 < r.maxY
        );
        const collidesPill = placedPills.some(
          (p) => Math.abs(p.x - pillX) < 196 && Math.abs(p.y - pillY) < 42
        );
        if (!collidesTable && !collidesZoneLabel && !collidesPill) break;
        const nudge = (Math.floor(step / 2) + 1) * 32 * (step % 2 === 0 ? 1 : -1);
        pillX = midX + nx * nudge;
        pillY = midY + ny * nudge;
      }
      placedPills.push({ x: pillX, y: pillY });
      routeIdx += 1;

      results.push({
        routeKey,
        primary,
        guestsOnRoute,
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
    <g className="diff-arrows-layer" aria-label="Relocated guest arcs">
      <defs>
        <marker
          id="diff-arrowhead"
          markerWidth="12"
          markerHeight="9"
          refX="9.5"
          refY="4.5"
          orient="auto"
        >
          <polygon points="0 0, 12 4.5, 0 9" fill="#B46216" />
        </marker>
        <marker
          id="diff-arrowhead-active"
          markerWidth="13"
          markerHeight="10"
          refX="10"
          refY="5"
          orient="auto"
        >
          <polygon points="0 0, 13 5, 0 10" fill="#7C3F0A" />
        </marker>
      </defs>

      {arrows.map((arrow) => {
        const isActive =
          activeArrow?.moved.from_table === arrow.primary.from_table &&
          activeArrow?.moved.to_table === arrow.primary.to_table;
        const count = arrow.guestsOnRoute.length;
        const guestIdLabel = count === 1 ? ` · ${arrow.primary.guest_id}` : '';
        const routeSubtext = `${arrow.primary.from_table} → ${arrow.primary.to_table}`;
        const fullLabel = `Relocated (${count})${guestIdLabel} · ${routeSubtext}`;
        const pillWidth = Math.max(212, fullLabel.length * 7.5 + 30);

        const info: ActiveArrowInfo = {
          moved: arrow.primary,
          guestsOnRoute: arrow.guestsOnRoute,
          midX: arrow.pillX,
          midY: arrow.pillY,
        };

        return (
          <g
            key={arrow.routeKey}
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
            {/* Wide invisible hit area */}
            <path d={arrow.pathD} fill="none" stroke="transparent" strokeWidth={32} />

            {/* Soft warm gold glow under-stroke */}
            <path
              d={arrow.pathD}
              fill="none"
              stroke={isActive ? 'rgba(180, 98, 22, 0.34)' : 'rgba(217, 130, 43, 0.28)'}
              strokeWidth={isActive ? 12 : 9}
              strokeLinecap="round"
            />

            {/* Crisp ivory halo for legibility over zone lines */}
            <path
              d={arrow.pathD}
              fill="none"
              stroke="#FFFDF9"
              strokeWidth={isActive ? 6.5 : 5.5}
              strokeLinecap="round"
              opacity={0.94}
            />

            {/* Smooth curved warm-amber Bezier arc */}
            <path
              d={arrow.pathD}
              className="diff-arrow-path"
              fill="none"
              stroke={isActive ? '#7C3F0A' : '#D9822B'}
              strokeWidth={isActive ? 4 : 3.2}
              strokeDasharray="9 5"
              strokeLinecap="round"
              markerEnd={isActive ? 'url(#diff-arrowhead-active)' : 'url(#diff-arrowhead)'}
            />

            {/* Rounded Ivory Relocated Pill */}
            <g transform={`translate(${arrow.pillX.toFixed(1)}, ${arrow.pillY.toFixed(1)})`}>
              <rect
                x={-pillWidth / 2}
                y={-15.5}
                width={pillWidth}
                height={31}
                rx={15.5}
                fill={isActive ? '#8C480E' : '#FFFDF9'}
                stroke={isActive ? '#6C3608' : '#D9822B'}
                strokeWidth={1.8}
              />
              <text
                x={0}
                y={4.2}
                textAnchor="middle"
                fontSize={12.5}
                fontWeight={800}
                fill={isActive ? '#FFFDF9' : '#7C3F0A'}
              >
                {fullLabel}
              </text>
              <title>
                {arrow.guestsOnRoute
                  .map((g) => `${g.name} (${g.guest_id}): ${formatMovedReason(g.reason)}`)
                  .join('\n')}
              </title>
            </g>
          </g>
        );
      })}
    </g>
  );
}
