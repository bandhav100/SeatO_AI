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
  dominantSide: FamilySide | 'empty';
}

interface KeepApartArc {
  id: string;
  pathD: string;
  label: string;
  midX: number;
  midY: number;
}

const SIDE_COLOR: Record<FamilySide, string> = {
  bride: '#db2777',
  groom: '#2563eb',
  mutual: '#7c3aed',
};

const ZONE_BORDER: Record<Table['zone'], { stroke: string; dash?: string }> = {
  warm: { stroke: '#d97706' },
  neutral: { stroke: '#94a3b8' },
  draught: { stroke: '#2563eb', dash: '6 4' },
};

const VIEWBOX_WIDTH = 1320;
const MIN_ZOOM = 1;
const MAX_ZOOM = 2.5;

/** Crisp SVG icon paths centered at (0,0) in a ~14x14 box */
function SvgWheelchairIcon({ x = 0, y = 0 }: { x?: number; y?: number }) {
  return (
    <g transform={`translate(${x}, ${y})`} fill="none" stroke="#ffffff" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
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
      points="0,-5.5 1.6,-1.8 5.5,-1.5 2.5,1.1 3.4,5 0,2.9 -3.4,5 -2.5,1.1 -5.5,-1.5 -1.6,-1.8"
      fill="#ffffff"
    />
  );
}

