import type {
  ConflictDetail,
  DemoScenario,
  StepExecutionState,
} from '../types/contract';

interface ControlPanelProps {
  activeScenario: DemoScenario;
  isSolving: boolean;
  isDrawerOpen: boolean;
  execution: StepExecutionState;
  conflict: ConflictDetail | null;
  errorMessage: string | null;
  onSolveInitial: () => void;
  onRsvpChaos: () => void;
  onForceImpossible: () => void;
  onApplyRelaxation: (relaxationId: string) => void;
  onToggleDrawer: () => void;
  onResetDemo: () => void;
}

export function ControlPanel({
  activeScenario,
  isSolving,
  isDrawerOpen,
  execution,
  conflict,
  errorMessage,
  onSolveInitial,
  onRsvpChaos,
  onForceImpossible,
  onApplyRelaxation,
  onToggleDrawer,
  onResetDemo,
}: ControlPanelProps) {
  return (
    <section className="control-panel" aria-label="Demo Controls and Step Execution">
      <div className="control-panel__bar">
        <div className="control-panel__actions">
          <button
            type="button"
            className={`btn ${activeScenario === 'initial' ? 'btn--primary' : 'btn--secondary'}`}
            onClick={onSolveInitial}
            disabled={isSolving}
          >
            Solve Initial Plan
          </button>

          <button
            type="button"
            className={`btn ${activeScenario === 'rsvp_chaos' ? 'btn--amber' : 'btn--secondary'}`}
            onClick={onRsvpChaos}
            disabled={isSolving}
          >
            Last-Minute RSVP Chaos (+6 &amp; Table 41)
          </button>

          <button
            type="button"
            className={`btn ${activeScenario === 'impossible' ? 'btn--danger' : 'btn--secondary'}`}
            onClick={onForceImpossible}
            disabled={isSolving}
          >
            Force Impossible Constraint
          </button>

          <button
            type="button"
            className={`btn ${isDrawerOpen ? 'btn--primary' : 'btn--outline'}`}
            onClick={onToggleDrawer}
          >
            {isDrawerOpen ? 'Close Rule Drawer' : '+ Add Guest / Rules'}
          </button>

          <button
            type="button"
            className="btn btn--ghost"
            onClick={onResetDemo}
            disabled={isSolving}
          >
            Reset Demo
          </button>
        </div>

        {/* Live Step Functions Step Pill */}
        <div
          className={`step-pill step-pill--${execution.status.toLowerCase()}`}
          title={execution.execution_arn ?? 'Step Functions workflow status'}
          role="status"
        >
          <span className="step-pill__dot" aria-hidden="true" />
          <span className="step-pill__label">Step Functions:</span>
          <strong className="step-pill__step">{execution.current_step}</strong>
        </div>
      </div>

      {/* Conflict Banner + Apply Suggested Relaxation */}
      {conflict && (
        <div className="conflict-banner" role="alert">
          <div className="conflict-banner__content">
            <div className="conflict-banner__badge">INFEASIBLE CONFLICT</div>
            <div className="conflict-banner__text">
              <p className="conflict-banner__message">{conflict.message}</p>
              <p className="conflict-banner__suggestion">
                Suggested Relaxation: <strong>{conflict.suggested_relaxation.label}</strong> —{' '}
                {conflict.suggested_relaxation.description}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn--emerald"
            onClick={() => onApplyRelaxation(conflict.suggested_relaxation.id)}
            disabled={isSolving}
          >
            Apply Suggested Relaxation
          </button>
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
