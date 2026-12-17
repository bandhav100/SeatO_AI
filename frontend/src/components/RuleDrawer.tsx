import { useState, type FormEvent } from 'react';
import { parseNaturalLanguageRule } from '../api/client';
import type {
  FamilySide,
  Guest,
  ManualRuleToggles,
  NlRuleParseResponse,
  Table,
} from '../types/contract';

interface RuleDrawerProps {
  isOpen: boolean;
  tables: Table[];
  guests: Guest[];
  ruleToggles: ManualRuleToggles;
  isSolving: boolean;
  onClose: () => void;
  onAddGuest: (guest: Omit<Guest, 'id' | 'table_id' | 'why_seated_here'>) => void;
  onToggleRule: (key: keyof ManualRuleToggles) => void;
  onReSolveWithRules: () => void;
}

export function RuleDrawer({
  isOpen,
  tables,
  guests,
  ruleToggles,
  isSolving,
  onClose,
  onAddGuest,
  onToggleRule,
  onReSolveWithRules,
}: RuleDrawerProps) {
  const [name, setName] = useState('');
  const [side, setSide] = useState<FamilySide>('bride');
  const [familyGroup, setFamilyGroup] = useState('');
  const [wheelchair, setWheelchair] = useState(false);
  const [isElder, setIsElder] = useState(false);
  const [avoidDraught, setAvoidDraught] = useState(false);
  const [preferWarm, setPreferWarm] = useState(false);
  const [lockedTableId, setLockedTableId] = useState<string>('');
  const [keepApartId, setKeepApartId] = useState<string>('');

  const [nlText, setNlText] = useState('');
  const [nlResult, setNlResult] = useState<NlRuleParseResponse | null>(null);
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
      family_group: familyGroup.trim() || `${trimmed.split(' ').slice(-1)[0]} (${side})`,
      locked_table_id: lockedTableId || null,
      keep_apart_ids: keepApartId ? [keepApartId] : [],
      wheelchair,
      is_elder: isElder,
      avoid_draught: avoidDraught,
      prefer_warm: preferWarm,
      is_new_rsvp: true,
    });

    setName('');
    setFamilyGroup('');
    setWheelchair(false);
    setIsElder(false);
    setAvoidDraught(false);
    setPreferWarm(false);
    setLockedTableId('');
    setKeepApartId('');
  };

  const handleParseNl = async () => {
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
    <aside className="rule-drawer" aria-label="Guest and Rule Configuration Drawer">
      <div className="rule-drawer__header">
        <div>
          <h2 className="rule-drawer__title">Guest &amp; Rule Drawer</h2>
          <p className="rule-drawer__subtitle">Add late RSVPs or toggle solver constraints</p>
        </div>
        <button
          type="button"
          className="icon-close-btn"
          onClick={onClose}
          aria-label="Close drawer"
        >
          ✕
        </button>
      </div>

      <div className="rule-drawer__content">
        {/* Section 1: Add Guest */}
        <section className="drawer-section">
          <h3 className="drawer-section__heading">Add Guest</h3>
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
                Family Group
                <input
                  type="text"
                  className="field-input"
                  placeholder="Optional"
                  value={familyGroup}
                  onChange={(e) => setFamilyGroup(e.target.value)}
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
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.zone})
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
                  {guests.slice(0, 40).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.table_id ?? 'Unseated'})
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

            <button type="submit" className="btn btn--primary btn--full" disabled={isSolving}>
              + Add Guest &amp; Re-Solve
            </button>
          </form>
        </section>

        {/* Section 2: Manual Rule Toggles */}
        <section className="drawer-section">
          <h3 className="drawer-section__heading">Manual Rule Toggles</h3>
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
        </section>

        {/* Section 3: Optional Bedrock NL Rule Parser Placeholder */}
        <section className="drawer-section">
          <div className="drawer-section__header-row">
            <h3 className="drawer-section__heading">Bedrock NL Rule Parser</h3>
            <span className="optional-tag">Optional</span>
          </div>
          <textarea
            className="field-textarea"
            rows={2}
            placeholder='e.g. "Keep Auntie Meera in Warm Zone away from AC vents"'
            value={nlText}
            onChange={(e) => setNlText(e.target.value)}
          />
          <button
            type="button"
            className="btn btn--outline btn--full"
            onClick={handleParseNl}
            disabled={nlLoading || !nlText.trim()}
          >
            {nlLoading ? 'Parsing Rule…' : 'Parse Natural Language Rule'}
          </button>

          {nlError && <p className="nl-error">{nlError}</p>}

          {nlResult && (
            <div className="nl-preview">
              <div className="nl-preview__meta">
                <span>{nlResult.is_mock_placeholder ? 'Mock Parser' : 'Bedrock Claude'}</span>
                <span>Confidence: {Math.round(nlResult.confidence * 100)}%</span>
              </div>
              <p className="nl-preview__summary">{nlResult.parsed_summary}</p>
              <code className="nl-preview__json">
                {JSON.stringify(nlResult.suggested_patch)}
              </code>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
