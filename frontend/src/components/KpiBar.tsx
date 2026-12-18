import type { Guest, PlanSnapshot, PlanStatus, StepExecutionState } from '../types/contract';

interface KpiBarProps {
  plan: PlanSnapshot | null;
  guests: Guest[];
  useMock: boolean;
  apiUrl: string | null;
  isSolving: boolean;
  execution: StepExecutionState;
  demoMode: boolean;
  onToggleDemoMode: () => void;
  onResetDemo: () => void;
}

const STATUS_CLASS: Record<PlanStatus, string> = {
  OPTIMAL: 'kpi-status--optimal',
  FEASIBLE: 'kpi-status--feasible',
  INFEASIBLE: 'kpi-status--infeasible',
  UNKNOWN: 'kpi-status--unknown',
};

export function formatSolveTime(solveMs: number): string {
  if (!Number.isFinite(solveMs) || solveMs < 0) return '—';
  if (solveMs < 1000) return `${Math.round(solveMs)} ms`;
  return `${(solveMs / 1000).toFixed(2)} s`;
}

function WeddingMotifIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="8"
        fill="#FFFBEB"
        stroke="#E5DDD3"
        strokeWidth="1.2"
      />
      <path
        d="M8.5 12.5L16 6.5L23.5 12.5"
        stroke="#B45309"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11 12.5V22.5M21 12.5V22.5M8.5 22.5H23.5"
        stroke="#7C2D12"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="16" cy="17.2" r="2.6" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.4" />
    </svg>
  );
}

function CheckCircleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" fill="#ECFDF5" stroke="#15803D" strokeWidth="1.3" />
      <path
        d="M5.2 8.2L7.1 10.1L11 6.1"
        stroke="#15803D"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function AlertTriangleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2L14.5 13.3H1.5L8 2Z"
        fill="#FEF2F2"
        stroke="#B91C1C"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M8 6.2V9.5" stroke="#B91C1C" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="8" cy="11.5" r="0.8" fill="#B91C1C" />
    </svg>
  );
}

function ResetIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.2 6.8A5.2 5.2 0 1 1 4.4 11.4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M2.5 3.6V7H5.9"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function KpiBar({
  plan,
  guests,
  useMock,
  apiUrl,
  isSolving,
  execution,
  demoMode,
  onToggleDemoMode,
  onResetDemo,
}: KpiBarProps) {
  const hasPlan = plan !== null;
  const status: PlanStatus = plan?.status ?? 'UNKNOWN';
  const solveMs = plan?.solve_ms ?? 0;
  const hardViolations = plan?.hard_violations ?? 0;
  const movedCount = plan?.moved_count ?? plan?.moved.length ?? 0;
  const confirmedGuests = guests.filter((g) => g.rsvp_status === 'confirmed').length;
  const assignedCount = plan ? Object.keys(plan.assignments).length : 0;

  const hasValidMovesMetric = hasPlan && confirmedGuests > 0 && assignedCount > 0;
  const stabilityPct = hasValidMovesMetric
    ? (Math.max(0, confirmedGuests - movedCount) / confirmedGuests) * 100
    : null;

  const statusText = isSolving ? 'SOLVING…' : hasPlan ? status : 'READY';
  const statusClass = isSolving
    ? 'kpi-status--solving'
    : hasPlan
      ? STATUS_CLASS[status]
      : 'kpi-status--ready';

  return (
    <header className="top-header" aria-label="Header and Plan Metrics">
      {/* Left: Wedding Motif + Serif Display Title */}
      <div className="brand-lockup">
        <WeddingMotifIcon />
        <div className="brand-lockup__text">
          <h1 className="brand-lockup__title">SeatO AI — Shaadi Seating Solver</h1>
          <p className="brand-lockup__subtitle">
            AI Wedding Seating Optimizer · AWS Winter Hacks
          </p>
        </div>
      </div>

      {/* Center: 4 Compact Live-Data KPI Pills */}
      <div className="kpi-pills" role="region" aria-label="Live Optimization KPIs">
        <div className="kpi-pill">
          <span className="kpi-pill__label">Status</span>
          <span className={`kpi-status ${statusClass}`}>{statusText}</span>
        </div>

        <div
          className="kpi-pill"
          title={hasPlan ? `${solveMs.toLocaleString()} ms` : 'Awaiting solve execution'}
        >
          <span className="kpi-pill__label">Solve Time</span>
          <span className="kpi-pill__value kpi-pill__value--num">
            {hasPlan ? formatSolveTime(solveMs) : '—'}
          </span>
        </div>

        <div className="kpi-pill">
          <span className="kpi-pill__label">Hard Violations</span>
          {!hasPlan ? (
            <span className="kpi-pill__value kpi-pill__value--num kpi-pill__muted">—</span>
          ) : hardViolations > 0 ? (
            <span className="kpi-pill__value kpi-pill__value--num kpi-pill__danger">
              <AlertTriangleIcon />
              <span>{hardViolations}</span>
            </span>
          ) : (
            <span className="kpi-pill__value kpi-pill__value--num kpi-pill__success">
              <CheckCircleIcon />
              <span>0</span>
            </span>
          )}
        </div>

        <div className="kpi-pill">
          <span className="kpi-pill__label">Moved</span>
          {!hasValidMovesMetric ? (
            <span className="kpi-pill__value kpi-pill__value--num kpi-pill__muted">—</span>
          ) : (
            <span className="kpi-pill__value kpi-pill__value--num">
              <span>
                {movedCount} / {confirmedGuests}
              </span>
              {stabilityPct !== null && (
                <span className="kpi-stability-chip">
                  {movedCount === 0 ? '100%' : `${stabilityPct.toFixed(1)}%`}
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Right: AWS Step Functions Status Pill, Reset Button, and Demo Mode Toggle */}
      <div className="header-actions">
        {demoMode && (
          <>
            <div
              className={`sfn-pill ${useMock ? 'sfn-pill--mock' : 'sfn-pill--live'} ${
                isSolving ? 'is-running' : ''
              }`}
              title={
                apiUrl
                  ? `AWS Step Functions (${execution.current_state}) · ${apiUrl}`
                  : `Mock Step Functions (${execution.current_state})`
              }
              role="status"
            >
              <span className="sfn-pill__dot" aria-hidden="true" />
              <span className="sfn-pill__text">AWS Step Functions</span>
              <span className="sfn-pill__mode">{useMock ? 'Mock' : 'Live'}</span>
            </div>

            <button
              type="button"
              className="btn-reset"
              onClick={onResetDemo}
              disabled={isSolving}
              title="Reset venue & guest cohort to base state (POST /reset)"
            >
              <ResetIcon />
              <span>Reset</span>
            </button>
          </>
        )}

        <button
          type="button"
          role="switch"
          aria-checked={demoMode}
          className={`demo-toggle ${demoMode ? 'is-on' : 'is-off'}`}
          onClick={onToggleDemoMode}
          title={
            demoMode
              ? 'Hide hackathon scenario controls'
              : 'Show hackathon scenario controls'
          }
        >
          <span className="demo-toggle__track" aria-hidden="true">
            <span className="demo-toggle__thumb" />
          </span>
          <span className="demo-toggle__label">Demo Mode</span>
        </button>
      </div>
    </header>
  );
}
