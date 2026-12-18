import { useEffect, useRef } from 'react';
import type { Guest, MovedGuest, Table } from '../types/contract';
import { deriveWhySeatedHere } from '../utils/seating';

interface TablePopoverProps {
  table: Table | null;
  useMock: boolean;
  guests: Guest[];
  moved: MovedGuest[];
  relaxedRules: string[];
  highlightedGuestId?: string | null;
  isPinned: boolean;
  onClose: () => void;
  onToggleLock: (guestId: string, tableId: string) => void;
  onFreeSeat: (guestId: string, tableId: string) => void;
}

const ZONE_LABELS: Record<Table['zone'], string> = {
  warm: 'Warm Indoor',
  neutral: 'Central Hall',
  draught: 'Draught Zone',
};

function WheelchairIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="3.2" r="1.5" fill="currentColor" />
      <path
        d="M7 5.5V9.5H10.8L12.3 13"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5 8.5A3.6 3.6 0 1 0 9.6 12"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ElderStarIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.5l1.9 4.1 4.5.5-3.3 3.1.9 4.4L8 11.4l-4 2.2.9-4.4L1.6 6.1l4.5-.5L8 1.5z" />
    </svg>
  );
}

function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="3.5"
        y="7"
        width="9"
        height="6.5"
        rx="1.6"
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

function AlertIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.8L14.5 13.2H1.5L8 1.8zm-.7 4.2v3.6h1.4V6H7.3zm0 4.6v1.4h1.4v-1.4H7.3z" />
    </svg>
  );
}

export function TablePopover({
  table,
  useMock,
  guests,
  moved,
  relaxedRules,
  highlightedGuestId = null,
  isPinned,
  onClose,
  onToggleLock,
  onFreeSeat,
}: TablePopoverProps) {
  const highlightedRowRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (highlightedGuestId && highlightedRowRef.current) {
      highlightedRowRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [highlightedGuestId, table?.table_id]);

  if (!table) return null;

  const wheelchairUsed = guests.filter((g) => g.wheelchair).length;
  const lockedCount = guests.filter((g) => g.locked_table_id === table.table_id).length;
  const sideCounts = {
    bride: guests.filter((g) => g.side === 'bride').length,
    groom: guests.filter((g) => g.side === 'groom').length,
    mutual: guests.filter((g) => g.side === 'mutual').length,
  };
  const movedByGuestId = new Map(moved.map((m) => [m.guest_id, m]));

  return (
    <>
      <div
        className="table-popover-backdrop"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`table-popover ${isPinned ? 'is-pinned' : 'is-preview'}`}
        aria-label={`${table.label} details`}
      >
        <div className="table-popover__sheet-handle" aria-hidden="true" />
        <div className="table-popover__header">
          <div className="table-popover__header-info">
            <div className="table-popover__title-row">
              <h2 className="table-popover__title">{table.label}</h2>
              <span className={`zone-chip zone-chip--${table.zone}`}>
                {ZONE_LABELS[table.zone]}
              </span>
              {!table.is_base && <span className="added-chip">Added Capacity</span>}
            </div>

            <div className="table-popover__meta">
              <span>
                <strong>{guests.length}</strong>/{table.capacity} seated
              </span>
              <span>
                <strong>{wheelchairUsed}</strong>/{table.wheelchair_slots} WC
              </span>
              <span>
                <strong>{lockedCount}</strong> locked
              </span>
            </div>

            <div className="table-popover__sides">
              <span className="side-pill side-pill--bride">Bride {sideCounts.bride}</span>
              <span className="side-pill side-pill--groom">Groom {sideCounts.groom}</span>
              <span className="side-pill side-pill--mutual">Mutual {sideCounts.mutual}</span>
            </div>
          </div>

          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Close table details"
            title="Close"
          >
            ×
          </button>
        </div>

        <div className="table-popover__body">
          {guests.length === 0 ? (
            <p className="table-popover__empty">
              No guests currently assigned to {table.table_id}.
            </p>
          ) : (
            <ul className="guest-list">
              {guests.map((guest) => {
                const isLockedHere = guest.locked_table_id === table.table_id;
                const isHighlighted = highlightedGuestId === guest.guest_id;
                const movedEntry = movedByGuestId.get(guest.guest_id);
                const whyTags = deriveWhySeatedHere(
                  guest,
                  table,
                  movedEntry,
                  relaxedRules
                );

                return (
                  <li
                    key={guest.guest_id}
                    ref={isHighlighted ? highlightedRowRef : null}
                    className={`guest-row ${isHighlighted ? 'guest-row--highlighted' : ''}`}
                  >
                    {/* Line 1: Guest Name + Side badge + crisp icons + Pin & Free Seat actions */}
                    <div className="guest-row__line1">
                      <div className="guest-row__identity">
                        <span className="guest-row__name">{guest.name}</span>
                        <span className="guest-row__id">{guest.guest_id}</span>
                        <span className={`side-pill side-pill--${guest.side}`}>
                          {guest.side}
                        </span>
                        <span className="guest-row__icons">
                          {guest.wheelchair && (
                            <span
                              className="guest-icon guest-icon--wc"
                              title="Wheelchair access required"
                              aria-label="Wheelchair"
                            >
                              <WheelchairIcon />
                            </span>
                          )}
                          {guest.is_elder && (
                            <span
                              className="guest-icon guest-icon--elder"
                              title="Elder guest"
                              aria-label="Elder"
                            >
                              <ElderStarIcon />
                            </span>
                          )}
                          {guest.keep_apart_ids.length > 0 && (
                            <span
                              className="guest-icon guest-icon--warn"
                              title={`Keep apart from ${guest.keep_apart_ids.join(', ')}`}
                              aria-label="Keep apart rule"
                            >
                              <AlertIcon />
                            </span>
                          )}
                        </span>
                        {guest.cohort === 'chaos_rsvp' && (
                          <span className="rsvp-pill">+RSVP</span>
                        )}
                        {guest.cohort === 'manual' && (
                          <span className="rsvp-pill">Manual</span>
                        )}
                      </div>

                      {useMock && (
                        <div className="guest-row__actions">
                          <button
                            type="button"
                            className={`lock-btn ${isLockedHere ? 'is-locked' : ''}`}
                            onClick={() => onToggleLock(guest.guest_id, table.table_id)}
                            title={isLockedHere ? 'Unlock seat' : 'Pin guest to this table'}
                            aria-label={isLockedHere ? `Unlock ${guest.name}` : `Pin ${guest.name} to ${table.table_id}`}
                          >
                            <LockIcon locked={isLockedHere} />
                            <span>{isLockedHere ? 'Locked' : 'Pin'}</span>
                          </button>

                          <button
                            type="button"
                            className="free-seat-btn"
                            onClick={() => onFreeSeat(guest.guest_id, table.table_id)}
                            title={`Free Seat — mark ${guest.name} as left`}
                            aria-label={`Free seat for ${guest.name} at ${table.table_id}`}
                          >
                            ×
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Line 2: Compact subtle pills for why seated here */}
                    <div className="guest-row__line2">
                      {whyTags.map((tag, idx) => (
                        <span key={`${guest.guest_id}-why-${idx}`} className="why-tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}