function SvgLockPinIcon({ x = 0, y = 0 }: { x?: number; y?: number }) {
  return (
    <g transform={`translate(${x}, ${y})`} fill="none" stroke="#ffffff" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <rect x={-3.6} y={-0.8} width={7.2} height={5.4} rx={1.2} fill="#ffffff" stroke="none" />
      <path d="M -2.2 -0.8 V -2.6 A 2.2 2.2 0 0 1 2.2 -2.6 V -0.8" />
      <circle cx={0} cy={1.9} r={0.9} fill="#4338ca" stroke="none" />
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
  const [isLegendOpen, setIsLegendOpen] = useState(false);

  // Zoom & Pan state for tablet/desktop exploration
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
  const viewBoxHeight = hasAddedCapacityTable ? 1228 : 1058;

  // Clear pinned arrow when moved list clears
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

  // Smooth wheel / trackpad pinch zoom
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
    // Ignore pointer capture when pressing zoom controls or tooltip close
    if ((e.target as HTMLElement).closest('.floorplan-zoom-controls, .diff-arrow-tooltip')) {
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

  const movedGuestIds = useMemo(
    () => new Set(moved.map((m) => m.guest_id)),
    [moved]
  );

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
      const sideCounts: Record<FamilySide, number> = { bride: 0, groom: 0, mutual: 0 };

      for (const g of seated) {
        if (g.wheelchair) wheelchairUsed += 1;
        if (g.is_elder) elderCount += 1;
        if (g.locked_table_id === t.table_id) lockedCount += 1;
        if (g.cohort === 'chaos_rsvp' || g.cohort === 'manual') newRsvpCount += 1;
        sideCounts[g.side] += 1;
      }

      let dominantSide: TableStats['dominantSide'] = 'empty';
      if (seated.length > 0) {
        if (sideCounts.bride >= sideCounts.groom && sideCounts.bride >= sideCounts.mutual) {
          dominantSide = 'bride';
        } else if (sideCounts.groom >= sideCounts.mutual) {
          dominantSide = 'groom';
        } else {
          dominantSide = 'mutual';
        }
      }

      result.set(t.table_id, {
        seated,
        wheelchairUsed,
        elderCount,
        lockedCount,
        newRsvpCount,
        dominantSide,
      });
    }
    return result;
  }, [tables, guestsByTable]);

  // Keep-apart curves: either for hovered/selected table or all tables when toggled on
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

          const dx = targetPos.x - srcPos.x;
          const dy = targetPos.y - srcPos.y;
          const dist = Math.hypot(dx, dy) || 1;
          const nx = -dy / dist;
          const ny = dx / dist;
          const offset = Math.min(72, Math.max(36, dist * 0.18));

          const mx = (srcPos.x + targetPos.x) / 2 + nx * offset;
          const my = (srcPos.y + targetPos.y) / 2 + ny * offset;
          const pathD =
            sourceTable.table_id === targetTid
              ? `M ${srcPos.x - 22} ${srcPos.y - 36} C ${srcPos.x - 48} ${srcPos.y - 94}, ${srcPos.x + 48} ${srcPos.y - 94}, ${srcPos.x + 22} ${srcPos.y - 36}`
              : `M ${srcPos.x} ${srcPos.y} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${targetPos.x} ${targetPos.y}`;

          arcs.push({
            id: pairKey,
            pathD,
            label: `${g.guest_id} ↔ ${targetGuest.guest_id}`,
            midX:
              sourceTable.table_id === targetTid
                ? srcPos.x
                : 0.25 * srcPos.x + 0.5 * mx + 0.25 * targetPos.x,
            midY:
              sourceTable.table_id === targetTid
                ? srcPos.y - 78
                : 0.25 * srcPos.y + 0.5 * my + 0.25 * targetPos.y,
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

  const movedFromSet = useMemo(
    () => new Set(moved.map((m) => m.from_table).filter(Boolean) as string[]),
    [moved]
  );
  const movedToSet = useMemo(() => new Set(moved.map((m) => m.to_table)), [moved]);

  const renderLegendDetails = () => (
    <>
      <span className="legend-group">
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--warm" /> Warm
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--neutral" /> Central
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--draught" /> Draught
        </span>
      </span>
      <span className="legend-divider" />
      <span className="legend-group">
        <span className="legend-item">
          <span className="legend-dot legend-dot--bride" /> Bride
        </span>
        <span className="legend-item">
          <span className="legend-dot legend-dot--groom" /> Groom
        </span>
        <span className="legend-item">
          <span className="legend-dot legend-dot--mutual" /> Mutual
        </span>
      </span>
      <span className="legend-divider" />
      <span className="legend-group">
        <span className="legend-item">
          <span className="legend-badge-chip legend-badge-chip--wc" aria-hidden="true">
            <svg width="12" height="12" viewBox="-7 -7 14 14">
              <SvgWheelchairIcon />
            </svg>
          </span>
          Wheelchair
        </span>
        <span className="legend-item">
          <span className="legend-badge-chip legend-badge-chip--elder" aria-hidden="true">
            <svg width="12" height="12" viewBox="-7 -7 14 14">
              <SvgElderStarIcon />
            </svg>
          </span>
          Elder
        </span>
        <span className="legend-item">
          <span className="legend-badge-chip legend-badge-chip--lock" aria-hidden="true">
            <svg width="12" height="12" viewBox="-7 -7 14 14">
              <SvgLockPinIcon />
            </svg>
          </span>
          Locked
        </span>
      </span>
    </>
  );

  return (
    <div className="floorplan-wrapper">
      <div className="floorplan-legend" aria-label="Floorplan Legend">
        {/* Compact inline legend on wide/landscape screens */}
        <div className="legend-inline-items">{renderLegendDetails()}</div>

        {/* Collapsible legend trigger on narrower/portrait screens */}
        <div className="legend-compact-trigger-wrap">
          <button
            type="button"
            className={`legend-popover-btn ${isLegendOpen ? 'is-active' : ''}`}
            onClick={() => setIsLegendOpen((prev) => !prev)}
            aria-expanded={isLegendOpen}
          >
            <span>Legend</span>
            <span aria-hidden="true">{isLegendOpen ? '▲' : '▼'}</span>
          </button>
          {isLegendOpen && (
            <div className="legend-popover" role="region" aria-label="Floorplan Legend Details">
              {renderLegendDetails()}
            </div>
          )}
        </div>

        <button
          type="button"
          className={`legend-toggle-btn ${showAllKeepApart ? 'is-active' : ''}`}
          onClick={() => setShowAllKeepApart((prev) => !prev)}
          title="Toggle dotted red keep-apart curves for all tables"
        >
          <span className="legend-keepapart-line" />
          {showAllKeepApart ? 'Hide Keep-Apart' : 'Keep-Apart Links'}
        </button>

        {hasDiffMode && (
          <span className="legend-diff-badge">
            Diff Focus · {moved.length} moved
          </span>
        )}
      </div>

      <div
        ref={stageRef}
        className={`floorplan-svg-stage ${zoom > 1 ? 'is-pannable' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {/* Touch-friendly Zoom Controls */}
        <div className="floorplan-zoom-controls" aria-label="Floorplan Zoom Controls">
          <button
            type="button"
            className="zoom-btn"
            onClick={() => updateZoom(zoom + 0.35)}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            title="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            className="zoom-btn zoom-btn--reset"
            onClick={resetZoom}
            disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
            aria-label="Reset zoom"
            title="Reset zoom to 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="zoom-btn"
            onClick={() => updateZoom(zoom - 0.35)}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            title="Zoom out"
          >
            −
          </button>
        </div>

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
            aria-label="Wedding Ballroom Seating Floorplan"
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
            {/* Architectural Zone Enclosures with generous >= 34px header padding */}
            <g className="zone-bands">
              {/* Warm Indoor Zone (T01-T16) */}
              <rect
                x={44}
                y={60}
                width={1232}
                height={344}
                rx={18}
                fill="#fffbeb"
                stroke="#d97706"
                strokeWidth={2.2}
              />
              <text x={66} y={85} fontSize={12.5} fontWeight={800} fill="#b45309" letterSpacing="0.06em">
                WARM INDOOR · HEATER ZONE (NEAR MANDAP)
              </text>

              {/* Central Hall Zone (T17-T34) */}
              <path
                d="M 44 420 L 1276 420 L 1276 760 L 352 760 L 352 974 L 44 974 Z"
                fill="#f8fafc"
                stroke="#94a3b8"
                strokeWidth={2}
                strokeLinejoin="round"
              />
              <text x={66} y={445} fontSize={12.5} fontWeight={800} fill="#475569" letterSpacing="0.06em">
                CENTRAL HALL · NEUTRAL SEATING
              </text>

              {/* Draught Zone (T35-T40) */}
              <rect
                x={366}
                y={774}
                width={910}
                height={200}
                rx={16}
                fill="#eff6ff"
                stroke="#2563eb"
                strokeWidth={2.2}
                strokeDasharray="8 5"
              />
              <text x={386} y={799} fontSize={12.5} fontWeight={800} fill="#1d4ed8" letterSpacing="0.06em">
                DRAUGHT ZONE · GARDEN DOOR EXPOSURE
              </text>

              {/* Door / Open Lawn architectural strip */}
              <g transform="translate(366, 992)">
                <rect
                  x={0}
                  y={0}
                  width={688}
                  height={46}
                  rx={10}
                  fill="#dbeafe"
                  stroke="#3b82f6"
                  strokeWidth={1.6}
                  strokeDasharray="6 4"
                />
                <path
                  d="M 160 0 A 24 24 0 0 0 184 24 L 184 0 Z"
                  fill="rgba(37, 99, 235, 0.16)"
                  stroke="#2563eb"
                  strokeWidth={1.3}
                />
                <path
                  d="M 528 0 A 24 24 0 0 1 504 24 L 504 0 Z"
                  fill="rgba(37, 99, 235, 0.16)"
                  stroke="#2563eb"
                  strokeWidth={1.3}
                />
                <text
                  x={344}
                  y={28}
                  textAnchor="middle"
                  fontSize={12.5}
                  fontWeight={800}
                  fill="#1e40af"
                  letterSpacing="0.08em"
                >
                  ≋ DOOR / OPEN LAWN (COLD BREEZE) ≋
                </text>
              </g>

              {/* Added Capacity Overflow Heater Bay when Table 41 is present */}
              {hasAddedCapacityTable && (
                <g>
                  <rect
                    x={1074}
                    y={992}
                    width={224}
                    height={218}
                    rx={16}
                    fill="#ecfdf5"
                    stroke="#059669"
                    strokeWidth={2.2}
                  />
                  <text
                    x={1090}
                    y={1017}
                    fontSize={11.5}
                    fontWeight={800}
                    fill="#047857"
                    letterSpacing="0.05em"
                  >
                    OVERFLOW HEATER BAY
                  </text>
                </g>
              )}
            </g>

            {/* Mandap Stage Header Pill */}
            <g transform="translate(660, 12)">
              <rect x={-168} y={0} width={336} height={34} rx={17} fill="#7c2d12" />
              <text
                x={0}
                y={22}
                textAnchor="middle"
                fontSize={13}
                fontWeight={800}
                fill="#fef3c7"
                letterSpacing="0.1em"
              >
                MANDAP &amp; SWEETHEART STAGE
              </text>
            </g>

            {/* Tables + Seat Dots + Dedicated Status Badge Strip */}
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

                // Build centered top badge strip (Wheelchair, Elder ★, Locked Pin)
                const badges: Array<{ key: string; width: number }> = [];
                if (table.wheelchair_slots > 0) badges.push({ key: 'wc', width: 38 });
                if (stats && stats.elderCount > 0) badges.push({ key: 'elder', width: 24 });
                if (stats && stats.lockedCount > 0) badges.push({ key: 'locked', width: 24 });

                const badgeGap = 5;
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
                      opacity: tableDimmed ? 0.56 : 1,
                      transition: 'opacity 180ms ease',
                    }}
                  >
                    {/* Generous touch target halo */}
                    <circle r={54} fill="transparent" />

                    {/* Selection / Conflict / Added Capacity Halo */}
                    {(isSelected || isAddedCapacity || isConflict) && (
                      <circle
                        r={50}
                        fill="none"
                        stroke={
                          isConflict
                            ? '#dc2626'
                            : isSelected
                              ? '#0f172a'
                              : '#059669'
                        }
                        strokeWidth={isSelected || isConflict ? 3 : 2.2}
                        strokeDasharray={isAddedCapacity && !isSelected && !isConflict ? '6 4' : undefined}
                      />
                    )}

                    {/* Zone-styled outer ring */}
                    <circle
                      r={44}
                      fill={
                        isConflict
                          ? '#fef2f2'
                          : isAddedCapacity
                            ? '#d1fae5'
                            : isSelected
                              ? '#fef9c3'
                              : isHovered
                                ? '#fefce8'
                                : '#ffffff'
                      }
                      stroke={
                        isConflict
                          ? '#dc2626'
                          : isMoveEndpoint
                            ? '#d97706'
                            : zoneStyle.stroke
                      }
                      strokeWidth={isMoveEndpoint || isConflict ? 2.8 : 2}
                      strokeDasharray={!isConflict && !isMoveEndpoint ? zoneStyle.dash : undefined}
                    />

                    {/* Enlarged Seat Dots around perimeter */}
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
                            r={4.6}
                            fill="#f1f5f9"
                            stroke="#cbd5e1"
                            strokeWidth={1.1}
                          />
                        );
                      }

                      const isMovedGuest = movedGuestIds.has(guest.guest_id);
                      const isNewRsvp =
                        guest.cohort === 'chaos_rsvp' || guest.cohort === 'manual';
                      const isLocked = guest.locked_table_id === table.table_id;
                      const guestDimmed =
                        hasDiffMode && !isMovedGuest && !isNewRsvp;

                      return (
                        <g
                          key={guest.guest_id}
                          transform={`translate(${sx.toFixed(1)}, ${sy.toFixed(1)})`}
                          style={{ opacity: guestDimmed ? 0.3 : 1 }}
                        >
                          {(isMovedGuest || isNewRsvp) && (
                            <circle
                              r={8.6}
                              fill="none"
                              stroke={isMovedGuest ? '#f59e0b' : '#10b981'}
                              strokeWidth={2}
                            />
                          )}
                          <circle
                            r={5.8}
                            fill={SIDE_COLOR[guest.side]}
                            stroke={
                              guest.wheelchair
                                ? '#0284c7'
                                : isLocked
                                  ? '#312e81'
                                  : '#ffffff'
                            }
                            strokeWidth={guest.wheelchair || isLocked ? 1.8 : 1.2}
                          />
                          {guest.is_elder && (
                            <circle cx={0} cy={0} r={2} fill="#fef08a" />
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

                    {/* Inner Table Disc */}
                    <circle
                      r={24}
                      fill={
                        isConflict
                          ? '#fee2e2'
                          : isAddedCapacity
                            ? '#ecfdf5'
                            : '#ffffff'
                      }
                      stroke="#e2e8f0"
                      strokeWidth={1.2}
                    />

                    {/* Table ID */}
                    <text
                      y={-2.5}
                      textAnchor="middle"
                      fontSize={13.5}
                      fontWeight={800}
                      fill="#0f172a"
                    >
                      {table.table_id}
                    </text>

                    {/* Occupancy */}
                    <text
                      y={13}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill={seatedCount > table.capacity ? '#dc2626' : '#475569'}
                    >
                      {seatedCount}/{table.capacity}
                    </text>

                    {/* Dedicated High-Contrast Top Badge Strip (never overlaps seat dots or Table ID) */}
                    {badges.length > 0 && (
                      <g transform="translate(0, -60)" aria-label="Table status badges">
                        {badges.map((badge) => {
                          const cx = badgeCursorX + badge.width / 2;
                          badgeCursorX += badge.width + badgeGap;

                          if (badge.key === 'wc') {
                            const overloaded =
                              (stats?.wheelchairUsed ?? 0) > table.wheelchair_slots;
                            return (
                              <g key="wc" transform={`translate(${cx}, 0)`} aria-label="Wheelchair slots">
                                <rect
                                  x={-19}
                                  y={-11}
                                  width={38}
                                  height={22}
                                  rx={11}
                                  fill={overloaded ? '#dc2626' : '#0284c7'}
                                  stroke="#ffffff"
                                  strokeWidth={1.6}
                                />
                                <SvgWheelchairIcon x={-6.5} y={0} />
                                <text
                                  x={8.5}
                                  y={4}
                                  textAnchor="middle"
                                  fontSize={11}
                                  fontWeight={800}
                                  fill="#ffffff"
                                >
                                  {table.wheelchair_slots}
                                </text>
                              </g>
                            );
                          }

                          if (badge.key === 'elder') {
                            return (
                              <g key="elder" transform={`translate(${cx}, 0)`} aria-label="Elder guest seated">
                                <rect
                                  x={-12}
                                  y={-11}
                                  width={24}
                                  height={22}
                                  rx={11}
                                  fill="#d97706"
                                  stroke="#ffffff"
                                  strokeWidth={1.6}
                                />
                                <SvgElderStarIcon x={0} y={0} />
                              </g>
                            );
                          }

                          return (
                            <g key="locked" transform={`translate(${cx}, 0)`} aria-label="Locked seat">
                              <rect
                                x={-12}
                                y={-11}
                                width={24}
                                height={22}
                                rx={11}
                                fill="#4338ca"
                                stroke="#ffffff"
                                strokeWidth={1.6}
                              />
                              <SvgLockPinIcon x={0} y={0} />
                            </g>
                          );
                        })}
                      </g>
                    )}

                    {/* Added Capacity Tag for Table 41 (cleanly below halo) */}
                    {isAddedCapacity && (
                      <g transform="translate(0, 64)">
                        <rect
                          x={-56}
                          y={-11}
                          width={112}
                          height={22}
                          rx={11}
                          fill="#059669"
                          stroke="#ffffff"
                          strokeWidth={1.5}
                        />
                        <text
                          y={4}
                          textAnchor="middle"
                          fontSize={10.5}
                          fontWeight={800}
                          fill="#ffffff"
                        >
                          Added Capacity
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>

            {/* Keep-Apart Dotted Red Curves */}
            {keepApartArcs.length > 0 && (
              <g className="keep-apart-layer" pointerEvents="none">
                {keepApartArcs.map((arc) => (
                  <g key={arc.id}>
                    <path
                      d={arc.pathD}
                      fill="none"
                      stroke="#dc2626"
                      strokeWidth={2.5}
                      strokeDasharray="5 4"
                    />
                    <g transform={`translate(${arc.midX.toFixed(1)}, ${arc.midY.toFixed(1)})`}>
                      <rect
                        x={-54}
                        y={-12}
                        width={108}
                        height={24}
                        rx={12}
                        fill="#fef2f2"
                        stroke="#dc2626"
                        strokeWidth={1.4}
                      />
                      <text
                        y={4}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={800}
                        fill="#b91c1c"
                      >
                        {arc.label}
                      </text>
                    </g>
                  </g>
                ))}
              </g>
            )}

            {/* Animated Curved Diff Arrows strictly for moved[] */}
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

          {/* Non-overlapping Hover/Tap Pill Label for DiffArrows */}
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
                    ✕
                  </button>
                )}
              </div>
              <p className="diff-arrow-tooltip__reason">
                <strong>{formatMovedReason(activeArrow.moved.reason)}</strong> ·{' '}
                <code>{activeArrow.moved.reason}</code>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
