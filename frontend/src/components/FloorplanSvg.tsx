import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConflictItem, FamilySide, Guest, MovedGuest, Table } from '../types/contract';
import { formatMovedReason, getTableDisplayCoords } from '../utils/seating';
import { DiffArrows, type ActiveArrowInfo } from './DiffArrows';

interface FloorplanSvgProps {
  tables: Table[];
  guests: Guest[];
  assignments: Record<string, string>;
  moved: MovedGuest[];
  conflicts: ConflictItem[];
  selectedTableId: string | null;
  hoveredTableId: string | null;
  onSelectTable: (tableId: string | null) => void;
  onHoverTable: (tableId: string | null) => void;
}

interface TableStats {
  seated: Guest[];
  wheelchairUsed: number;
  elderCount: number;
  lockedCount: number;
  newRsvpCount: number;
}

interface KeepApartArc {
  id: string;
  pathD: string;
  label: string;
  midX: number;
  midY: number;
}

const SIDE_COLOR: Record<FamilySide, string> = {
  bride: '#BE123C',
  groom: '#1D4ED8',
  mutual: '#7E22CE',
};

const ZONE_BORDER: Record<Table['zone'], { stroke: string; dash?: string }> = {
  warm: { stroke: '#F59E0B' },
  neutral: { stroke: '#D6C7B2' },
  draught: { stroke: '#0369A1', dash: '5 4' },
};

const VIEWBOX_WIDTH = 1400;
const MIN_ZOOM = 1;
const MAX_ZOOM = 2.5;

function SvgWheelchairIcon({ x = 0, y = 0 }: { x?: number; y?: number }) {
  return (
    <g
      transform={`translate(${x}, ${y})`}
      fill="none"
      stroke="#ffffff"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx={0.5} cy={-4.5} r={1.4} fill="#ffffff" stroke="none" />
      <path d="M -0.5 -2 L -0.5 1.5 L 3 1.5 L 4.3 4.5" />
      <path d="M -2.5 0.5 A 3.4 3.4 0 1 0 2 3.8" />
    </g>
  );
}

function SvgElderStarIcon({ x = 0, y = 0 }: { x?: number; y?: number }) {
  return (
    <polygon
      transform={`translate(${x}, ${y})`}
      points="0,-5.2 1.5,-1.7 5.2,-1.4 2.3,1.1 3.2,4.8 0,2.8 -3.2,4.8 -2.3,1.1 -5.2,-1.4 -1.5,-1.7"
      fill="#ffffff"
    />
  );
}

function SvgLockPinIcon({ x = 0, y = 0 }: { x?: number; y?: number }) {
  return (
    <g
      transform={`translate(${x}, ${y})`}
      fill="none"
      stroke="#ffffff"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x={-3.5} y={-0.8} width={7} height={5.2} rx={1.2} fill="#ffffff" stroke="none" />
      <path d="M -2.1 -0.8 V -2.5 A 2.1 2.1 0 0 1 2.1 -2.5 V -0.8" />
      <circle cx={0} cy={1.8} r={0.85} fill="#475569" stroke="none" />
    </g>
  );
}

