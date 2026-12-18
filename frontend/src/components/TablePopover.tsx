import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  FamilySide,
  Guest,
  MovedGuest,
  NaiveComparison,
  Table,
} from '../types/contract';

interface TablePopoverProps {
  table: Table | null;
  tables: Table[];
  allGuests: Guest[];
  assignments: Record<string, string>;
  useMock: boolean;
  guests: Guest[];
  moved: MovedGuest[];
  relaxedRules: string[];
  highlightedGuestId?: string | null;
  naiveComparison: NaiveComparison | null;
  movedCount: number;
  solveMs: number;
  isDrawerOpen: boolean;
  demoMode: boolean;
  onClose: () => void;
  onSelectGuest: (guestId: string, tableId: string) => void;
  onSelectTable: (tableId: string) => void;
  onToggleDrawer: () => void;
  onToggleLock: (guestId: string, tableId: string) => void;
  onFreeSeat: (guestId: string, tableId: string) => void;
}

const ZONE_DISPLAY_NAME: Record<Table['zone'], string> = {
  warm: 'Heater Zone',
  neutral: 'Central Hall',
  draught: 'Draught Zone',
};

const SIDE_TAG_LABEL: Record<FamilySide, string> = {
  bride: 'Bride Family',
  groom: 'Groom Family',
  mutual: 'Mutual',
};

function formatTableHeader(table: Table): string {
  const numPart = table.table_id.replace(/^T/i, '').padStart(2, '0');
  const zoneLabel = !table.is_base ? 'Overflow Heater' : ZONE_DISPLAY_NAME[table.zone];
  return `Table ${numPart} · ${zoneLabel}`;
}

