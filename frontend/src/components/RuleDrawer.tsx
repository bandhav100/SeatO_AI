import { useState, type FormEvent } from 'react';
import { parseNaturalLanguageRule } from '../api/client';
import type {
  FamilySide,
  Guest,
  ManualRuleToggles,
  NewGuestInput,
  ParsedConstraintsPreview,
  Table,
} from '../types/contract';

interface RuleDrawerProps {
  isOpen: boolean;
  useMock: boolean;
  demoMode: boolean;
  tables: Table[];
  guests: Guest[];
  assignments: Record<string, string>;
  ruleToggles: ManualRuleToggles;
  relaxedRules: string[];
  isSolving: boolean;
  onClose: () => void;
  onAddGuest: (guest: NewGuestInput) => void;
  onToggleRule: (key: keyof ManualRuleToggles) => void;
  onReSolveWithRules: () => void;
}

export function RuleDrawer({
  isOpen,
  useMock,
  demoMode,
  tables,
  guests,
  assignments,
  ruleToggles,
  relaxedRules,
  isSolving,
  onClose,
  onAddGuest,
  onToggleRule,
  onReSolveWithRules,
}: RuleDrawerProps) {
  const [name, setName] = useState('');
  const [side, setSide] = useState<FamilySide>('bride');
  const [familyName, setFamilyName] = useState('');
  const [wheelchair, setWheelchair] = useState(false);
  const [isElder, setIsElder] = useState(false);
  const [avoidDraught, setAvoidDraught] = useState(false);
  const [preferWarm, setPreferWarm] = useState(false);
  const [lockedTableId, setLockedTableId] = useState<string>('');
  const [keepApartId, setKeepApartId] = useState<string>('');

  const [nlText, setNlText] = useState('');
  const [nlResult, setNlResult] = useState<ParsedConstraintsPreview | null>(null);
  const [nlLoading, setNlLoading] = useState(false);
  const [nlError, setNlError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    onAddGuest({
      name: trimmed,
      side,
      family_name: familyName.trim() || trimmed.split(' ').slice(-1)[0] || 'Guest',
      locked_table_id: lockedTableId || null,
      keep_apart_ids: keepApartId ? [keepApartId] : [],
      wheelchair,
      is_elder: isElder,
      avoid_draught: avoidDraught,
      prefer_warm: preferWarm,
    });

    setName('');
    setFamilyName('');
    setWheelchair(false);
    setIsElder(false);
    setAvoidDraught(false);
    setPreferWarm(false);
    setLockedTableId('');
    setKeepApartId('');
  };

  const handleParseNl = async () => {
    if (!useMock) return;
    const trimmed = nlText.trim();
    if (!trimmed) return;
    setNlLoading(true);
    setNlError(null);
    try {
      const parsed = await parseNaturalLanguageRule(trimmed);
      setNlResult(parsed);
    } catch (err) {
      setNlError(err instanceof Error ? err.message : 'Failed to parse rule');
    } finally {
      setNlLoading(false);
    }
  };

  return (
    <aside className="rule-drawer" aria-label="Add Guest Drawer">
      <div className="rule-drawer__header">
        <div>
          <h2 className="rule-drawer__title">
            {useMock ? 'Add Guest & Rules' : 'Add Late RSVP Guest'}
          </h2>
          <p className="rule-drawer__subtitle">
            {useMock
              ? 'Assigns G901+ guest ID and runs stability-aware solve'
              : demoMode
                ? 'Assigns G901+ guest ID and triggers live Step Functions re-solve'
                : 'Add a late-arriving guest and re-optimize'}
          </p>
        </div>
        <button
          type="button"
          className="icon-close-btn"
          onClick={onClose}
          aria-label="Close drawer"
        >
          ×
        </button>
      </div>

      <div className="rule-drawer__content">
        <section className="drawer-section">
          <h3 className="drawer-section__heading">New Guest Details</h3>
          <form className="drawer-form" onSubmit={handleAddSubmit}>
            <label className="field-label">
              Full Name
              <input
                type="text"
                className="field-input"
                placeholder="e.g. Chacha Ramesh Patel"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>

            <div className="field-row">
              <label className="field-label">
                Side
                <select
                  className="field-input"
                  value={side}
                  onChange={(e) => setSide(e.target.value as FamilySide)}
                >
                  <option value="bride">Bride</option>
                  <option value="groom">Groom</option>
                  <option value="mutual">Mutual</option>
                </select>
              </label>

              <label className="field-label">
                Family Name
                <input
                  type="text"
                  className="field-input"
                  placeholder="Optional"
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                />
              </label>
            </div>

            <div className="field-row">
              <label className="field-label">
                Lock Table
                <select
                  className="field-input"
                  value={lockedTableId}
                  onChange={(e) => setLockedTableId(e.target.value)}
                >
                  <option value="">Auto-assign</option>
                  {tables.map((t) => (
                    <option key={t.table_id} value={t.table_id}>
                      {t.table_id} · {t.zone}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-label">
                Keep Apart From
                <select
                  className="field-input"
                  value={keepApartId}
                  onChange={(e) => setKeepApartId(e.target.value)}
                >
                  <option value="">None</option>
                  {guests.map((g) => (
                    <option key={g.guest_id} value={g.guest_id}>
                      {g.guest_id} {g.name} ({assignments[g.guest_id] ?? 'Unseated'})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="checkbox-grid">
              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={wheelchair}
                  onChange={(e) => setWheelchair(e.target.checked)}
                />
                Wheelchair
              </label>
              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={isElder}
                  onChange={(e) => setIsElder(e.target.checked)}
                />
                Elder
              </label>
              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={avoidDraught}
                  onChange={(e) => setAvoidDraught(e.target.checked)}
                />
                Avoid Draught
              </label>
              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={preferWarm}
                  onChange={(e) => setPreferWarm(e.target.checked)}
                />
                Prefer Warm
              </label>
            </div>

            <button type="submit" className="btn btn--emerald btn--full" disabled={isSolving}>
              + Add Guest &amp; Re-Solve
            </button>
          </form>
        </section>

        {/* Unbacked rule toggles & NL parser strictly hidden in live mode */}
        {(useMock || relaxedRules.length > 0) && (
          <section className="drawer-section">
            {useMock && (
              <>
                <h3 className="drawer-section__heading">Solver Constraint Toggles</h3>
                <div className="toggle-list">
                  {(
                    [
                      ['enforce_keep_apart', 'Enforce Keep-Apart Pairs (Hard)'],
                      ['enforce_wheelchair_slots', 'Enforce Table Wheelchair Slots'],
                      ['enforce_elder_no_draught', 'Keep Elders Out of Draught Zone'],
                      ['prefer_warm_for_elders', 'Prefer Warm Zone for Elders'],
                      ['stability_penalty_enabled', 'Stability Penalty (Minimize Moves)'],
                    ] as Array<[keyof ManualRuleToggles, string]>
                  ).map(([key, label]) => (
                    <label key={key} className="toggle-row">
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={ruleToggles[key]}
                        onChange={() => onToggleRule(key)}
                      />
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn--secondary btn--full"
                  onClick={onReSolveWithRules}
                  disabled={isSolving}
                >
                  Re-Solve with Updated Rules
                </button>
              </>
            )}

            {relaxedRules.length > 0 && (
              <div className="relaxed-rules-box">
                <span className="relaxed-rules-box__title">Active Relaxations:</span>
                <div className="relaxed-rules-box__chips">
                  {relaxedRules.map((rule) => (
                    <code key={rule} className="relaxed-rule-chip">
                      {rule}
                    </code>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {useMock && (
          <section className="drawer-section">
            <div className="drawer-section__header-row">
              <h3 className="drawer-section__heading">Bedrock NL Rule Preview</h3>
              <span className="optional-tag">Mock</span>
            </div>
            <textarea
              className="field-textarea"
              rows={2}
              placeholder='e.g. "Keep elder guests in Warm Zone away from Garden Door"'
              value={nlText}
              onChange={(e) => setNlText(e.target.value)}
            />
            <button
              type="button"
              className="btn btn--outline btn--full"
              onClick={handleParseNl}
              disabled={nlLoading || !nlText.trim()}
            >
              {nlLoading ? 'Parsing Rule…' : 'Preview Natural Language Rule'}
            </button>

            {nlError && <p className="nl-error">{nlError}</p>}

            {nlResult && (
              <div className="nl-preview">
                <div className="nl-preview__meta">
                  <span>
                    {nlResult.requires_approval ? 'Requires Organizer Approval' : 'Approved'}
                  </span>
                  <span>{nlResult.proposed_updates.length} update(s)</span>
                </div>
                <p className="nl-preview__summary">{nlResult.raw_text}</p>
                <code className="nl-preview__json">
                  {JSON.stringify(nlResult.proposed_updates)}
                </code>
                {nlResult.warnings.length > 0 && (
                  <p className="nl-preview__warning">{nlResult.warnings[0]}</p>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}