export function FloorplanSvg({
  tables,
  guests,
  assignments,
  moved,
  conflicts,
  selectedTableId,
  hoveredTableId,
  onSelectTable,
  onHoverTable,
}: FloorplanSvgProps) {
  const [hoveredArrow, setHoveredArrow] = useState<ActiveArrowInfo | null>(null);
  const [pinnedArrow, setPinnedArrow] = useState<ActiveArrowInfo | null>(null);
  const [showAllKeepApart, setShowAllKeepApart] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const dragLastRef = useRef<{ x: number; y: number } | null>(null);
  const didPanRef = useRef(false);

  const activeArrow = pinnedArrow ?? hoveredArrow;

  const hasDiffMode = moved.length > 0;
  const hasAddedCapacityTable = useMemo(
    () => tables.some((t) => !t.is_base),
    [tables]
  );
  // Wide aspect ratio matching desktop stage while keeping breathing room for bottom floating controls
  const viewBoxHeight = hasAddedCapacityTable ? 1074 : 924;

  useEffect(() => {
    if (moved.length === 0) {
      setPinnedArrow(null);
      setHoveredArrow(null);
    }
  }, [moved.length]);

  const clampPan = useCallback((nextX: number, nextY: number, nextZoom: number) => {
    const el = stageRef.current;
    if (!el || nextZoom <= 1) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const maxX = (rect.width * (nextZoom - 1)) / 2 + 24;
    const maxY = (rect.height * (nextZoom - 1)) / 2 + 24;
    return {
      x: Math.max(-maxX, Math.min(maxX, nextX)),
      y: Math.max(-maxY, Math.min(maxY, nextY)),
    };
  }, []);

  const updateZoom = useCallback(
    (targetZoom: number) => {
      const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(targetZoom.toFixed(2))));
      setZoom(clamped);
      setPan((prev) => clampPan(prev.x, prev.y, clamped));
    },
    [clampPan]
  );

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.ctrlKey ? 1 - e.deltaY * 0.008 : 1 - e.deltaY * 0.0014;
      setZoom((prevZoom) => {
        const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((prevZoom * factor).toFixed(3))));
        setPan((prevPan) => clampPan(prevPan.x, prevPan.y, next));
        return next;
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [clampPan]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      (e.target as HTMLElement).closest(
        '.floorplan-zoom-bar, .floorplan-floating-legend, .diff-arrow-tooltip'
      )
    ) {
      return;
    }
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      pinchStartRef.current = { dist, zoom };
      dragLastRef.current = null;
    } else if (activePointersRef.current.size === 1) {
      dragLastRef.current = { x: e.clientX, y: e.clientY };
      didPanRef.current = false;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const ratio = dist / pinchStartRef.current.dist;
      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, Number((pinchStartRef.current.zoom * ratio).toFixed(2)))
      );
      setZoom(nextZoom);
      setPan((prev) => clampPan(prev.x, prev.y, nextZoom));
      didPanRef.current = true;
      return;
    }

    if (activePointersRef.current.size === 1 && dragLastRef.current && zoom > 1) {
      const dx = e.clientX - dragLastRef.current.x;
      const dy = e.clientY - dragLastRef.current.y;
      if (Math.hypot(dx, dy) > 4) {
        didPanRef.current = true;
        dragLastRef.current = { x: e.clientX, y: e.clientY };
        setPan((prev) => clampPan(prev.x + dx, prev.y + dy, zoom));
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      dragLastRef.current = null;
    }
  };

  const movedGuestIds = useMemo(() => new Set(moved.map((m) => m.guest_id)), [moved]);

  const conflictTableIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of conflicts) {
      for (const tid of c.table_ids) ids.add(tid);
    }
    return ids;
  }, [conflicts]);

  const { guestsByTable, guestById, tableById, displayById } = useMemo(() => {
    const byTable = new Map<string, Guest[]>();
    const gMap = new Map<string, Guest>();
    const tMap = new Map<string, Table>();
    const dMap = new Map<string, { x: number; y: number }>();

    for (const t of tables) {
      tMap.set(t.table_id, t);
      dMap.set(t.table_id, getTableDisplayCoords(t));
      byTable.set(t.table_id, []);
    }
    for (const g of guests) {
      gMap.set(g.guest_id, g);
      if (g.rsvp_status !== 'confirmed') continue;
      const tid = assignments[g.guest_id];
      if (tid) {
        const list = byTable.get(tid);
        if (list) list.push(g);
      }
    }
    return { guestsByTable: byTable, guestById: gMap, tableById: tMap, displayById: dMap };
  }, [tables, guests, assignments]);

  const statsByTable = useMemo(() => {
    const result = new Map<string, TableStats>();
    for (const t of tables) {
      const seated = guestsByTable.get(t.table_id) ?? [];
      let wheelchairUsed = 0;
      let elderCount = 0;
      let lockedCount = 0;
      let newRsvpCount = 0;

      for (const g of seated) {
        if (g.wheelchair) wheelchairUsed += 1;
        if (g.is_elder) elderCount += 1;
        if (g.locked_table_id === t.table_id) lockedCount += 1;
        if (g.cohort === 'chaos_rsvp' || g.cohort === 'manual') newRsvpCount += 1;
      }

      result.set(t.table_id, {
        seated,
        wheelchairUsed,
        elderCount,
        lockedCount,
        newRsvpCount,
      });
    }
    return result;
  }, [tables, guestsByTable]);

  const activeInspectTableId = selectedTableId ?? hoveredTableId;
  const keepApartArcs = useMemo<KeepApartArc[]>(() => {
    const sourceTables = showAllKeepApart
      ? tables
      : activeInspectTableId && tableById.has(activeInspectTableId)
        ? [tableById.get(activeInspectTableId)!]
        : [];

    if (sourceTables.length === 0) return [];

    const arcs: KeepApartArc[] = [];
    const seenPairs = new Set<string>();
    const allTablePts = Array.from(displayById.values());
    const placedLabels: Array<{ x: number; y: number }> = [];

    for (const sourceTable of sourceTables) {
      const sourceGuests = guestsByTable.get(sourceTable.table_id) ?? [];
      const srcPos = displayById.get(sourceTable.table_id);
      if (!srcPos) continue;

      for (const g of sourceGuests) {
        for (const apartId of g.keep_apart_ids) {
          const targetGuest = guestById.get(apartId);
          if (!targetGuest) continue;
          const targetTid = assignments[targetGuest.guest_id];
          if (!targetTid) continue;
          const targetPos = displayById.get(targetTid);
          if (!targetPos) continue;

          const pairKey =
            g.guest_id < targetGuest.guest_id
              ? `${g.guest_id}-${targetGuest.guest_id}`
              : `${targetGuest.guest_id}-${g.guest_id}`;
          if (seenPairs.has(pairKey)) continue;
          seenPairs.add(pairKey);

          const isSameTable = sourceTable.table_id === targetTid;
          const isOverflowSameTable = isSameTable && !sourceTable.is_base;
          const dx = targetPos.x - srcPos.x;
          const dy = targetPos.y - srcPos.y;
          const dist = Math.hypot(dx, dy) || 1;
          const nx = -dy / dist;
          const ny = dx / dist;
          const offset = Math.min(72, Math.max(36, dist * 0.18));

          const mx = (srcPos.x + targetPos.x) / 2 + nx * offset;
          const my = (srcPos.y + targetPos.y) / 2 + ny * offset;
          const pathD = isOverflowSameTable
            ? `M ${srcPos.x - 44} ${srcPos.y - 20} C ${srcPos.x - 148} ${srcPos.y - 52}, ${srcPos.x - 148} ${srcPos.y + 52}, ${srcPos.x - 44} ${srcPos.y + 20}`
            : isSameTable
              ? `M ${srcPos.x - 24} ${srcPos.y - 42} C ${srcPos.x - 54} ${srcPos.y - 110}, ${srcPos.x + 54} ${srcPos.y - 110}, ${srcPos.x + 24} ${srcPos.y - 42}`
              : `M ${srcPos.x} ${srcPos.y} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${targetPos.x} ${targetPos.y}`;

          const baseMidX = isOverflowSameTable
            ? srcPos.x - 152
            : isSameTable
              ? srcPos.x
              : 0.25 * srcPos.x + 0.5 * mx + 0.25 * targetPos.x;
          const baseMidY = isOverflowSameTable
            ? srcPos.y
            : isSameTable
              ? srcPos.y - 92
              : 0.25 * srcPos.y + 0.5 * my + 0.25 * targetPos.y;

          let midX = baseMidX;
          let midY = baseMidY;
          if (!isSameTable) {
            for (let step = 0; step < 16; step++) {
              const hitsHeader = midY - 14 < 66;
              const hitsTable = allTablePts.some((pt) => {
                const hitsCircle =
                  Math.abs(pt.x - midX) < 96 && Math.abs(pt.y - midY) < 58;
                const hitsTopBadges =
                  Math.abs(pt.x - midX) < 82 && midY + 14 > pt.y - 72 && midY - 14 < pt.y - 44;
                return hitsCircle || hitsTopBadges;
              });
              const hitsLabel = placedLabels.some(
                (p) => Math.abs(p.x - midX) < 122 && Math.abs(p.y - midY) < 30
              );
              if (!hitsHeader && !hitsTable && !hitsLabel) break;
              const nudge = (Math.floor(step / 2) + 1) * 26 * (step % 2 === 0 ? 1 : -1);
              midX = baseMidX + nx * nudge;
              midY = baseMidY + ny * nudge;
            }
          }
          placedLabels.push({ x: midX, y: midY });

          arcs.push({
            id: pairKey,
            pathD,
            label: `${g.guest_id} ↔ ${targetGuest.guest_id}`,
            midX,
            midY,
          });
        }
      }
    }

    return arcs;
  }, [
    showAllKeepApart,
    tables,
    activeInspectTableId,
    tableById,
    displayById,
    guestsByTable,
    guestById,
    assignments,
  ]);

  const relocatedCount = useMemo(
    () => moved.filter((m) => m.from_table && m.from_table !== m.to_table).length,
    [moved]
  );
  const movedFromSet = useMemo(
    () => new Set(moved.map((m) => m.from_table).filter(Boolean) as string[]),
    [moved]
  );
  const movedToSet = useMemo(() => new Set(moved.map((m) => m.to_table)), [moved]);

  return (
    <div className="floorplan-wrapper">
      <div
        ref={stageRef}
        className={`floorplan-svg-stage ${zoom > 1 ? 'is-pannable' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          className="floorplan-svg-viewport"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          <svg
            className="floorplan-svg"
            viewBox={`0 0 ${VIEWBOX_WIDTH} ${viewBoxHeight}`}
            role="img"
            aria-label="Flat 2D Architectural Banquet Hall Floorplan"
            onClick={(e) => {
              if (didPanRef.current) {
                didPanRef.current = false;
                return;
              }
              if (e.target === e.currentTarget) {
                onSelectTable(null);
                setPinnedArrow(null);
              }
            }}
          >
            {/* Outer Warm-Stone Architectural Banquet Hall Frame */}
            <rect
              x={16}
              y={8}
              width={1368}
              height={hasAddedCapacityTable ? 1002 : 856}
              rx={20}
              fill="#FFFDF9"
              stroke="#D6C7B2"
              strokeWidth={2}
            />

            {/* Subtle architectural inner trim line */}
            <rect
              x={26}
              y={18}
              width={1348}
              height={hasAddedCapacityTable ? 982 : 836}
              rx={15}
              fill="none"
              stroke="#EFE7DC"
              strokeWidth={1}
            />

            {/* Top Center: GRAND MANDAP & STAGE flanked by Warm Zone banners */}
            <g className="mandap-header-strip">
              {/* Left Warm Zone Flanking Pill */}
              <rect
                x={40}
                y={22}
                width={394}
                height={34}
                rx={10}
                fill="#FEF3C7"
                stroke="#D97706"
                strokeWidth={1.3}
              />
              <text
                x={237}
                y={43.5}
                textAnchor="middle"
                fontSize={12.5}
                fontWeight={800}
                fill="#92400E"
                letterSpacing="0.05em"
              >
                WARM ZONE — ELDERS PREFERRED
              </text>

              {/* Center Minimalist GRAND MANDAP & STAGE */}
              <rect
                x={452}
                y={18}
                width={496}
                height={42}
                rx={12}
                fill="#FAF5EC"
                stroke="#C9B499"
                strokeWidth={1.7}
              />
              <path
                d="M 472 39 H 502 M 898 39 H 928"
                stroke="#B89F80"
                strokeWidth={1.5}
                strokeLinecap="round"
              />
              <text
                x={700}
                y={44.5}
                textAnchor="middle"
                fontSize={16}
                fontWeight={700}
                fill="#291D14"
                letterSpacing="0.14em"
                style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
              >
                GRAND MANDAP &amp; STAGE
              </text>

              {/* Right Warm Zone Flanking Pill */}
              <rect
                x={966}
                y={22}
                width={394}
                height={34}
                rx={10}
                fill="#FEF3C7"
                stroke="#D97706"
                strokeWidth={1.3}
              />
              <text
                x={1163}
                y={43.5}
                textAnchor="middle"
                fontSize={12.5}
                fontWeight={800}
                fill="#92400E"
                letterSpacing="0.05em"
              >
                WARM ZONE — ELDERS PREFERRED
              </text>
            </g>

            {/* Architectural Zone Enclosures */}
            <g className="zone-bands">
              {/* Warm Zone Region (T01-T16) */}
              <rect
                x={40}
                y={60}
                width={1320}
                height={276}
                rx={16}
                fill="#FEF3C7"
                fillOpacity={0.5}
                stroke="#D97706"
                strokeWidth={1.5}
              />

              {/* Central Hall Neutral Region (T17-T34) */}
              <path
                d="M 40 346 L 1360 346 L 1360 626 L 366 626 L 366 800 L 40 800 Z"
                fill="#FFFFFF"
                stroke="#D6C7B2"
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
              <text
                x={60}
                y={365}
                fontSize={12.5}
                fontWeight={800}
                fill="#574C43"
                letterSpacing="0.07em"
              >
                CENTRAL HALL — NEUTRAL SEATING
              </text>

              {/* Draught Zone (T35-T40) */}
              <rect
                x={378}
                y={638}
                width={982}
                height={162}
                rx={16}
                fill="#E0F2FE"
                fillOpacity={0.78}
                stroke="#0369A1"
                strokeWidth={1.7}
                strokeDasharray="6 4"
              />
              <text
                x={398}
                y={662}
                fontSize={12.5}
                fontWeight={800}
                fill="#075985"
                letterSpacing="0.06em"
              >
                DRAUGHT ZONE — AVOID ELDERS
              </text>

              {/* Bottom Center: GRAND ENTRANCE flanked by Draught Zone / Architectural Aisles */}
              <g transform="translate(40, 810)">
                {/* Left Draught Flanking Label */}
                <rect
                  x={290}
                  y={4}
                  width={176}
                  height={36}
                  rx={10}
                  fill="#E0F2FE"
                  stroke="#0369A1"
                  strokeWidth={1.2}
                  strokeDasharray="5 3"
                />
                <text
                  x={378}
                  y={26}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={800}
                  fill="#075985"
                  letterSpacing="0.04em"
                >
                  DRAUGHT EXPOSURE
                </text>

                {/* Center GRAND ENTRANCE */}
                <rect
                  x={480}
                  y={0}
                  width={340}
                  height={44}
                  rx={12}
                  fill="#FAF5EC"
                  stroke="#C9B499"
                  strokeWidth={1.6}
                />
                <path
                  d="M 500 0 A 20 20 0 0 0 520 20 L 520 0 Z"
                  fill="rgba(3, 105, 161, 0.14)"
                  stroke="#0369A1"
                  strokeWidth={1.2}
                />
                <path
                  d="M 800 0 A 20 20 0 0 1 780 20 L 780 0 Z"
                  fill="rgba(3, 105, 161, 0.14)"
                  stroke="#0369A1"
                  strokeWidth={1.2}
                />
                <text
                  x={650}
                  y={27}
                  textAnchor="middle"
                  fontSize={14}
                  fontWeight={700}
                  fill="#291D14"
                  letterSpacing="0.14em"
                >
                  GRAND ENTRANCE
                </text>

                {/* Right Draught Flanking Label */}
                <rect
                  x={834}
                  y={4}
                  width={236}
                  height={36}
                  rx={10}
                  fill="#E0F2FE"
                  stroke="#0369A1"
                  strokeWidth={1.2}
                  strokeDasharray="5 3"
                />
                <text
                  x={952}
                  y={26}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={800}
                  fill="#075985"
                  letterSpacing="0.04em"
                >
                  GARDEN DOOR — AVOID ELDERS
                </text>
              </g>

              {/* T41 Added Capacity Emerald Dashed Highlight Box */}
              {hasAddedCapacityTable && (
                <g>
                  <rect
                    x={1196}
                    y={808}
                    width={164}
                    height={190}
                    rx={16}
                    fill="#ECFDF5"
                    stroke="#15803D"
                    strokeWidth={2}
                    strokeDasharray="7 4"
                  />
                  <text
                    x={1278}
                    y={829}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={800}
                    fill="#166534"
                    letterSpacing="0.04em"
                  >
                    OVERFLOW HEATER BAY
                  </text>
                </g>
              )}
            </g>

            {/* Flat 2D Round Tables + Seat Dots + Status Chips */}
            <g className="tables-layer">
              {tables.map((table) => {
                const pos = displayById.get(table.table_id) ?? getTableDisplayCoords(table);
                const stats = statsByTable.get(table.table_id);
                const seated = stats?.seated ?? [];
                const seatedCount = seated.length;
                const isSelected = selectedTableId === table.table_id;
                const isHovered = hoveredTableId === table.table_id;
                const isAddedCapacity = !table.is_base;
                const isConflict = conflictTableIds.has(table.table_id);
                const isMoveEndpoint =
                  movedFromSet.has(table.table_id) || movedToSet.has(table.table_id);
                const zoneStyle = ZONE_BORDER[table.zone];

                const hasNewAtTable = (stats?.newRsvpCount ?? 0) > 0;
                const tableDimmed =
                  hasDiffMode && !isMoveEndpoint && !hasNewAtTable && !isSelected && !isHovered;

                const badges: Array<{ key: string; width: number }> = [];
                if (table.wheelchair_slots > 0) badges.push({ key: 'wc', width: 36 });
                if (stats && stats.elderCount > 0) badges.push({ key: 'elder', width: 22 });
                if (stats && stats.lockedCount > 0) badges.push({ key: 'locked', width: 22 });

                const badgeGap = 4;
                const totalBadgeWidth =
                  badges.reduce((acc, b) => acc + b.width, 0) +
                  Math.max(0, badges.length - 1) * badgeGap;
                let badgeCursorX = -totalBadgeWidth / 2;

                return (
                  <g
                    key={table.table_id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    className={`table-node ${isSelected ? 'is-selected' : ''} ${
                      isAddedCapacity ? 'is-added-capacity' : ''
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (didPanRef.current) {
                        didPanRef.current = false;
                        return;
                      }
                      onSelectTable(isSelected ? null : table.table_id);
                      setPinnedArrow(null);
                    }}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== 'touch') {
                        onHoverTable(table.table_id);
                      }
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType !== 'touch') {
                        onHoverTable(null);
                      }
                    }}
                    style={{
                      cursor: 'pointer',
                      opacity: tableDimmed ? 0.45 : 1,
                      transition: 'opacity 180ms ease',
                    }}
                  >
                    {/* Touch hit halo */}
                    <circle r={54} fill="transparent" />

                    {/* Golden Focus Ring when Selected */}
                    {isSelected && (
                      <>
                        <circle
                          r={52}
                          fill="none"
                          stroke="rgba(245, 158, 11, 0.25)"
                          strokeWidth={7}
                        />
                        <circle
                          r={49}
                          fill="none"
                          stroke="#B45309"
                          strokeWidth={2.6}
                        />
                      </>
                    )}

                    {/* Conflict or Added Capacity Halo */}
                    {!isSelected && (isConflict || isAddedCapacity) && (
                      <circle
                        r={49}
                        fill="none"
                        stroke={isConflict ? '#B91C1C' : '#15803D'}
                        strokeWidth={isConflict ? 2.6 : 2}
                        strokeDasharray={isAddedCapacity && !isConflict ? '5 4' : undefined}
                      />
                    )}

                    {/* Flat 2D Table Outer Ring */}
                    <circle
                      r={44}
                      fill={
                        isConflict
                          ? '#FEF2F2'
                          : isAddedCapacity
                            ? '#ECFDF5'
                            : isSelected
                              ? '#FFFBEB'
                              : isHovered
                                ? '#FFFDF9'
                                : '#FFFFFF'
                      }
                      stroke={
                        isConflict
                          ? '#B91C1C'
                          : isMoveEndpoint
                            ? '#F59E0B'
                            : isAddedCapacity
                              ? '#15803D'
                              : zoneStyle.stroke
                      }
                      strokeWidth={isMoveEndpoint || isConflict ? 2.4 : 1.7}
                      strokeDasharray={
                        !isConflict && !isMoveEndpoint && !isAddedCapacity
                          ? zoneStyle.dash
                          : undefined
                      }
                    />

                    {/* Color-Coded Seat Dots */}
                    {Array.from({ length: table.capacity }).map((_, slotIdx) => {
                      const angle = (slotIdx / table.capacity) * Math.PI * 2 - Math.PI / 2;
                      const seatRadius = 35;
                      const sx = Math.cos(angle) * seatRadius;
                      const sy = Math.sin(angle) * seatRadius;
                      const guest = seated[slotIdx];

                      if (!guest) {
                        return (
                          <circle
                            key={`${table.table_id}-empty-${slotIdx}`}
                            cx={sx}
                            cy={sy}
                            r={4.5}
                            fill="#F5F1EB"
                            stroke="#D6C7B2"
                            strokeWidth={1}
                          />
                        );
                      }

                      const isMovedGuest = movedGuestIds.has(guest.guest_id);
                      const isNewRsvp =
                        guest.cohort === 'chaos_rsvp' || guest.cohort === 'manual';
                      const isLocked = guest.locked_table_id === table.table_id;
                      const guestDimmed = hasDiffMode && !isMovedGuest && !isNewRsvp;

                      return (
                        <g
                          key={guest.guest_id}
                          transform={`translate(${sx.toFixed(1)}, ${sy.toFixed(1)})`}
                          style={{ opacity: guestDimmed ? 0.48 : 1 }}
                        >
                          {(isMovedGuest || isNewRsvp) && (
                            <circle
                              r={8.2}
                              fill="none"
                              stroke={isMovedGuest ? '#F59E0B' : '#15803D'}
                              strokeWidth={1.8}
                            />
                          )}
                          <circle
                            r={5.5}
                            fill={SIDE_COLOR[guest.side]}
                            stroke={
                              guest.wheelchair
                                ? '#0369A1'
                                : isLocked
                                  ? '#334155'
                                  : '#FFFFFF'
                            }
                            strokeWidth={guest.wheelchair || isLocked ? 1.6 : 1.1}
                          />
                          {guest.is_elder && <circle cx={0} cy={0} r={1.8} fill="#FEF3C7" />}
                          <title>
                            {`${guest.name} (${guest.guest_id}) · ${guest.side}${
                              guest.wheelchair ? ' · Wheelchair' : ''
                            }${guest.is_elder ? ' · Elder' : ''}${
                              isLocked ? ' · Locked' : ''
                            }`}
                          </title>
                        </g>
                      );
                    })}

                    {/* Inner Crisp White Disc */}
                    <circle
                      r={24.5}
                      fill={
                        isConflict
                          ? '#FEF2F2'
                          : isAddedCapacity
                            ? '#ECFDF5'
                            : '#FFFFFF'
                      }
                      stroke="#E5DDD3"
                      strokeWidth={1.1}
                    />

                    {/* Table ID */}
                    <text
                      y={-2}
                      textAnchor="middle"
                      fontSize={14.5}
                      fontWeight={800}
                      fill="#110E0C"
                    >
                      {table.table_id}
                    </text>

                    {/* Occupied / Capacity */}
                    <text
                      y={13.5}
                      textAnchor="middle"
                      fontSize={11.5}
                      fontWeight={700}
                      fill={seatedCount > table.capacity ? '#B91C1C' : '#4B423B'}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {seatedCount}/{table.capacity}
                    </text>

                    {/* Compact Top Status Badge Strip */}
                    {badges.length > 0 && (
                      <g transform="translate(0, -59)" aria-label="Table indicators">
                        {badges.map((badge) => {
                          const cx = badgeCursorX + badge.width / 2;
                          badgeCursorX += badge.width + badgeGap;

                          if (badge.key === 'wc') {
                            const overloaded =
                              (stats?.wheelchairUsed ?? 0) > table.wheelchair_slots;
                            return (
                              <g key="wc" transform={`translate(${cx}, 0)`}>
                                <rect
                                  x={-18}
                                  y={-10}
                                  width={36}
                                  height={20}
                                  rx={10}
                                  fill={overloaded ? '#B91C1C' : '#0369A1'}
                                  stroke="#FFFFFF"
                                  strokeWidth={1.5}
                                />
                                <SvgWheelchairIcon x={-6} y={0} />
                                <text
                                  x={8}
                                  y={3.8}
                                  textAnchor="middle"
                                  fontSize={10.5}
                                  fontWeight={700}
                                  fill="#FFFFFF"
                                >
                                  {table.wheelchair_slots}
                                </text>
                              </g>
                            );
                          }

                          if (badge.key === 'elder') {
                            return (
                              <g key="elder" transform={`translate(${cx}, 0)`}>
                                <rect
                                  x={-11}
                                  y={-10}
                                  width={22}
                                  height={20}
                                  rx={10}
                                  fill="#B45309"
                                  stroke="#FFFFFF"
                                  strokeWidth={1.5}
                                />
                                <SvgElderStarIcon x={0} y={0} />
                              </g>
                            );
                          }

                          return (
                            <g key="locked" transform={`translate(${cx}, 0)`}>
                              <rect
                                x={-11}
                                y={-10}
                                width={22}
                                height={20}
                                rx={10}
                                fill="#475569"
                                stroke="#FFFFFF"
                                strokeWidth={1.5}
                              />
                              <SvgLockPinIcon x={0} y={0} />
                            </g>
                          );
                        })}
                      </g>
                    )}

                    {/* Added Capacity Pill for Table 41 */}
                    {isAddedCapacity && (
                      <g transform="translate(0, 62)">
                        <rect
                          x={-56}
                          y={-11}
                          width={112}
                          height={22}
                          rx={11}
                          fill="#ECFDF5"
                          stroke="#86EFAC"
                          strokeWidth={1.4}
                        />
                        <text
                          y={3.8}
                          textAnchor="middle"
                          fontSize={10.5}
                          fontWeight={700}
                          fill="#15803D"
                        >
                          Added Capacity
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>

            {/* Keep-Apart Dotted Crimson Curves */}
            {keepApartArcs.length > 0 && (
              <g className="keep-apart-layer" pointerEvents="none">
                {keepApartArcs.map((arc) => (
                  <g key={arc.id}>
                    <path
                      d={arc.pathD}
                      fill="none"
                      stroke="#B91C1C"
                      strokeWidth={2.2}
                      strokeDasharray="5 4"
                    />
                    <g transform={`translate(${arc.midX.toFixed(1)}, ${arc.midY.toFixed(1)})`}>
                      <rect
                        x={-58}
                        y={-13}
                        width={116}
                        height={26}
                        rx={13}
                        fill="#FEF2F2"
                        stroke="#B91C1C"
                        strokeWidth={1.4}
                      />
                      <text
                        y={4.2}
                        textAnchor="middle"
                        fontSize={11.5}
                        fontWeight={800}
                        fill="#B91C1C"
                      >
                        {arc.label}
                      </text>
                    </g>
                  </g>
                ))}
              </g>
            )}

            {/* Smooth Curved Amber DiffArrows + Relocated (N Guest) Pill */}
            <DiffArrows
              moved={moved}
              tables={tables}
              activeArrow={activeArrow}
              onHoverArrow={setHoveredArrow}
              onTapArrow={(info) => {
                setPinnedArrow((prev) =>
                  prev?.moved.guest_id === info.moved.guest_id ? null : info
                );
              }}
            />
          </svg>

          {/* Diff Arrow Hover / Tap Detail Tooltip */}
          {activeArrow && (
            <div
              className={`diff-arrow-tooltip ${activeArrow.pinned ? 'is-pinned' : ''}`}
              style={{
                left: `${Math.min(82, Math.max(18, (activeArrow.midX / VIEWBOX_WIDTH) * 100))}%`,
                top: `${Math.max(14, (activeArrow.midY / viewBoxHeight) * 100)}%`,
              }}
              role="status"
            >
              <div className="diff-arrow-tooltip__header">
                <strong>
                  {activeArrow.moved.guest_id} · {activeArrow.moved.name}
                </strong>
                <span className="diff-arrow-tooltip__route">
                  {activeArrow.moved.from_table ?? 'New'} → {activeArrow.moved.to_table}
                </span>
                {activeArrow.pinned && (
                  <button
                    type="button"
                    className="diff-arrow-tooltip__close"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPinnedArrow(null);
                    }}
                    aria-label="Close move details"
                  >
                    ×
                  </button>
                )}
              </div>
              <p className="diff-arrow-tooltip__reason">
                <strong>{formatMovedReason(activeArrow.moved.reason)}</strong>
                {activeArrow.guestsOnRoute.length > 1
                  ? ` (+${activeArrow.guestsOnRoute.length - 1} more on this route)`
                  : ''}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Slim Static Footer Bar: Legend + Zoom / Fit Controls (never overlaps SVG tables) */}
      <div className="floorplan-footer-bar">
        <div className="floorplan-floating-legend" aria-label="Floorplan Legend">
          <span className="legend-item">
            <span className="legend-swatch legend-swatch--warm" /> Warm
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-swatch--draught" /> Draught
          </span>
          <span className="legend-divider" />
          <span className="legend-item">
            <span className="legend-dot legend-dot--bride" /> Bride
          </span>
          <span className="legend-item">
            <span className="legend-dot legend-dot--groom" /> Groom
          </span>
          <span className="legend-item">
            <span className="legend-dot legend-dot--mutual" /> Mutual
          </span>
          <span className="legend-divider" />
          <button
            type="button"
            className={`legend-toggle-btn ${showAllKeepApart ? 'is-active' : ''}`}
            onClick={() => setShowAllKeepApart((prev) => !prev)}
            title="Toggle keep-apart constraint arcs"
          >
            <span className="legend-keepapart-line" />
            <span>Keep-Apart</span>
          </button>
          {relocatedCount > 0 && (
            <span className="legend-relocated-badge">
              Relocated ({relocatedCount} {relocatedCount === 1 ? 'Guest' : 'Guests'})
            </span>
          )}
        </div>

        <div className="floorplan-zoom-bar" aria-label="Floorplan Zoom and Fit Controls">
          <button
            type="button"
            className="zoom-btn"
            onClick={() => updateZoom(zoom - 0.25)}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            title="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            className="zoom-btn zoom-btn--fit"
            onClick={resetZoom}
            aria-label="Fit floorplan to view (100%)"
            title="Reset zoom to fit (100%)"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="zoom-btn"
            onClick={() => updateZoom(zoom + 0.25)}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            title="Zoom in"
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}
