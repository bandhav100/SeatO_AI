import type { SolveMode, StepExecutionState } from '../types/contract';

interface ControlPanelProps {
  activeMode: SolveMode | null;
  isSolving: boolean;
  isDrawerOpen: boolean;
  execution: StepExecutionState;
  errorMessage: string | null;
  onSolveInitial: () => void;
  onRsvpChaos: () => void;
  onForceImpossible: () => void;
  onToggleDrawer: () => void;
  onResetDemo: () => void;
}

export function ControlPanel({
  activeMode,
  isSolving,
  isDrawerOpen,
  execution,
  errorMessage,
  onSolveInitial,
  onRsvpChaos,
  onForceImpossible,
  onToggleDrawer,
  onResetDemo,
}: ControlPanelProps) {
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

      {errorMessage && (
        <div className="error-banner" role="alert">
          <strong>Request Error:</strong> {errorMessage}
        </div>
      )}
    </section>
  );
}