function getGuestInitials(name: string): string {
  const cleaned = name.replace(/\([^)]*\)/g, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function SearchIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.8" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.7 10.7L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="3.5"
        y="7"
        width="9"
        height="6.5"
        rx="1.5"
        fill={locked ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d={locked ? 'M5.5 7V5a2.5 2.5 0 0 1 5 0v2' : 'M5.5 7V4.8a2.5 2.5 0 0 1 4.8-.9'}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PinBadgeIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M5.5 2.5H10.5L9.8 6.5L12 8.5V9.8H8.6V13.8L8 14.5L7.4 13.8V9.8H4V8.5L6.2 6.5L5.5 2.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function TablePopover({
  table,
  tables,
  allGuests,
  assignments,
  useMock,
  guests,
  moved,
  relaxedRules,
  highlightedGuestId = null,
  naiveComparison,
  movedCount,
  solveMs,
  isDrawerOpen,
  demoMode,
  onClose,
  onSelectGuest,
  onSelectTable,
  onToggleDrawer,
  onToggleLock,
  onFreeSeat,
}: TablePopoverProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const highlightedRowRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (highlightedGuestId && highlightedRowRef.current) {
      highlightedRowRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [highlightedGuestId, table?.table_id]);

  // Global "/" or "." shortcut focuses the inspector guest search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.key === '/' || e.key === '.') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const isEditable =
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          Boolean(target?.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const movedByGuestId = useMemo(
    () => new Map(moved.map((m) => [m.guest_id, m])),
    [moved]
  );

  // Filter seated guests at selected table
  const filteredTableGuests = useMemo(() => {
    if (!trimmedQuery) return guests;
    return guests.filter(
      (g) =>
        g.name.toLowerCase().includes(trimmedQuery) ||
        g.family_name.toLowerCase().includes(trimmedQuery) ||
        g.guest_id.toLowerCase().includes(trimmedQuery) ||
        g.side.toLowerCase().includes(trimmedQuery)
    );
  }, [guests, trimmedQuery]);

  // Cross-table search matches when user searches by guest, family, or table ID
  const globalMatches = useMemo(() => {
    if (!trimmedQuery) return [];
    return allGuests
      .filter((g) => {
        const tid = assignments[g.guest_id] ?? '';
        if (table && tid === table.table_id) return false;
        return (
          g.name.toLowerCase().includes(trimmedQuery) ||
          g.family_name.toLowerCase().includes(trimmedQuery) ||
          g.guest_id.toLowerCase().includes(trimmedQuery) ||
          tid.toLowerCase().includes(trimmedQuery)
        );
      })
      .filter((g) => g.rsvp_status === 'confirmed' && Boolean(assignments[g.guest_id]))
      .slice(0, 6);
  }, [allGuests, assignments, table, trimmedQuery]);

  // Quick-jump table suggestions when no table is selected
  const notableTables = useMemo(() => {
    const movedTargets = new Set(moved.map((m) => m.to_table));
    const added = tables.filter((t) => !t.is_base);
    const movedTables = tables.filter((t) => t.is_base && movedTargets.has(t.table_id));
    const warmSample = tables.filter((t) => t.zone === 'warm' && t.is_base).slice(0, 4);
    const combined = [...added, ...movedTables, ...warmSample];
    const seen = new Set<string>();
    return combined.filter((t) => {
      if (seen.has(t.table_id)) return false;
      seen.add(t.table_id);
      return true;
    });
  }, [tables, moved]);

  const wheelchairUsed = guests.filter((g) => g.wheelchair).length;
  const lockedCount = table
    ? guests.filter((g) => g.locked_table_id === table.table_id).length
    : 0;

  // Comparison metrics for "Why This is Better"
  const naiveMoved = naiveComparison?.naive_moved_count ?? 0;
  const maxCompMoved = Math.max(naiveMoved, movedCount, 1);
  const naiveBarPct = Math.round((naiveMoved / maxCompMoved) * 100);
  const stableBarPct =
    movedCount === 0 ? 2 : Math.max(4, Math.round((movedCount / maxCompMoved) * 100));
  const reductionPct =
    naiveMoved > 0
      ? Math.max(0, ((naiveMoved - movedCount) / naiveMoved) * 100).toFixed(1)
      : '0.0';

  return (
    <>
      {table && (
        <div
          className="inspector-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`inspector-panel ${table ? 'has-table-selected' : 'is-idle'}`}
        aria-label="Table and Guest Inspector"
      >
        <div className="inspector-panel__sheet-handle" aria-hidden="true" />

        {/* Top Search & Add Guest Utility Bar */}
        <div className="inspector-toolbar">
          <div className="inspector-search">
            <span className="inspector-search__icon" aria-hidden="true">
              <SearchIcon />
            </span>
            <input
              ref={searchInputRef}
              type="search"
              className="inspector-search__input"
              placeholder={
                table ? `Filter ${table.table_id} or search all...` : 'Search guest, family, or table...'
              }
              aria-label="Search or filter guests"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setSearchQuery('');
                  searchInputRef.current?.blur();
                }
              }}
            />
            {searchQuery ? (
              <button
                type="button"
                className="inspector-search__clear"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
              >
                ×
              </button>
            ) : (
              <kbd className="inspector-search__kbd" aria-hidden="true">
                /
              </kbd>
            )}
          </div>

          <button
            type="button"
            className={`btn-add-guest ${isDrawerOpen ? 'is-active' : ''}`}
            onClick={onToggleDrawer}
            title="Add a manual late RSVP guest"
          >
            + Add Guest
          </button>
        </div>

        {/* Selected Table Header OR Empty Inspector State */}
        {table ? (
          <div className="inspector-table-header">
            <div className="inspector-table-header__top">
              <div className="inspector-table-header__titles">
                <h2 className="inspector-table-header__title">
                  {formatTableHeader(table)}
                </h2>
                <div className="inspector-table-header__badges">
                  <span className="seated-count-pill">
                    {guests.length}/{table.capacity} Seated
                  </span>
                  {!table.is_base && (
                    <span className="added-capacity-chip">Added Capacity</span>
                  )}
                  <span className="meta-stat">
                    {wheelchairUsed}/{table.wheelchair_slots} WC
                  </span>
                  {lockedCount > 0 && (
                    <span className="inspector-pin-badge" title={`${lockedCount} guest(s) pinned here`}>
                      <PinBadgeIcon />
                      <span>{lockedCount} Locked</span>
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                className="icon-close-btn"
                onClick={onClose}
                aria-label="Deselect table"
                title="Clear table selection"
              >
                ×
              </button>
            </div>
          </div>
        ) : (
          <div className="inspector-empty-header">
            <h2 className="inspector-empty-header__title">Table Inspector</h2>
            <p className="inspector-empty-header__subtitle">
              {Object.keys(assignments).length === 0
                ? 'Run Step 1 (Initial Seating) to assign guests, then click any table to inspect.'
                : 'Click any round table on the hall plan to inspect guests, constraints, and moves.'}
            </p>
            {notableTables.length > 0 && (
              <div className="quick-table-chips" aria-label="Quick table selection">
                {notableTables.slice(0, 6).map((t) => (
                  <button
                    key={t.table_id}
                    type="button"
                    className={`quick-table-chip ${!t.is_base ? 'is-emerald' : ''}`}
                    onClick={() => onSelectTable(t.table_id)}
                  >
                    {t.table_id}
                    {!t.is_base ? ' · New' : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Scrollable Guest List */}
        <div className="inspector-body">
          {table && (
            <>
              {filteredTableGuests.length === 0 ? (
                <p className="inspector-empty-msg">
                  {guests.length === 0
                    ? `No guests currently seated at ${table.table_id}.`
                    : `No guests at ${table.table_id} match “${searchQuery.trim()}”.`}
                </p>
              ) : (
                <ul className="guest-list">
                  {filteredTableGuests.map((guest) => {
                    const isLockedHere = guest.locked_table_id === table.table_id;
                    const isHighlighted = highlightedGuestId === guest.guest_id;
                    const movedEntry = movedByGuestId.get(guest.guest_id);
                    const initials = getGuestInitials(guest.name);
                    const allowDraughtRelaxed =
                      guest.avoid_draught &&
                      !guest.is_elder &&
                      table.zone === 'draught' &&
                      relaxedRules.includes('allow_draught_for_non_elders');

                    return (
                      <li
                        key={guest.guest_id}
                        ref={isHighlighted ? highlightedRowRef : null}
                        className={`guest-card ${isHighlighted ? 'is-highlighted' : ''}`}
                      >
                        <div className="guest-card__row">
                          <span
                            className={`guest-avatar guest-avatar--${guest.side}`}
                            aria-hidden="true"
                          >
                            {initials}
                          </span>

                          <div className="guest-card__main">
                            <div className="guest-card__title-line">
                              <span className="guest-card__name" title={guest.name}>
                                {guest.name}
                              </span>
                              <span className="guest-card__id">{guest.guest_id}</span>
                            </div>

                            <div className="guest-card__tags">
                              <span className={`tag-pill tag-pill--${guest.side}`}>
                                {SIDE_TAG_LABEL[guest.side]}
                              </span>

                              {guest.wheelchair && (
                                <span className="micro-badge micro-badge--wc">Wheelchair</span>
                              )}

                              {guest.is_elder && (
                                <span className="micro-badge micro-badge--elder">Elder</span>
                              )}

                              {guest.prefer_warm && (
                                <span className="tag-pill tag-pill--warm">Prefers Warmth</span>
                              )}

                              {isLockedHere && (
                                <span className="tag-pill tag-pill--locked">Stable · Locked</span>
                              )}

                              {movedEntry?.from_table && (
                                <span className="tag-pill tag-pill--moved">
                                  Moved from {movedEntry.from_table}
                                </span>
                              )}

                              {guest.cohort === 'chaos_rsvp' && (
                                <span className="tag-pill tag-pill--new">Late RSVP</span>
                              )}

                              {guest.cohort === 'manual' && (
                                <span className="tag-pill tag-pill--new">Added Guest</span>
                              )}

                              {allowDraughtRelaxed && (
                                <span className="tag-pill tag-pill--neutral">Relaxed Draught</span>
                              )}

                              {guest.keep_apart_ids.length > 0 && (
                                <span className="tag-pill tag-pill--conflict">
                                  Keep Apart ({guest.keep_apart_ids.join(', ')})
                                </span>
                              )}
                            </div>
                          </div>

                          {useMock && (
                            <div className="guest-card__actions">
                              <button
                                type="button"
                                className={`lock-btn ${isLockedHere ? 'is-locked' : ''}`}
                                onClick={() => onToggleLock(guest.guest_id, table.table_id)}
                                title={isLockedHere ? 'Unlock seat' : 'Pin guest to this table'}
                                aria-label={
                                  isLockedHere
                                    ? `Unlock ${guest.name}`
                                    : `Pin ${guest.name} to ${table.table_id}`
                                }
                              >
                                <LockIcon locked={isLockedHere} />
                              </button>
                              <button
                                type="button"
                                className="free-seat-btn"
                                onClick={() => onFreeSeat(guest.guest_id, table.table_id)}
                                title={`Free seat — mark ${guest.name} as left`}
                                aria-label={`Free seat for ${guest.name}`}
                              >
                                ×
                              </button>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {/* Cross-table global matches when searching */}
          {globalMatches.length > 0 && (
            <div className="global-search-matches">
              <div className="global-search-matches__label">
                {table ? 'Other Tables' : 'Matching Seated Guests'}
              </div>
              <ul className="global-search-matches__list">
                {globalMatches.map((g) => {
                  const tid = assignments[g.guest_id];
                  return (
                    <li key={g.guest_id}>
                      <button
                        type="button"
                        className="global-match-btn"
                        onClick={() => {
                          onSelectGuest(g.guest_id, tid);
                          setSearchQuery('');
                        }}
                      >
                        <span className={`guest-avatar guest-avatar--sm guest-avatar--${g.side}`}>
                          {getGuestInitials(g.name)}
                        </span>
                        <span className="global-match-btn__text">
                          <strong>{g.name}</strong>
                          <small>
                            {g.family_name} · {g.guest_id}
                          </small>
                        </span>
                        <span className="global-match-btn__table">{tid}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Bottom Pinned "Why This is Better" Comparison Card */}
        {demoMode && naiveComparison && (
          <section className="why-better-card" aria-label="Why This is Better comparison">
            <div className="why-better-card__header">
              <h3 className="why-better-card__title">Why This is Better</h3>
              <span className="why-better-card__badge">{reductionPct}% fewer moves</span>
            </div>

            <div className="comparison-bars">
              <div className="comparison-bar-row">
                <div className="comparison-bar-row__meta">
                  <span className="comparison-bar-row__label">Naïve Reshuffle</span>
                  <span className="comparison-bar-row__count comparison-bar-row__count--coral">
                    {naiveMoved} moved
                  </span>
                </div>
                <div className="comparison-bar-track">
                  <div
                    className="comparison-bar-fill comparison-bar-fill--coral"
                    style={{ width: `${naiveBarPct}%` }}
                  />
                </div>
              </div>

              <div className="comparison-bar-row">
                <div className="comparison-bar-row__meta">
                  <span className="comparison-bar-row__label">Stability-Aware AI</span>
                  <span className="comparison-bar-row__count comparison-bar-row__count--emerald">
                    {movedCount} moved
                  </span>
                </div>
                <div className="comparison-bar-track">
                  <div
                    className="comparison-bar-fill comparison-bar-fill--emerald"
                    style={{ width: `${stableBarPct}%` }}
                  />
                </div>
              </div>
            </div>

            <p className="why-better-card__footnote">
              Solved in {(solveMs / 1000).toFixed(2)}s vs. naïve{' '}
              {(naiveComparison.naive_solve_ms / 1000).toFixed(2)}s with minimal guest churn.
            </p>
          </section>
        )}
      </aside>
    </>
  );
}
