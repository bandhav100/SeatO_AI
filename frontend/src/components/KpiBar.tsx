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
    <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="royalBadgeBg" x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF7E6" />
          <stop offset="100%" stopColor="#F8DFB4" />
        </linearGradient>
        <linearGradient id="royalGoldRing" x1="6" y1="6" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D9822B" />
          <stop offset="100%" stopColor="#B46216" />
        </linearGradient>
      </defs>
      <rect
        x="1"
        y="1"
        width="34"
        height="34"
        rx="10"
        fill="url(#royalBadgeBg)"
        stroke="#D4B179"
        strokeWidth="1.4"
      />
      {/* Marigold floral petal halo */}
      <circle cx="18" cy="18" r="11.5" fill="none" stroke="rgba(217, 130, 43, 0.28)" strokeWidth="1" strokeDasharray="2 2" />
      <g fill="#D9822B" opacity="0.9">
        <ellipse cx="18" cy="8.2" rx="1.6" ry="2.7" />
        <ellipse cx="18" cy="27.8" rx="1.6" ry="2.7" />
        <ellipse cx="8.2" cy="18" rx="2.7" ry="1.6" />
        <ellipse cx="27.8" cy="18" rx="2.7" ry="1.6" />
        <ellipse cx="11.1" cy="11.1" rx="1.5" ry="2.4" transform="rotate(-45 11.1 11.1)" />
        <ellipse cx="24.9" cy="24.9" rx="1.5" ry="2.4" transform="rotate(-45 24.9 24.9)" />
        <ellipse cx="24.9" cy="11.1" rx="1.5" ry="2.4" transform="rotate(45 24.9 11.1)" />
        <ellipse cx="11.1" cy="24.9" rx="1.5" ry="2.4" transform="rotate(45 11.1 24.9)" />
      </g>
      {/* Inner crimson-gold mandap crest */}
      <circle cx="18" cy="18" r="7.2" fill="#FFFDF9" stroke="url(#royalGoldRing)" strokeWidth="1.5" />
      <path
        d="M13.5 18.8L18 14L22.5 18.8"
        stroke="#C83E63"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="18" cy="20.4" r="1.9" fill="#D9822B" />
    </svg>
  );
}

function CheckCircleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" fill="#E8F8F0" stroke="#1F9D6B" strokeWidth="1.4" />
      <path
        d="M5.2 8.2L7.1 10.1L11 6.1"
        stroke="#1F9D6B"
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
  const naiveMoved = plan?.naive_comparison?.naive_moved_count ?? null;
  const stabilityPct =
    hasValidMovesMetric && naiveMoved !== null && naiveMoved > 0
      ? Math.max(0, ((naiveMoved - movedCount) / naiveMoved) * 100)
      : null;

  const statusText = isSolving ? 'SOLVING…' : hasPlan ? status : 'READY';
  const statusClass = isSolving
    ? 'kpi-status--solving'
    : hasPlan
      ? STATUS_CLASS[status]
      : 'kpi-status--ready';

  const statusCardTone = isSolving
    ? 'kpi-pill--amber'
    : !hasPlan
      ? ''
      : status === 'OPTIMAL' || status === 'FEASIBLE'
        ? 'kpi-pill--emerald'
        : 'kpi-pill--crimson';

  const violationsCardTone = !hasPlan
    ? ''
    : hardViolations > 0
      ? 'kpi-pill--crimson'
      : 'kpi-pill--emerald';

  return (
    <header className="top-header" aria-label="Header and Plan Metrics">
      {/* Left: Royal Floral Emblem + Serif Display Title */}
      <div className="brand-lockup">
        <WeddingMotifIcon />
        <div className="brand-lockup__text">
          <h1 className="brand-lockup__title">SeatO AI — Shaadi Seating Solver</h1>
          <p className="brand-lockup__subtitle">
            AI Wedding Seating Optimizer · Royal Banquet Hall
          </p>
        </div>
      </div>

      {/* Center: 4 Compact State-Tinted Live-Data KPI Cards */}
      <div className="kpi-pills" role="region" aria-label="Live Optimization KPIs">
        <div className={`kpi-pill ${statusCardTone}`}>
          <span className="kpi-pill__label">Status</span>
          <span className={`kpi-status ${statusClass}`}>{statusText}</span>
        </div>

        <div
          className="kpi-pill kpi-pill--amber"
          title={hasPlan ? `${solveMs.toLocaleString()} ms` : 'Awaiting solve execution'}
        >
          <span className="kpi-pill__label">Solve Time</span>
          <span className="kpi-pill__value kpi-pill__value--num">
            {hasPlan ? formatSolveTime(solveMs) : '—'}
          </span>
        </div>

        <div className={`kpi-pill ${violationsCardTone}`}>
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

        <div className={`kpi-pill ${hasValidMovesMetric ? 'kpi-pill--moved' : ''}`}>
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
                  +{stabilityPct.toFixed(1)}% Stability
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
