import { useMemo, useState } from 'react';
import type { Guest, MovedGuest, Table } from '../types/contract';
import { DiffArrows, type HoveredArrowInfo } from './DiffArrows';

interface FloorplanSvgProps {
  tables: Table[];
  guests: Guest[];
  moved: MovedGuest[];
  selectedTableId: string | null;
  hoveredTableId: string | null;
  conflictTableId?: string;
  onSelectTable: (tableId: string | null) => void;
  onHoverTable: (tableId: string | null) => void;
}

interface TableStats {
  seated: Guest[];
  wheelchairUsed: number;
  elderCount: number;
  lockedCount: number;
  newRsvpCount: number;
  dominantSide: 'bride' | 'groom' | 'mutual' | 'empty';
}

interface KeepApartArc {
  id: string;
  pathD: string;
  label: string;
  midX: number;
  midY: number;
}

const SIDE_RING: Record<TableStats['dominantSide'], string> = {
  bride: '#db2777',
  groom: '#2563eb',
  mutual: '#7c3aed',
  empty: '#94a3b8',
};

export function FloorplanSvg({
  tables,
  guests,
  moved,
  selectedTableId,
  hoveredTableId,
  conflictTableId,
  onSelectTable,
  onHoverTable,
}: FloorplanSvgProps) {
  const [hoveredArrow, setHoveredArrow] = useState<HoveredArrowInfo | null>(null);

  const { guestsByTable, guestById, tableById } = useMemo(() => {
    const byTable = new Map<string, Guest[]>();
    const gMap = new Map<string, Guest>();
    const tMap = new Map<string, Table>();

    for (const t of tables) {
      tMap.set(t.id, t);
      byTable.set(t.id, []);
    }
    for (const g of guests) {
      gMap.set(g.id, g);
      if (g.table_id) {
        const list = byTable.get(g.table_id);
        if (list) list.push(g);
      }
    }
    return { guestsByTable: byTable, guestById: gMap, tableById: tMap };
  }, [tables, guests]);

  const statsByTable = useMemo(() => {
    const result = new Map<string, TableStats>();
    for (const t of tables) {
      const seated = guestsByTable.get(t.id) ?? [];
      let wheelchairUsed = 0;
      let elderCount = 0;
      let lockedCount = 0;
      let newRsvpCount = 0;
      const sideCounts = { bride: 0, groom: 0, mutual: 0 };

      for (const g of seated) {
        if (g.wheelchair) wheelchairUsed += 1;
        if (g.is_elder) elderCount += 1;
        if (g.locked_table_id === t.id) lockedCount += 1;
        if (g.is_new_rsvp) newRsvpCount += 1;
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

      result.set(t.id, {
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

  // Compute keep-apart curves when hovering (or selecting) a table
  const activeInspectTableId = hoveredTableId ?? selectedTableId;
  const keepApartArcs = useMemo<KeepApartArc[]>(() => {
    if (!activeInspectTableId) return [];
    const sourceTable = tableById.get(activeInspectTableId);
    const sourceGuests = guestsByTable.get(activeInspectTableId) ?? [];
    if (!sourceTable || sourceGuests.length === 0) return [];

    const arcs: KeepApartArc[] = [];
    const seenPairs = new Set<string>();

    for (const g of sourceGuests) {
      for (const apartId of g.keep_apart_ids) {
        const targetGuest = guestById.get(apartId);
        if (!targetGuest?.table_id) continue;
        const targetTable = tableById.get(targetGuest.table_id);
        if (!targetTable) continue;

        const key = `${g.id}->${targetGuest.id}`;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);

        const mx = (sourceTable.x + targetTable.x) / 2;
        const my = (sourceTable.y + targetTable.y) / 2 - 48;
        const pathD = `M ${sourceTable.x} ${sourceTable.y} Q ${mx} ${my} ${targetTable.x} ${targetTable.y}`;

        arcs.push({
          id: key,
          pathD,
          label: `Keep apart: ${g.name.split(' ')[0]} ↔ ${targetGuest.name.split(' ')[0]}`,
          midX: 0.25 * sourceTable.x + 0.5 * mx + 0.25 * targetTable.x,
          midY: 0.25 * sourceTable.y + 0.5 * my + 0.25 * targetTable.y,
        });
      }
    }

    return arcs;
  }, [activeInspectTableId, tableById, guestsByTable, guestById]);

  const movedFromSet = useMemo(
    () => new Set(moved.map((m) => m.from_table_id)),
    [moved]
  );
  const movedToSet = useMemo(
    () => new Set(moved.map((m) => m.to_table_id)),
    [moved]
  );

  return (
    <div className="floorplan-wrapper">
      <div className="floorplan-legend" aria-label="Floorplan Legend">
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--warm" /> Warm Zone (Mandap)
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--neutral" /> Neutral Hall
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch--draught" /> Draught Zone (AC / Doors)
        </span>
        <span className="legend-divider" />
        <span className="legend-item">
          <span className="legend-ring legend-ring--bride" /> Bride
        </span>
        <span className="legend-item">
          <span className="legend-ring legend-ring--groom" /> Groom
        </span>
        <span className="legend-item">
          <span className="legend-ring legend-ring--mutual" /> Mutual
        </span>
        <span className="legend-divider" />
        <span className="legend-item">♿ Wheelchair</span>
        <span className="legend-item">★ Elder</span>
        <span className="legend-item">📌 Locked</span>
        <span className="legend-item">⇢ Keep-Apart (hover table)</span>
      </div>

      <div className="floorplan-svg-stage">
        <svg
          className="floorplan-svg"
          viewBox="0 0 1200 680"
          role="img"
          aria-label="Wedding Ballroom Seating Floorplan"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onSelectTable(null);
            }
          }}
        >
          {/* Zone Bands */}
          <g className="zone-bands">
            {/* Warm Zone (Row 0: T1-T8) */}
            <rect
              x={38}
              y={52}
              width={992}
              height={130}
              rx={14}
              fill="#fff7ed"
              stroke="#fed7aa"
              strokeWidth={1.5}
            />
            <text x={52} y={72} fontSize={11} fontWeight={700} fill="#c2410c" letterSpacing="0.06em">
              WARM ZONE · NEAR MANDAP STAGE
            </text>

            {/* Neutral Zone (Rows 1-3: T9-T32) */}
            <rect
              x={38}
              y={192}
              width={992}
              height={346}
              rx={14}
              fill="#f8fafc"
              stroke="#e2e8f0"
              strokeWidth={1.5}
            />
            <text x={52} y={212} fontSize={11} fontWeight={700} fill="#475569" letterSpacing="0.06em">
              NEUTRAL HALL · MAIN SEATING
            </text>

            {/* Draught Zone (Row 4: T33-T40) */}
            <rect
              x={38}
              y={548}
              width={992}
              height={118}
              rx={14}
              fill="#eff6ff"
              stroke="#bfdbfe"
              strokeWidth={1.5}
            />
            <text x={52} y={568} fontSize={11} fontWeight={700} fill="#1d4ed8" letterSpacing="0.06em">
              DRAUGHT ZONE · AC VENTS & ENTRANCE DOORS
            </text>

            {/* Added Capacity Bay (Table 41) */}
            <rect
              x={1042}
              y={152}
              width={126}
              height={176}
              rx={14}
              fill="#ecfdf5"
              stroke="#6ee7b7"
              strokeDasharray="6 4"
              strokeWidth={1.6}
            />
            <text
              x={1105}
              y={174}
              textAnchor="middle"
              fontSize={10}
              fontWeight={700}
              fill="#047857"
              letterSpacing="0.05em"
            >
              ADDED CAPACITY
            </text>
          </g>

          {/* Mandap Stage Header Pill */}
          <g transform="translate(534, 14)">
            <rect x={-140} y={0} width={280} height={28} rx={14} fill="#7c2d12" />
            <text
              x={0}
              y={18}
              textAnchor="middle"
              fontSize={12}
              fontWeight={700}
              fill="#fef3c7"
              letterSpacing="0.1em"
            >
              MANDAP &amp; SWEETHEART STAGE
            </text>
          </g>

          {/* Base + Added Capacity Tables */}
          <g className="tables-layer">
            {tables.map((table) => {
              const stats = statsByTable.get(table.id);
              const seatedCount = stats?.seated.length ?? 0;
              const isSelected = selectedTableId === table.id;
              const isHovered = hoveredTableId === table.id;
              const isAddedCapacity = !table.is_base;
              const isConflict = conflictTableId === table.id;
              const isMoveEndpoint = movedFromSet.has(table.id) || movedToSet.has(table.id);
              const ringColor = SIDE_RING[stats?.dominantSide ?? 'empty'];

              return (
                <g
                  key={table.id}
                  transform={`translate(${table.x}, ${table.y})`}
                  className={`table-node ${isSelected ? 'is-selected' : ''} ${
                    isAddedCapacity ? 'is-added-capacity' : ''
                  }`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTable(isSelected ? null : table.id);
                  }}
                  onMouseEnter={() => onHoverTable(table.id)}
                  onMouseLeave={() => onHoverTable(null)}
                  style={{ cursor: 'pointer' }}
                >
                  {/* Selection / Added Capacity Halo */}
                  {(isSelected || isAddedCapacity || isConflict) && (
                    <circle
                      r={40}
                      fill="none"
                      stroke={
                        isConflict
                          ? '#dc2626'
                          : isSelected
                            ? '#0f172a'
                            : '#10b981'
                      }
                      strokeWidth={isSelected || isConflict ? 2.5 : 2}
                      strokeDasharray={isAddedCapacity && !isSelected ? '5 3' : undefined}
                    />
                  )}

                  {/* Outer Family Side Ring */}
                  <circle
                    r={33}
                    fill={
                      isConflict
                        ? '#fef2f2'
                        : isAddedCapacity
                          ? '#d1fae5'
                          : isHovered
                            ? '#fefce8'
                            : '#ffffff'
                    }
                    stroke={isMoveEndpoint ? '#d97706' : ringColor}
                    strokeWidth={isMoveEndpoint ? 3.2 : 2.5}
                  />

                  {/* Table Number */}
                  <text
                    y={-5}
                    textAnchor="middle"
                    fontSize={13}
                    fontWeight={800}
                    fill="#0f172a"
                  >
                    T{table.number}
                  </text>

                  {/* Occupancy */}
                  <text
                    y={11}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontWeight={600}
                    fill={seatedCount > table.capacity ? '#dc2626' : '#475569'}
                  >
                    {seatedCount}/{table.capacity}
                  </text>

                  {/* Added Capacity Tag */}
                  {isAddedCapacity && (
                    <g transform="translate(0, 46)">
                      <rect x={-46} y={-9} width={92} height={18} rx={9} fill="#059669" />
                      <text
                        y={3}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={700}
                        fill="#ffffff"
                      >
                        Added Capacity
                      </text>
                    </g>
                  )}

                  {/* Constraint Badges around perimeter */}
                  {stats && stats.wheelchairUsed > 0 && (
                    <g transform="translate(-26, -24)" aria-label="Wheelchair guest seated">
                      <circle r={9} fill="#0284c7" stroke="#ffffff" strokeWidth={1.2} />
                      <text y={3.5} textAnchor="middle" fontSize={10} fill="#ffffff">
                        ♿
                      </text>
                    </g>
                  )}

                  {stats && stats.elderCount > 0 && (
                    <g transform="translate(26, -24)" aria-label="Elder guest seated">
                      <circle r={9} fill="#d97706" stroke="#ffffff" strokeWidth={1.2} />
                      <text y={3.5} textAnchor="middle" fontSize={9.5} fill="#ffffff">
                        ★
                      </text>
                    </g>
                  )}

                  {stats && stats.lockedCount > 0 && (
                    <g transform="translate(26, 24)" aria-label="Locked seat">
                      <circle r={9} fill="#4f46e5" stroke="#ffffff" strokeWidth={1.2} />
                      <text y={3} textAnchor="middle" fontSize={9} fill="#ffffff">
                        📌
                      </text>
                    </g>
                  )}

                  {stats && stats.newRsvpCount > 0 && (
                    <g transform="translate(-26, 24)" aria-label="New RSVP guest seated">
                      <rect x={-12} y={-8} width={24} height={16} rx={8} fill="#059669" />
                      <text y={3} textAnchor="middle" fontSize={8.5} fontWeight={700} fill="#ffffff">
                        +{stats.newRsvpCount}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* Keep-Apart Hover Curves */}
          {keepApartArcs.length > 0 && (
            <g className="keep-apart-layer" pointerEvents="none">
              {keepApartArcs.map((arc) => (
                <g key={arc.id}>
                  <path
                    d={arc.pathD}
                    fill="none"
                    stroke="#dc2626"
                    strokeWidth={2.4}
                    strokeDasharray="6 4"
                  />
                  <g transform={`translate(${arc.midX.toFixed(1)}, ${arc.midY.toFixed(1)})`}>
                    <rect
                      x={-84}
                      y={-11}
                      width={168}
                      height={22}
                      rx={11}
                      fill="#fef2f2"
                      stroke="#dc2626"
                      strokeWidth={1.2}
                    />
                    <text
                      y={3.5}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={700}
                      fill="#b91c1c"
                    >
                      {arc.label}
                    </text>
                  </g>
                </g>
              ))}
            </g>
          )}

          {/* Animated Curved Diff Arrows strictly for moved[] guests */}
          <DiffArrows
            moved={moved}
            tables={tables}
            hoveredArrow={hoveredArrow}
            onHoverArrow={setHoveredArrow}
          />
        </svg>

        {/* Hover Reason Tooltip for DiffArrows */}
        {hoveredArrow && (
          <div
            className="diff-arrow-tooltip"
            style={{
              left: `${(hoveredArrow.midX / 1200) * 100}%`,
              top: `${(hoveredArrow.midY / 680) * 100}%`,
            }}
            role="status"
          >
            <div className="diff-arrow-tooltip__header">
              <strong>{hoveredArrow.moved.guest_name}</strong>
              <span className="diff-arrow-tooltip__route">
                {hoveredArrow.moved.from_table_id} → {hoveredArrow.moved.to_table_id}
              </span>
            </div>
            <p className="diff-arrow-tooltip__reason">{hoveredArrow.moved.reason}</p>
          </div>
        )}
      </div>
    </div>
  );
}
