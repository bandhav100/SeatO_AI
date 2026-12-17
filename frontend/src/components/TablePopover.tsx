import type { Guest, Table } from '../types/contract';

interface TablePopoverProps {
  table: Table | null;
  guests: Guest[];
  isPinned: boolean;
  onClose: () => void;
  onToggleLock: (guestId: string, tableId: string) => void;
}

const ZONE_LABELS: Record<Table['zone'], string> = {
  warm: 'Warm Zone',
  neutral: 'Neutral Zone',
  draught: 'Draught Zone',
};

export function TablePopover({
  table,
  guests,
  isPinned,
  onClose,
  onToggleLock,
}: TablePopoverProps) {
  if (!table) return null;

  const wheelchairUsed = guests.filter((g) => g.wheelchair).length;
  const lockedCount = guests.filter((g) => g.locked_table_id === table.id).length;

  return (
    <aside
      className={`table-popover ${isPinned ? 'is-pinned' : 'is-preview'}`}
      aria-label={`${table.label} details`}
    >
      <div className="table-popover__header">
        <div>
          <div className="table-popover__title-row">
            <h2 className="table-popover__title">{table.label}</h2>
            <span className={`zone-chip zone-chip--${table.zone}`}>
              {ZONE_LABELS[table.zone]}
            </span>
            {!table.is_base && (
              <span className="added-chip">Added Capacity</span>
            )}
          </div>
          <div className="table-popover__meta">
            <span>
              Seated: <strong>{guests.length}</strong> / {table.capacity}
            </span>
            <span>
              Wheelchair slots: <strong>{wheelchairUsed}</strong> / {table.wheelchair_slots}
            </span>
            <span>
              Locked seats: <strong>{lockedCount}</strong>
            </span>
          </div>
        </div>
        {isPinned && (
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Close table details"
          >
            ✕
          </button>
        )}
      </div>

      <div className="table-popover__body">
        {guests.length === 0 ? (
          <p className="table-popover__empty">No guests currently assigned to this table.</p>
        ) : (
          <ul className="guest-list">
            {guests.map((guest) => {
              const isLockedHere = guest.locked_table_id === table.id;
              return (
                <li key={guest.id} className="guest-row">
                  <div className="guest-row__top">
                    <div className="guest-row__identity">
                      <span className="guest-row__name">{guest.name}</span>
                      <span className={`side-pill side-pill--${guest.side}`}>
                        {guest.side}
                      </span>
                      {guest.is_new_rsvp && <span className="rsvp-pill">+RSVP</span>}
                    </div>
                    {isPinned && (
                      <button
                        type="button"
                        className={`lock-btn ${isLockedHere ? 'is-locked' : ''}`}
                        onClick={() => onToggleLock(guest.id, table.id)}
                        title={isLockedHere ? 'Unlock seat' : 'Lock guest to this table'}
                      >
                        {isLockedHere ? '📌 Locked' : 'Pin'}
                      </button>
                    )}
                  </div>

                  <div className="guest-row__attrs">
                    <span className="attr-muted">{guest.family_group}</span>
                    {guest.wheelchair && <span className="attr-badge">♿ Wheelchair</span>}
                    {guest.is_elder && <span className="attr-badge">★ Elder</span>}
                    {guest.avoid_draught && <span className="attr-badge">Avoid Draught</span>}
                    {guest.prefer_warm && <span className="attr-badge">Prefer Warm</span>}
                    {guest.keep_apart_ids.length > 0 && (
                      <span className="attr-badge attr-badge--warn">
                        Keep Apart ({guest.keep_apart_ids.length})
                      </span>
                    )}
                  </div>

                  {guest.why_seated_here.length > 0 && (
                    <div className="why-tags">
                      {guest.why_seated_here.map((tag, idx) => (
                        <span key={`${guest.id}-why-${idx}`} className="why-tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
