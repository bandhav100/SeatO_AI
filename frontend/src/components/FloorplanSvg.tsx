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
  bride: '#C83E63',
  groom: '#2D62B8',
  mutual: '#7B4FB8',
};

const ZONE_BORDER: Record<Table['zone'], { stroke: string; dash?: string }> = {
  warm: { stroke: '#D9822B' },
  neutral: { stroke: '#D9C4A3' },
  draught: { stroke: '#4A84B5', dash: '5 4' },
};

const VIEWBOX_WIDTH = 1400;
const BASE_VIEWBOX_HEIGHT = 918;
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
      <circle cx={0} cy={1.8} r={0.85} fill="#5C4838" stroke="none" />
    </g>
  );
}

function WallHeaterLantern({ x, y, side }: { x: number; y: number; side: 'left' | 'right' }) {
  const dir = side === 'left' ? 1 : -1;
  return (
    <g transform={`translate(${x}, ${y})`} pointerEvents="none">
      {/* Subtle warm radial glow */}
      <circle cx={dir * 12} cy={0} r={22} fill="url(#warmHeaterGlow)" />
      {/* Brass wall sconce bracket */}
      <rect
        x={side === 'left' ? -4 : -6}
        y={-12}
        width={10}
        height={24}
        rx={4}
        fill="#F5DFB6"
        stroke="#C59347"
        strokeWidth={1.2}
      />
      <circle cx={dir * 4} cy={0} r={5.5} fill="#FDF1DF" stroke="#D9822B" strokeWidth={1.3} />
      <circle cx={dir * 4} cy={0} r={2.3} fill="#D9822B" />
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
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 1023 : false
  );
  const stageRef = useRef<HTMLDivElement | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const dragLastRef = useRef<{ x: number; y: number } | null>(null);
  const didPanRef = useRef(false);

  const activeArrow = pinnedArrow ?? hoveredArrow;
  const hasDiffMode = moved.length > 0;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => {
      setIsCompactViewport(mq.matches);
      if (mq.matches) {
        setPan({ x: 0, y: 0 });
      }
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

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
    if (!el || isCompactViewport) return;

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
  }, [clampPan, isCompactViewport]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isCompactViewport || (e.target as HTMLElement).closest('.diff-arrow-tooltip')) {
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

  const { guestsByTable, guestById, tableById, displayById, addedTables } = useMemo(() => {
    const byTable = new Map<string, Guest[]>();
    const gMap = new Map<string, Guest>();
    const tMap = new Map<string, Table>();
    const dMap = new Map<string, { x: number; y: number }>();
    const extra: Table[] = [];

    for (const t of tables) {
      const pos = getTableDisplayCoords(t);
      const safePos = {
        x: Number.isFinite(pos.x) ? pos.x : 0,
        y: Number.isFinite(pos.y) ? pos.y : 0,
      };
      tMap.set(t.table_id, t);
      dMap.set(t.table_id, safePos);
      byTable.set(t.table_id, []);
      if (!t.is_base) {
        extra.push(t);
      }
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
    return {
      guestsByTable: byTable,
      guestById: gMap,
      tableById: tMap,
      displayById: dMap,
      addedTables: extra,
    };
  }, [tables, guests, assignments]);

  const viewBoxHeight = useMemo(() => {
    if (addedTables.length === 0) return BASE_VIEWBOX_HEIGHT;
    const maxY = Math.max(
      ...addedTables.map((t) => displayById.get(t.table_id)?.y ?? BASE_VIEWBOX_HEIGHT)
    );
    return Math.max(BASE_VIEWBOX_HEIGHT, Math.round(maxY + 124));
  }, [addedTables, displayById]);

  const hallFrameHeight = viewBoxHeight - 24;

  const cohortCounts = useMemo(() => {
    const hasAssignments = Object.keys(assignments).length > 0;
    let bride = 0;
    let groom = 0;
    let mutual = 0;

    for (const g of guests) {
      if (g.rsvp_status !== 'confirmed') continue;
      if (hasAssignments && !assignments[g.guest_id]) continue;
      if (g.side === 'bride') bride += 1;
      else if (g.side === 'groom') groom += 1;
      else mutual += 1;
    }
    return { bride, groom, mutual };
  }, [guests, assignments]);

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
        className={`floorplan-svg-stage ${!isCompactViewport && zoom > 1 ? 'is-pannable' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          className="floorplan-svg-viewport"
          style={
            isCompactViewport
              ? {
                  width: `${zoom * 100}%`,
                  height: 'auto',
                }
              : {
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                }
          }
        >
          <svg
            className="floorplan-svg"
            viewBox={`0 0 ${VIEWBOX_WIDTH} ${viewBoxHeight}`}
            role="img"
            aria-label="Royal Banquet Hall Architectural Floorplan"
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
            <defs>
              {/* Warm Royal Ivory & Parchment Gradients */}
              <linearGradient id="hallBackdropGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFFDF9" />
                <stop offset="55%" stopColor="#FAF4EA" />
                <stop offset="100%" stopColor="#F5ECE0" />
              </linearGradient>

              <radialGradient id="warmZoneWash" cx="50%" cy="40%" r="65%">
                <stop offset="0%" stopColor="#FBE6C4" stopOpacity="0.68" />
                <stop offset="100%" stopColor="#FDF1DF" stopOpacity="0.38" />
              </radialGradient>

              <radialGradient id="warmHeaterGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#D9822B" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#D9822B" stopOpacity="0" />
              </radialGradient>

              <linearGradient id="mandapVelvet" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9E1B3A" />
                <stop offset="100%" stopColor="#C83E63" />
              </linearGradient>

              <linearGradient id="goldTrimGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#B8863B" />
                <stop offset="50%" stopColor="#E6C27A" />
                <stop offset="100%" stopColor="#B8863B" />
              </linearGradient>

              <linearGradient id="aisleCarpetGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FAF1E2" stopOpacity="0.92" />
                <stop offset="50%" stopColor="#F8ECDA" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#F3E2C9" stopOpacity="0.95" />
              </linearGradient>

              <linearGradient id="draughtWashGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#EDF4FA" stopOpacity="0.86" />
                <stop offset="100%" stopColor="#DFECF7" stopOpacity="0.92" />
              </linearGradient>

              {/* Tabletop Radial Gradients */}
              <radialGradient id="tableIvoryGrad" cx="38%" cy="32%" r="68%">
                <stop offset="0%" stopColor="#FFFEFC" />
                <stop offset="100%" stopColor="#F4EBDD" />
              </radialGradient>
              <radialGradient id="tableSelectedGrad" cx="38%" cy="32%" r="68%">
                <stop offset="0%" stopColor="#FFFDF7" />
                <stop offset="100%" stopColor="#FDE7C3" />
              </radialGradient>
              <radialGradient id="tableAddedGrad" cx="38%" cy="32%" r="68%">
                <stop offset="0%" stopColor="#F7FEFA" />
                <stop offset="100%" stopColor="#DCF4E8" />
              </radialGradient>
              <radialGradient id="tableConflictGrad" cx="38%" cy="32%" r="68%">
                <stop offset="0%" stopColor="#FFF5F5" />
                <stop offset="100%" stopColor="#FEE2E2" />
              </radialGradient>
            </defs>

            {/* Architectural Banquet Hall Decor Layer (behind tables, non-interactive) */}
            <g className="banquet-decor-layer" pointerEvents="none">
              {/* Outer Ivory Banquet Hall Frame */}
              <rect
                x={14}
                y={8}
                width={1372}
                height={hallFrameHeight}
                rx={20}
                fill="url(#hallBackdropGrad)"
                stroke="#D4BD96"
                strokeWidth={2}
              />

              {/* Beveled Warm-Cream Side-Wall Panels & Thin Gold Wainscoting Trim */}
              <rect
                x={22}
                y={16}
                width={1356}
                height={hallFrameHeight - 16}
                rx={15}
                fill="none"
                stroke="#E4D4B7"
                strokeWidth={1.2}
              />
              {/* Left & Right subtle wall wainscoting pilasters */}
              <rect x={18} y={64} width={10} height={736} rx={4} fill="#F2E7D6" stroke="#DFCAA6" strokeWidth={0.9} />
              <rect x={1372} y={64} width={10} height={736} rx={4} fill="#F2E7D6" stroke="#DFCAA6" strokeWidth={0.9} />

              {/* Subtle Corner Gold Filigree Accents */}
              <circle cx={28} cy={22} r={2.5} fill="#C99B50" />
              <circle cx={1372} cy={22} r={2.5} fill="#C99B50" />
              <circle cx={28} cy={hallFrameHeight - 6} r={2.5} fill="#C99B50" />
              <circle cx={1372} cy={hallFrameHeight - 6} r={2.5} fill="#C99B50" />

              {/* Top Center: GRAND MANDAP & ROYAL STAGE flanked by Warm Zone banners */}
              <g className="mandap-header-strip">
                {/* Left Warm Zone Flanking Pill */}
                <rect
                  x={40}
                  y={21}
                  width={392}
                  height={33}
                  rx={10}
                  fill="#FDF1DF"
                  stroke="#D9822B"
                  strokeWidth={1.3}
                />
                <circle cx={58} cy={37.5} r={4} fill="#D9822B" />
                <text
                  x={238}
                  y={41.8}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={800}
                  fill="#8C480E"
                  letterSpacing="0.06em"
                >
                  WARM ZONE — ELDERS PREFERRED
                </text>

                {/* Grand Mandap & Royal Stage Backdrop */}
                <rect
                  x={448}
                  y={12}
                  width={504}
                  height={46}
                  rx={12}
                  fill="#FBF4E7"
                  stroke="url(#goldTrimGrad)"
                  strokeWidth={2}
                />
                {/* Stage inner arch backdrop */}
                <path
                  d="M 480 56 V 28 Q 700 12 920 28 V 56"
                  fill="#FFF9EE"
                  stroke="#DFC493"
                  strokeWidth={1.1}
                />
                {/* Scalloped Crimson Velvet Curtains with Gold Tiebacks */}
                <path
                  d="M 450 14 H 504 Q 492 34 468 42 Q 486 48 494 56 H 450 Z"
                  fill="url(#mandapVelvet)"
                />
                <path
                  d="M 950 14 H 896 Q 908 34 932 42 Q 914 48 906 56 H 950 Z"
                  fill="url(#mandapVelvet)"
                />
                {/* Gold Tiebacks & Tassels */}
                <path d="M 464 38 Q 480 42 492 36" stroke="#E6C27A" strokeWidth={2.2} fill="none" strokeLinecap="round" />
                <path d="M 936 38 Q 920 42 908 36" stroke="#E6C27A" strokeWidth={2.2} fill="none" strokeLinecap="round" />
                {/* Slim Golden Pillars */}
                <rect x={498} y={14} width={5.5} height={42} rx={2} fill="url(#goldTrimGrad)" />
                <rect x={896.5} y={14} width={5.5} height={42} rx={2} fill="url(#goldTrimGrad)" />
                {/* Marigold Garland Swag */}
                <path
                  d="M 505 16 Q 554 27 602 16 Q 651 27 700 16 Q 749 27 798 16 Q 846 27 895 16"
                  fill="none"
                  stroke="#D9822B"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />
                {/* Small Brass Diya / Floral Accents */}
                <circle cx={516} cy={43} r={3.2} fill="#D9822B" />
                <circle cx={516} cy={38.5} r={1.8} fill="#F59E0B" />
                <circle cx={884} cy={43} r={3.2} fill="#D9822B" />
                <circle cx={884} cy={38.5} r={1.8} fill="#F59E0B" />

                <text
                  x={700}
                  y={42.5}
                  textAnchor="middle"
                  fontSize={16}
                  fontWeight={700}
                  fill="#342218"
                  letterSpacing="0.14em"
                  style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                >
                  GRAND MANDAP &amp; STAGE
                </text>

                {/* Right Warm Zone Flanking Pill */}
                <rect
                  x={968}
                  y={21}
                  width={392}
                  height={33}
                  rx={10}
                  fill="#FDF1DF"
                  stroke="#D9822B"
                  strokeWidth={1.3}
                />
                <circle cx={1342} cy={37.5} r={4} fill="#D9822B" />
                <text
                  x={1162}
                  y={41.8}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={800}
                  fill="#8C480E"
                  letterSpacing="0.06em"
                >
                  WARM ZONE — ELDERS PREFERRED
                </text>
              </g>

              {/* Architectural Zone Enclosures */}
              <g className="zone-bands">
                {/* Warm Zone Region (Top Rows) */}
                <rect
                  x={40}
                  y={61}
                  width={1320}
                  height={275}
                  rx={16}
                  fill="url(#warmZoneWash)"
                  stroke="#D9822B"
                  strokeWidth={1.4}
                />

                {/* Subtle Wall Heater / Brass Lantern Accents on Outer Warm Edges */}
                <WallHeaterLantern x={34} y={138} side="left" />
                <WallHeaterLantern x={34} y={268} side="left" />
                <WallHeaterLantern x={1366} y={138} side="right" />
                <WallHeaterLantern x={1366} y={268} side="right" />

                {/* Central Hall Neutral Region */}
                <path
                  d="M 40 346 L 1360 346 L 1360 626 L 366 626 L 366 800 L 40 800 Z"
                  fill="#FFFDF9"
                  fillOpacity={0.92}
                  stroke="#E4D4B7"
                  strokeWidth={1.4}
                  strokeLinejoin="round"
                />
                <text
                  x={60}
                  y={366}
                  fontSize={11.5}
                  fontWeight={800}
                  fill="#7B6550"
                  letterSpacing="0.08em"
                >
                  CENTRAL HALL — NEUTRAL SEATING
                </text>

                {/* Draught Zone (Bottom-Right near Garden Door) */}
                <rect
                  x={378}
                  y={638}
                  width={982}
                  height={162}
                  rx={16}
                  fill="url(#draughtWashGrad)"
                  stroke="#4A84B5"
                  strokeWidth={1.6}
                  strokeDasharray="6 4"
                />
                <text
                  x={398}
                  y={662}
                  fontSize={11.5}
                  fontWeight={800}
                  fill="#2B6796"
                  letterSpacing="0.07em"
                >
                  DRAUGHT ZONE — AVOID ELDERS
                </text>

                {/* Subtle Breeze-Line Accents near Bottom Doors */}
                <g stroke="#5E97C6" strokeWidth={1.4} strokeLinecap="round" fill="none" opacity={0.55}>
                  <path d="M 868 784 Q 888 777 908 784 T 946 784" />
                  <path d="M 880 792 Q 900 785 920 792 T 956 792" />
                  <path d="M 420 786 Q 438 779 456 786 T 490 786" />
                </g>

                {/* Center Vertical Aisle Carpet Runner from Grand Entrance up to Mandap */}
                <g className="center-aisle-runner">
                  <rect
                    x={677}
                    y={64}
                    width={44}
                    height={744}
                    rx={4}
                    fill="url(#aisleCarpetGrad)"
                    stroke="#D9BC89"
                    strokeWidth={1.1}
                  />
                  <line
                    x1={683}
                    y1={70}
                    x2={683}
                    y2={802}
                    stroke="#CFA968"
                    strokeWidth={0.9}
                    strokeDasharray="6 4"
                  />
                  <line
                    x1={715}
                    y1={70}
                    x2={715}
                    y2={802}
                    stroke="#CFA968"
                    strokeWidth={0.9}
                    strokeDasharray="6 4"
                  />
                  {[120, 220, 320, 420, 520, 620, 720].map((cy) => (
                    <polygon
                      key={cy}
                      points={`699,${cy - 6} 704,${cy} 699,${cy + 6} 694,${cy}`}
                      fill="#DFC28C"
                      opacity={0.7}
                    />
                  ))}
                </g>

                {/* Bottom Center: GRAND ENTRANCE Double-Door Illustration */}
                <g transform="translate(40, 810)">
                  {/* Left Draught Flanking Label */}
                  <rect
                    x={290}
                    y={5}
                    width={176}
                    height={34}
                    rx={10}
                    fill="#EDF4FA"
                    stroke="#4A84B5"
                    strokeWidth={1.2}
                    strokeDasharray="5 3"
                  />
                  <text
                    x={378}
                    y={26}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontWeight={800}
                    fill="#2B6796"
                    letterSpacing="0.05em"
                  >
                    DRAUGHT EXPOSURE
                  </text>

                  {/* Grand Entrance Double Doors with Wood & Gold Frame */}
                  <rect
                    x={480}
                    y={0}
                    width={340}
                    height={44}
                    rx={11}
                    fill="#FAF2E4"
                    stroke="#C59852"
                    strokeWidth={1.8}
                  />
                  {/* Left & Right Double Door Leaves */}
                  <rect x={492} y={5} width={22} height={34} rx={3} fill="#8C5832" stroke="#D4AF6A" strokeWidth={1.2} />
                  <rect x={786} y={5} width={22} height={34} rx={3} fill="#8C5832" stroke="#D4AF6A" strokeWidth={1.2} />
                  <circle cx={510} cy={22} r={2} fill="#E6C27A" />
                  <circle cx={790} cy={22} r={2} fill="#E6C27A" />
                  <path
                    d="M 514 5 A 24 24 0 0 0 538 29 L 514 29 Z"
                    fill="rgba(74, 132, 181, 0.12)"
                    stroke="#4A84B5"
                    strokeWidth={1.1}
                  />
                  <path
                    d="M 786 5 A 24 24 0 0 1 762 29 L 786 29 Z"
                    fill="rgba(74, 132, 181, 0.12)"
                    stroke="#4A84B5"
                    strokeWidth={1.1}
                  />
                  <text
                    x={650}
                    y={27}
                    textAnchor="middle"
                    fontSize={14}
                    fontWeight={700}
                    fill="#342218"
                    letterSpacing="0.14em"
                    style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                  >
                    GRAND ENTRANCE
                  </text>

                  {/* Right Draught Flanking Label */}
                  <rect
                    x={834}
                    y={5}
                    width={236}
                    height={34}
                    rx={10}
                    fill="#EDF4FA"
                    stroke="#4A84B5"
                    strokeWidth={1.2}
                    strokeDasharray="5 3"
                  />
                  <text
                    x={952}
                    y={26}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontWeight={800}
                    fill="#2B6796"
                    letterSpacing="0.05em"
                  >
                    GARDEN DOOR — AVOID ELDERS
                  </text>
                </g>

                {/* Dynamic Overflow Bay Box for any !is_base Added-Capacity Table */}
                {addedTables.map((addedTable) => {
                  const pos = displayById.get(addedTable.table_id);
                  if (!pos) return null;
                  return (
                    <g key={`overflow-bay-${addedTable.table_id}`}>
                      <rect
                        x={pos.x - 84}
                        y={pos.y - 98}
                        width={168}
                        height={190}
                        rx={16}
                        fill="#E8F8F0"
                        fillOpacity={0.85}
                        stroke="#1F9D6B"
                        strokeWidth={1.8}
                        strokeDasharray="7 4"
                      />
                      <text
                        x={pos.x}
                        y={pos.y - 77}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={800}
                        fill="#177851"
                        letterSpacing="0.05em"
                      >
                        OVERFLOW HEATER BAY
                      </text>
                    </g>
                  );
                })}
              </g>
            </g>

            {/* Round Tables + Miniature Curved Chair Silhouettes + Status Chips */}
            <g className="tables-layer">
              {tables.map((table) => {
                const pos = displayById.get(table.table_id) ?? getTableDisplayCoords(table);
                const safeX = Number.isFinite(pos.x) ? pos.x : 0;
                const safeY = Number.isFinite(pos.y) ? pos.y : 0;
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
                const hasElderOrLocked =
                  (stats?.elderCount ?? 0) > 0 || (stats?.lockedCount ?? 0) > 0;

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

                const tabletopFill = isConflict
                  ? 'url(#tableConflictGrad)'
                  : isAddedCapacity
                    ? 'url(#tableAddedGrad)'
                    : isSelected
                      ? 'url(#tableSelectedGrad)'
                      : 'url(#tableIvoryGrad)';

                return (
                  <g
                    key={table.table_id}
                    transform={`translate(${safeX}, ${safeY})`}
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

                    {/* Soft Drop Shadow beneath Table */}
                    <circle cy={3.5} r={43.5} fill="rgba(92, 62, 24, 0.11)" />

                    {/* Warm Amber Selection Glow */}
                    {isSelected && (
                      <>
                        <circle
                          r={53}
                          fill="none"
                          stroke="rgba(217, 130, 43, 0.28)"
                          strokeWidth={7}
                        />
                        <circle
                          r={49.5}
                          fill="none"
                          stroke="#D9822B"
                          strokeWidth={2.5}
                        />
                      </>
                    )}

                    {/* Added Capacity Mint Halo + Emerald Ring OR Conflict Ring */}
                    {isAddedCapacity && !isConflict && (
                      <>
                        <circle
                          r={53}
                          fill="none"
                          stroke="rgba(31, 157, 107, 0.18)"
                          strokeWidth={7}
                        />
                        <circle
                          r={49.5}
                          fill="none"
                          stroke="#1F9D6B"
                          strokeWidth={2.4}
                        />
                      </>
                    )}
                    {!isSelected && isConflict && (
                      <circle
                        r={49.5}
                        fill="none"
                        stroke="#B91C1C"
                        strokeWidth={2.6}
                      />
                    )}

                    {/* Miniature Curved Chair Silhouettes / Seat Arcs Around Perimeter */}
                    {Array.from({ length: table.capacity }).map((_, slotIdx) => {
                      const angleDeg = (slotIdx / table.capacity) * 360;
                      const guest = seated[slotIdx];

                      if (!guest) {
                        return (
                          <g
                            key={`${table.table_id}-empty-${slotIdx}`}
                            transform={`rotate(${angleDeg})`}
                          >
                            {/* Curved backrest arc */}
                            <path
                              d="M -5.4 -40.2 Q 0 -43.8 5.4 -40.2"
                              fill="none"
                              stroke="#D4BD96"
                              strokeWidth={2.1}
                              strokeLinecap="round"
                            />
                            {/* Empty soft-beige seat cushion */}
                            <rect
                              x={-4.4}
                              y={-38.4}
                              width={8.8}
                              height={6.6}
                              rx={2.8}
                              fill="#EFE6D8"
                              stroke="#D4BD96"
                              strokeWidth={1}
                            />
                          </g>
                        );
                      }

                      const isMovedGuest = movedGuestIds.has(guest.guest_id);
                      const isNewRsvp =
                        guest.cohort === 'chaos_rsvp' || guest.cohort === 'manual';
                      const isLocked = guest.locked_table_id === table.table_id;
                      const guestDimmed = hasDiffMode && !isMovedGuest && !isNewRsvp;
                      const seatColor = SIDE_COLOR[guest.side];

                      return (
                        <g
                          key={guest.guest_id}
                          transform={`rotate(${angleDeg})`}
                          style={{ opacity: guestDimmed ? 0.45 : 1 }}
                        >
                          {/* Moved or Late RSVP Outer Highlight Arc */}
                          {(isMovedGuest || isNewRsvp) && (
                            <circle
                              cx={0}
                              cy={-36.5}
                              r={8.4}
                              fill="none"
                              stroke={isMovedGuest ? '#D9822B' : '#1F9D6B'}
                              strokeWidth={1.8}
                            />
                          )}
                          {/* Curved Chair Backrest Arc */}
                          <path
                            d="M -5.8 -40.8 Q 0 -44.8 5.8 -40.8"
                            fill="none"
                            stroke={
                              guest.wheelchair
                                ? '#2B6796'
                                : isLocked
                                  ? '#4A3628'
                                  : seatColor
                            }
                            strokeWidth={2.3}
                            strokeLinecap="round"
                          />
                          {/* Seat Cushion Colored by Cohort */}
                          <rect
                            x={-4.8}
                            y={-38.8}
                            width={9.6}
                            height={7.4}
                            rx={3.2}
                            fill={seatColor}
                            stroke={
                              guest.wheelchair
                                ? '#2B6796'
                                : isLocked
                                  ? '#342218'
                                  : '#FFFDF9'
                            }
                            strokeWidth={guest.wheelchair || isLocked ? 1.5 : 1}
                          />
                          {guest.is_elder && (
                            <circle cx={0} cy={-35.1} r={1.8} fill="#FBE6C4" />
                          )}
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

                    {/* Crisp Ivory Tabletop Disc */}
                    <circle
                      r={31}
                      fill={tabletopFill}
                      stroke={
                        isConflict
                          ? '#B91C1C'
                          : isMoveEndpoint
                            ? '#D9822B'
                            : isAddedCapacity
                              ? '#1F9D6B'
                              : zoneStyle.stroke
                      }
                      strokeWidth={isMoveEndpoint || isConflict || isAddedCapacity ? 2 : 1.5}
                      strokeDasharray={
                        !isConflict && !isMoveEndpoint && !isAddedCapacity
                          ? zoneStyle.dash
                          : undefined
                      }
                    />

                    {/* Subtle Gold Inner Ring when Elders or Locked Guests are Seated */}
                    {hasElderOrLocked && (
                      <circle
                        r={26.5}
                        fill="none"
                        stroke="#D4A64A"
                        strokeWidth={1.1}
                        strokeOpacity={0.85}
                      />
                    )}

                    {/* Table ID */}
                    <text
                      y={-2}
                      textAnchor="middle"
                      fontSize={14}
                      fontWeight={800}
                      fill="#342218"
                    >
                      {table.table_id}
                    </text>

                    {/* Occupied / Capacity */}
                    <text
                      y={13}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill={seatedCount > table.capacity ? '#B91C1C' : '#7B6550'}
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
                                  fill={overloaded ? '#B91C1C' : '#2B6796'}
                                  stroke="#FFFDF9"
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
                                  fill="#C67622"
                                  stroke="#FFFDF9"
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
                                fill="#5C4838"
                                stroke="#FFFDF9"
                                strokeWidth={1.5}
                              />
                              <SvgLockPinIcon x={0} y={0} />
                            </g>
                          );
                        })}
                      </g>
                    )}

                    {/* Added Capacity Pill Tag Below Added/Overflow Table */}
                    {isAddedCapacity && (
                      <g transform="translate(0, 61)">
                        <rect
                          x={-58}
                          y={-10.5}
                          width={116}
                          height={21}
                          rx={10.5}
                          fill="#E8F8F0"
                          stroke="#1F9D6B"
                          strokeWidth={1.4}
                        />
                        <text
                          y={3.6}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontWeight={800}
                          letterSpacing="0.04em"
                          fill="#177851"
                        >
                          ADDED CAPACITY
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

            {/* Smooth Curved Amber DiffArrows + Relocated Pill */}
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

      {/* Static Non-Overlapping Footer Legend & Zoom Bar BELOW the SVG Stage */}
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
            <span className="legend-dot legend-dot--bride" /> Bride Family ({cohortCounts.bride})
          </span>
          <span className="legend-item">
            <span className="legend-dot legend-dot--groom" /> Groom Family ({cohortCounts.groom})
          </span>
          <span className="legend-item">
            <span className="legend-dot legend-dot--mutual" /> Mutual ({cohortCounts.mutual})
          </span>
          <span className="legend-divider" />
          <span className="legend-item" title="Table wheelchair slot badge">
            <span className="legend-mini-pill legend-mini-pill--wc">WC</span> Wheelchair
          </span>
          <span className="legend-item" title="Elder comfort indicator">
            <span className="legend-mini-pill legend-mini-pill--elder">★</span> Elder
          </span>
          <span className="legend-item" title="Locked seat pin indicator">
            <span className="legend-mini-pill legend-mini-pill--locked">🔒</span> Locked
          </span>
          <span className="legend-relocated-badge">
            Moved ({relocatedCount})
          </span>
          <button
            type="button"
            className={`legend-toggle-btn ${showAllKeepApart ? 'is-active' : ''}`}
            onClick={() => setShowAllKeepApart((prev) => !prev)}
            title="Toggle keep-apart constraint arcs"
          >
            <span className="legend-keepapart-line" />
            <span>Keep-Apart</span>
          </button>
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
