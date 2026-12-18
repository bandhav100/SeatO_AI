import { useEffect, useMemo, useRef, useState } from 'react';
import type { Guest, SolveMode, StepExecutionState } from '../types/contract';

interface ControlPanelProps {
  activeMode: SolveMode | null;
  isSolving: boolean;
  isDrawerOpen: boolean;
  execution: StepExecutionState;
  errorMessage: string | null;
  guests: Guest[];
  assignments: Record<string, string>;
  onSolveInitial: () => void;
  onRsvpChaos: () => void;
  onForceImpossible: () => void;
  onToggleDrawer: () => void;
  onResetDemo: () => void;
  onSelectGuest: (guestId: string, tableId: string) => void;
}

function SearchIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.8" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.7 10.7L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function ControlPanel({
  activeMode,
  isSolving,
  isDrawerOpen,
  execution,
  errorMessage,
  guests,
  assignments,
  onSolveInitial,
  onRsvpChaos,
  onForceImpossible,
  onToggleDrawer,
  onResetDemo,
  onSelectGuest,
}: ControlPanelProps) {
  const [query, setQuery] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const trimmedQuery = query.trim();

  const matches = useMemo(() => {
    if (!trimmedQuery) return [];
    const q = trimmedQuery.toLowerCase();

    return guests
      .filter((guest) => {
        const tableId = assignments[guest.guest_id] ?? '';
        return (
          guest.name.toLowerCase().includes(q) ||
          guest.family_name.toLowerCase().includes(q) ||
          guest.guest_id.toLowerCase().includes(q) ||
          tableId.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aSeated = a.rsvp_status === 'confirmed' && Boolean(assignments[a.guest_id]);
        const bSeated = b.rsvp_status === 'confirmed' && Boolean(assignments[b.guest_id]);
        if (aSeated !== bSeated) return aSeated ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 8);
  }, [guests, assignments, trimmedQuery]);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const isEditable =
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          Boolean(target?.isContentEditable);

        if (!isEditable) {
          e.preventDefault();
          searchInputRef.current?.focus();
          setIsDropdownOpen(true);
        }
        return;
      }

      if (e.key === 'Escape') {
        if (isDropdownOpen || document.activeElement === searchInputRef.current) {
          setIsDropdownOpen(false);
          searchInputRef.current?.blur();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isDropdownOpen]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectResult = (guest: Guest) => {
    const tableId = assignments[guest.guest_id];
    if (!tableId || guest.rsvp_status !== 'confirmed') return;

    setIsDropdownOpen(false);
    setQuery('');
    searchInputRef.current?.blur();
    onSelectGuest(guest.guest_id, tableId);
  };

  const showDropdown = isDropdownOpen && trimmedQuery.length > 0;

  return (
    <section className="control-panel" aria-label="Demo Controls and Step Execution">
      <div className="control-panel__bar">
        <div className="control-panel__primary" role="group" aria-label="Primary solver scenarios">
          <button
            type="button"
            className={`btn btn--action ${activeMode === 'initial' ? 'btn--primary' : 'btn--primary-idle'}`}
            onClick={onSolveInitial}
            disabled={isSolving}
          >
            Solve Initial Plan
          </button>

          <button
            type="button"
            className={`btn btn--action ${activeMode === 'rsvp' ? 'btn--amber' : 'btn--amber-idle'}`}
            onClick={onRsvpChaos}
            disabled={isSolving}
            title="Last-Minute RSVP Chaos (+6 guests & Table 41)"
          >
            RSVP Chaos
          </button>

          <button
            type="button"
            className={`btn btn--action ${activeMode === 'impossible' ? 'btn--danger' : 'btn--danger-idle'}`}
            onClick={onForceImpossible}
            disabled={isSolving}
            title="Force Impossible Constraint"
          >
            Force Impossible
          </button>
        </div>

        <div className="guest-search" ref={searchContainerRef}>
          <div className="guest-search__input-wrap">
            <span className="guest-search__icon" aria-hidden="true">
              <SearchIcon />
            </span>
            <input
              ref={searchInputRef}
              type="search"
              className="guest-search__input"
              placeholder="Search guest, family, or table..."
              aria-label="Search guest, family, or table"
              aria-expanded={showDropdown}
              aria-autocomplete="list"
              value={query}
              onFocus={() => setIsDropdownOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setIsDropdownOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsDropdownOpen(false);
                  searchInputRef.current?.blur();
                } else if (e.key === 'ArrowDown' && matches.length > 0) {
                  e.preventDefault();
                  setIsDropdownOpen(true);
                  setActiveIndex((prev) => (prev + 1) % matches.length);
                } else if (e.key === 'ArrowUp' && matches.length > 0) {
                  e.preventDefault();
                  setIsDropdownOpen(true);
                  setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length);
                } else if (e.key === 'Enter' && showDropdown && matches[activeIndex]) {
                  e.preventDefault();
                  handleSelectResult(matches[activeIndex]);
                }
              }}
            />
            {query ? (
              <button
                type="button"
                className="guest-search__clear"
                aria-label="Clear guest search"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
              >
                ×
              </button>
            ) : (
              <kbd className="guest-search__kbd" aria-hidden="true">
                /
              </kbd>
            )}
          </div>

          {showDropdown && (
            <div className="guest-search__dropdown" role="listbox" aria-label="Matching guests">
              {matches.length === 0 ? (
                <div className="guest-search__empty">
                  No guests matching “{trimmedQuery}”
                </div>
              ) : (
                matches.map((guest, idx) => {
                  const tableId = assignments[guest.guest_id] ?? null;
                  const isSeated = guest.rsvp_status === 'confirmed' && Boolean(tableId);
                  const isLocked = Boolean(guest.locked_table_id);

                  return (
                    <button
                      key={guest.guest_id}
                      type="button"
                      role="option"
                      aria-selected={idx === activeIndex}
                      disabled={!isSeated}
                      className={`guest-search__item ${idx === activeIndex ? 'is-active' : ''} ${!isSeated ? 'is-unseated' : ''}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelectResult(guest)}
                    >
                      <div className="guest-search__item-main">
                        <span className="guest-search__name">{guest.name}</span>
                        <span className="guest-search__family">{guest.family_name}</span>
                        <span className={`side-pill side-pill--${guest.side}`}>
                          {guest.side}
                        </span>
                      </div>

                      <div className="guest-search__item-meta">
                        {guest.is_elder && (
                          <span className="search-tag search-tag--elder">Elder</span>
                        )}
                        {guest.wheelchair && (
                          <span className="search-tag search-tag--wc">Wheelchair</span>
                        )}
                        {isLocked && (
                          <span className="search-tag search-tag--locked">Locked</span>
                        )}
                        <span
                          className={`guest-search__table-badge ${!isSeated ? 'is-unseated' : ''}`}
                        >
                          {isSeated ? tableId : guest.rsvp_status === 'cancelled' ? 'Left' : 'Unseated'}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div className="control-panel__secondary">
          <button
            type="button"
            className={`btn ${isDrawerOpen ? 'btn--soft-active' : 'btn--soft'}`}
            onClick={onToggleDrawer}
          >
            {isDrawerOpen ? 'Close Rules' : '+ Add Guest / Rules'}
          </button>

          <button
            type="button"
            className="btn btn--ghost"
            onClick={onResetDemo}
            disabled={isSolving}
          >
            Reset Demo
          </button>

          {/* Live Step Functions Status Pill */}
          <div
            className={`step-pill step-pill--${execution.status.toLowerCase()}`}
            title={execution.execution_arn ?? 'Step Functions workflow status'}
            role="status"
          >
            <span className="step-pill__dot" aria-hidden="true" />
            <span className="step-pill__label">SFN ({execution.status}):</span>
            <strong className="step-pill__step">{execution.current_state}</strong>
          </div>
        </div>
      </div>

      {errorMessage && (
        <div className="error-banner" role="alert">
          <strong>Request Error:</strong> {errorMessage}
        </div>
      )}
    </section>
  );
}
