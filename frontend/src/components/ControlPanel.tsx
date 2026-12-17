import type {
  ConflictItem,
  PlanStatus,
  RelaxationSuggestion,
  SolveMode,
  StepExecutionState,
} from '../types/contract';

interface ControlPanelProps {
  activeMode: SolveMode | null;
  planStatus: PlanStatus;
  isSolving: boolean;
  isDrawerOpen: boolean;
  execution: StepExecutionState;
  conflicts: ConflictItem[];
  suggestedRelaxation: RelaxationSuggestion | null;
  errorMessage: string | null;
  onSolveInitial: () => void;
  onRsvpChaos: () => void;
  onForceImpossible: () => void;
  onApplyRelaxation: (ruleKey: string) => void;
  onToggleDrawer: () => void;
  onResetDemo: () => void;
}

export function ControlPanel({
  activeMode,
  planStatus,
  isSolving,
  isDrawerOpen,
  execution,
  conflicts,
  suggestedRelaxation,
  errorMessage,
  onSolveInitial,
  onRsvpChaos,
  onForceImpossible,
  onApplyRelaxation,
  onToggleDrawer,
  onResetDemo,
}: ControlPanelProps) {
  const showConflictBanner =
    planStatus === 'INFEASIBLE' ||
    planStatus === 'UNKNOWN' ||
    conflicts.length > 0;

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

      {/* Conflict Banner + Apply Suggested Relaxation when INFEASIBLE / UNKNOWN */}
      {showConflictBanner && (
        <div className="conflict-banner" role="alert">
          <div className="conflict-banner__content">
            <div className="conflict-banner__badge">{planStatus} CONFLICT</div>
            <div className="conflict-banner__text">
              {conflicts.length > 0 ? (
                <ul className="conflict-list">
                  {conflicts.map((item, idx) => (
                    <li key={`${item.code}-${idx}`} className="conflict-list__item">
                      <span className="conflict-code">{item.code}</span>
                      <span>{item.label}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="conflict-banner__message">
                  Solver returned {planStatus} with no feasible seating assignment.
                </p>
              )}

              {suggestedRelaxation && (
                <p className="conflict-banner__suggestion">
                  Suggested Relaxation: <strong>{suggestedRelaxation.label}</strong> (
                  <code>{suggestedRelaxation.rule_key}</code>) —{' '}
                  {suggestedRelaxation.impact_summary}
                </p>
              )}
            </div>
          </div>

          {suggestedRelaxation && (
            <button
              type="button"
              className="btn btn--emerald"
              onClick={() => onApplyRelaxation(suggestedRelaxation.rule_key)}
              disabled={isSolving}
            >
              Apply Suggested Relaxation
            </button>
          )}
        </div>
      )}

      {errorMessage && (
        <div className="error-banner" role="alert">
          <strong>Request Error:</strong> {errorMessage}
        </div>
      )}
    </section>
  );
}
