import type { PlanSnapshot, SolveMode, StepExecutionState } from '../types/contract';
import { formatSolveTime } from './KpiBar';

interface ControlPanelProps {
  plan: PlanSnapshot | null;
  tableCount: number;
  confirmedGuests: number;
  activeMode: SolveMode | null;
  isSolving: boolean;
  execution: StepExecutionState;
  diagnoseRan: boolean;
  relaxedRules: string[];
  errorMessage: string | null;
  demoMode: boolean;
  onSolveInitial: () => void;
  onRsvpChaos: () => void;
  onForceImpossible: () => void;
}

function GridSeatingIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="5.5" cy="5.5" r="2.2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12.5" cy="5.5" r="2.2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="5.5" cy="12.5" r="2.2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12.5" cy="12.5" r="2.2" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function UserPlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="7.2" cy="5.6" r="2.6" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M2.8 14.4C3.3 11.9 5.1 10.6 7.2 10.6C9.3 10.6 11.1 11.9 11.6 14.4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M13.8 6.5V10.5M11.8 8.5H15.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ShieldAlertIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M9 2.3L14.6 4.7V8.7C14.6 12.1 12.2 14.9 9 15.8C5.8 14.9 3.4 12.1 3.4 8.7V4.7L9 2.3Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M9 6.3V9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="9" cy="11.8" r="0.85" fill="currentColor" />
    </svg>
  );
}

function StepCheckIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path
        d="M3 7.2L5.7 9.9L11 4.4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M6 3.5L10.5 8L6 12.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PipelineCheckIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path
        d="M2.5 6.2L5 8.7L9.5 3.6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type PipelineStageId = 'validate' | 'solve' | 'diagnose' | 'diff';
type PipelineStageStatus = 'idle' | 'active' | 'done' | 'skipped' | 'diag-active' | 'diag-done';

function resolvePipelineStageIndex(currentState: string): number {
  const s = currentState.toLowerCase();
  if (
    s.includes('validate') ||
    s.includes('precheck') ||
    s.includes('addtable') ||
    s.includes('persistrelax') ||
    s.includes('reset') ||
    s === 'starting...' ||
    s === 'starting'
  ) {
    return 0;
  }
  if (s.includes('diagnose')) {
    return 2;
  }
  if (
    s.includes('diff') ||
    s.includes('audit') ||
    s.includes('loadinitial') ||
    s.includes('relaxationapplied') ||
    s.includes('initialplanready') ||
    s.includes('markjobcompleted')
  ) {
    return 3;
  }
  if (s.includes('solve') || s.includes('feasibility') || s.includes('baseline')) {
    return 1;
  }
  return -1;
}

function buildNarrativeText(
  plan: PlanSnapshot | null,
  tableCount: number,
  confirmedGuests: number,
  isSolving: boolean,
  execution: StepExecutionState,
  relaxedRules: string[],
  demoMode: boolean
): string {
  if (isSolving) {
    return demoMode
      ? `AWS Step Functions executing ${execution.current_state} — running CP-SAT constraint solver…`
      : 'Updating seating...';
  }

  if (!plan) {
    return demoMode
      ? `${tableCount || 40} tables and ${confirmedGuests} confirmed guests ready. Run Step 1 to optimize initial seating.`
      : `${tableCount || 40} tables and ${confirmedGuests} confirmed guests ready. Click Re-Optimize Seating to optimize seating.`;
  }

  if (plan.status === 'INFEASIBLE' || plan.status === 'UNKNOWN') {
    const conflictCount = plan.conflicts.length;
    return `Conflict diagnosed (${conflictCount} rule clash${conflictCount === 1 ? '' : 'es'}): OR-Tools MUS isolated the minimal unsatisfiable set — click Relax Rule to resolve.`;
  }

  const movedCount = plan.moved_count ?? plan.moved.length;
  const formattedTime = formatSolveTime(plan.solve_ms);

  if (plan.mode === 'relax') {
    const relaxedLabel =
      relaxedRules.length > 0 ? relaxedRules[relaxedRules.length - 1] : 'selected constraint';
    return `Relaxed "${relaxedLabel}" and re-solved ${confirmedGuests} guests across ${tableCount} tables in ${formattedTime} with ${plan.hard_violations} hard violations.`;
  }

  if (plan.mode === 'rsvp') {
    const comp = plan.naive_comparison;
    if (comp && comp.naive_moved_count > 0) {
      const reductionPct = Math.max(
        0,
        ((comp.naive_moved_count - movedCount) / comp.naive_moved_count) * 100
      ).toFixed(1);
      return `Added overflow bay and seated ${confirmedGuests} guests moving only ${movedCount} guest${movedCount === 1 ? '' : 's'} — ${reductionPct}% fewer disruptions than a naïve reshuffle (${comp.naive_moved_count}).`;
    }
    return `Re-solved late RSVPs across ${tableCount} tables in ${formattedTime} — only ${movedCount} guest${movedCount === 1 ? '' : 's'} relocated (${plan.hard_violations} hard violations).`;
  }

  const seatedCount = Object.keys(plan.assignments).length || confirmedGuests;
  return `Seated ${seatedCount} confirmed guests across ${tableCount} tables in ${formattedTime} with ${plan.hard_violations} hard violations (${plan.warm_seat_pct.toFixed(1)}% warm-zone match).`;
}

export function ControlPanel({
  plan,
  tableCount,
  confirmedGuests,
  activeMode,
  isSolving,
  execution,
  diagnoseRan,
  relaxedRules,
  errorMessage,
  demoMode,
  onSolveInitial,
  onRsvpChaos,
  onForceImpossible,
}: ControlPanelProps) {
  const step1Done =
    plan !== null &&
    (activeMode === 'rsvp' || activeMode === 'impossible' || activeMode === 'relax');
  const step2Done =
    plan !== null && (activeMode === 'impossible' || activeMode === 'relax');
  const step3Resolved =
    plan !== null && activeMode === 'relax' && plan.status !== 'INFEASIBLE' && plan.status !== 'UNKNOWN';

  const step1Active = activeMode === 'initial';
  const step2Active = activeMode === 'rsvp';
  const step3Active = activeMode === 'impossible' || activeMode === 'relax';
  const isConflictState = plan?.status === 'INFEASIBLE' || plan?.status === 'UNKNOWN';

  const narrative = buildNarrativeText(
    plan,
    tableCount,
    confirmedGuests,
    isSolving,
    execution,
    relaxedRules,
    demoMode
  );

  // Compute ASL pipeline trace stage states
  const currentStageIdx = isSolving ? resolvePipelineStageIndex(execution.current_state) : -1;
  const hasCompletedRun = !isSolving && (plan !== null || execution.status === 'SUCCEEDED');
  const isInfeasibleResult =
    diagnoseRan || plan?.status === 'INFEASIBLE' || plan?.status === 'UNKNOWN';

  const stages: Array<{ id: PipelineStageId; label: string; asl: string; status: PipelineStageStatus }> =
    [
      {
        id: 'validate',
        label: 'Validate',
        asl: 'ValidateConstraints',
        status: isSolving
          ? currentStageIdx === 0
            ? 'active'
            : currentStageIdx > 0
              ? 'done'
              : 'idle'
          : hasCompletedRun
            ? 'done'
            : 'idle',
      },
      {
        id: 'solve',
        label: 'Solve',
        asl: 'SolveSeating',
        status: isSolving
          ? currentStageIdx === 1
            ? 'active'
            : currentStageIdx > 1
              ? 'done'
              : 'idle'
          : hasCompletedRun
            ? 'done'
            : 'idle',
      },
      {
        id: 'diagnose',
        label: 'Diagnose & Relax',
        asl: 'DiagnoseAndRelax',
        status: isSolving
          ? currentStageIdx === 2 || diagnoseRan
            ? currentStageIdx === 2
              ? 'diag-active'
              : 'diag-done'
            : 'skipped'
          : hasCompletedRun
            ? isInfeasibleResult
              ? 'diag-done'
              : 'skipped'
            : 'idle',
      },
      {
        id: 'diff',
        label: 'Compute Diff',
        asl: 'ComputeDiffAndSave',
        status: isSolving
          ? currentStageIdx === 3 && !diagnoseRan
            ? 'active'
            : diagnoseRan
              ? 'skipped'
              : 'idle'
          : hasCompletedRun
            ? isInfeasibleResult
              ? 'skipped'
              : 'done'
            : 'idle',
      },
    ];

  return (
    <section
      className={`workflow-bar ${demoMode ? '' : 'workflow-bar--planner'}`}
      aria-label={demoMode ? 'Guided Seating Workflow and Pipeline Trace' : 'Seating Planner Controls'}
    >
      {demoMode ? (
        <>
          {/* Centered 3-Step Horizontal Stepper with Top-Edge Floating Pill */}
          <div className="stepper-row">
            <div className="stepper-track" role="group" aria-label="3-Step Guided Seating Workflow">
              <button
                type="button"
                className={`step-card ${step1Active ? 'is-active' : ''} ${
                  step1Done ? 'is-done' : ''
                }`}
                onClick={onSolveInitial}
                disabled={isSolving}
              >
                {step1Active && (
                  <span className="step-floating-pill step-floating-pill--amber">
                    CURRENT STEP
                  </span>
                )}
                <span className="step-card__icon">
                  {step1Done ? <StepCheckIcon /> : <GridSeatingIcon />}
                </span>
                <span className="step-card__body">
                  <span className="step-card__title">1. Initial Seating (400 Guests)</span>
                  <span className="step-card__meta">Baseline CP-SAT solve</span>
                </span>
              </button>

              <span className="stepper-arrow" aria-hidden="true">
                <ChevronRightIcon />
              </span>

              <button
                type="button"
                className={`step-card ${step2Active ? 'is-active' : ''} ${
                  step2Done ? 'is-done' : ''
                }`}
                onClick={onRsvpChaos}
                disabled={isSolving}
              >
                {step2Active && (
                  <span className="step-floating-pill step-floating-pill--amber">
                    CURRENT STEP
                  </span>
                )}
                <span className="step-card__icon">
                  {step2Done ? <StepCheckIcon /> : <UserPlusIcon />}
                </span>
                <span className="step-card__body">
                  <span className="step-card__title">2. Late RSVPs (+6 Guests)</span>
                  <span className="step-card__meta">Overflow Table 41 · Minimal Moves</span>
                </span>
              </button>

              <span className="stepper-arrow" aria-hidden="true">
                <ChevronRightIcon />
              </span>

              <button
                type="button"
                className={`step-card step-card--conflict ${
                  step3Active ? (isConflictState ? 'is-conflict' : 'is-relaxed') : ''
                }`}
                onClick={onForceImpossible}
                disabled={isSolving}
              >
                {step3Active && (
                  <span
                    className={`step-floating-pill ${
                      isConflictState ? 'step-floating-pill--crimson' : 'step-floating-pill--emerald'
                    }`}
                  >
                    {isConflictState ? 'CURRENT STEP' : 'RESOLVED'}
                  </span>
                )}
                <span className="step-card__icon">
                  {step3Resolved ? <StepCheckIcon /> : <ShieldAlertIcon />}
                </span>
                <span className="step-card__body">
                  <span className="step-card__title">3. Break a Rule (Conflict AI)</span>
                  <span className="step-card__meta">MUS Diagnosis · 1-Click Relax</span>
                </span>
              </button>
            </div>
          </div>

          {/* Warm-Cream Summary Callout Strip above Horizontal Dot/Check Pipeline */}
          <div className="workflow-summary-stack">
            <div
              className={`narrative-callout ${isConflictState ? 'is-conflict' : ''}`}
            >
              <span className="narrative-callout__dot" aria-hidden="true" />
              <p className="narrative-banner">{narrative}</p>
            </div>

            <div className="pipeline-trace" aria-label="AWS Step Functions ASL Pipeline Trace">
              {stages.map((stage, idx) => {
                const isDoneStage = stage.status === 'done' || stage.status === 'diag-done';
                return (
                  <span key={stage.id} className="pipeline-trace__item">
                    {idx > 0 && (
                      <span className="pipeline-trace__sep" aria-hidden="true">
                        <ChevronRightIcon />
                      </span>
                    )}
                    <span
                      className={`pipeline-node pipeline-node--${stage.status}`}
                      title={`ASL State: ${stage.asl}`}
                    >
                      {isDoneStage ? (
                        <span className="pipeline-node__check" aria-hidden="true">
                          <PipelineCheckIcon />
                        </span>
                      ) : (
                        <span className="pipeline-node__dot" aria-hidden="true" />
                      )}
                      <span>{stage.label}</span>
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <div className="planner-toolbar">
          <button
            type="button"
            className="btn-reoptimize"
            onClick={onSolveInitial}
            disabled={isSolving}
          >
            <GridSeatingIcon />
            <span>Re-Optimize Seating</span>
          </button>

          <p
            className={`narrative-banner ${isConflictState ? 'is-conflict' : ''}`}
          >
            {narrative}
          </p>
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
