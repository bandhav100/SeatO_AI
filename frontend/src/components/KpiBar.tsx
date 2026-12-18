import type { Guest, PlanSnapshot, PlanStatus } from '../types/contract';

interface KpiBarProps {
  plan: PlanSnapshot | null;
  tableCount: number;
  guests: Guest[];
  useMock: boolean;
  apiUrl: string | null;
  isSolving: boolean;
}

const STATUS_CLASS: Record<PlanStatus, string> = {
  OPTIMAL: 'kpi-status--optimal',
  FEASIBLE: 'kpi-status--feasible',
  INFEASIBLE: 'kpi-status--infeasible',
  UNKNOWN: 'kpi-status--unknown',
};

export function KpiBar({
  plan,
  tableCount,
  guests,
  useMock,
  apiUrl,
  isSolving,
}: KpiBarProps) {
  const status: PlanStatus = plan?.status ?? 'UNKNOWN';
  const solveMs = plan?.solve_ms ?? 0;
  const hardViolations = plan?.hard_violations ?? 0;
  const movedCount = plan?.moved_count ?? plan?.moved.length ?? 0;
  const familySplits = plan?.family_splits ?? 0;
  const confirmedGuests = guests.filter((g) => g.rsvp_status === 'confirmed').length;
  const comparison = plan?.naive_comparison ?? null;

  return (
    <header className="kpi-bar" aria-label="Plan Metrics">
      <div className="kpi-brand">
        <div className="kpi-brand__title-row">
          <span className="kpi-brand__dot" aria-hidden="true" />
          <h1 className="kpi-brand__title">SeatO AI — Shaadi Seating Solver</h1>
          <span
            className={`mode-pill ${useMock ? 'mode-pill--mock' : 'mode-pill--live'}`}
            title={apiUrl ? `API: ${apiUrl}` : 'Using local mock snapshots'}
          >
            {useMock ? 'MOCK MODE' : 'LIVE API'}
          </span>
        </div>
        <p className="kpi-brand__subtitle">
          Stability-aware seating optimizer · {tableCount} tables · {confirmedGuests} guests
        </p>
      </div>

      <div className="kpi-metrics">
        <div className="kpi-card">
          <span className="kpi-card__label">Status</span>
          <span className={`kpi-status ${STATUS_CLASS[status]}`}>
            {isSolving ? 'SOLVING…' : status}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-card__label">Solve Time</span>
          <span className="kpi-card__value kpi-card__value--num">
            {solveMs.toLocaleString()} <span className="kpi-unit">ms</span>
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-card__label">Hard Violations</span>
          <span
            className={`kpi-card__value kpi-card__value--num ${
              hardViolations > 0 ? 'text-danger' : 'text-success'
            }`}
          >
            {hardViolations}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-card__label">Moved</span>
          <span className="kpi-card__value kpi-card__value--num">
            {movedCount} <span className="kpi-unit">/ {confirmedGuests}</span>
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-card__label">Family Splits</span>
          <span className="kpi-card__value kpi-card__value--num">{familySplits}</span>
        </div>

        <div
          className="kpi-comparison-pill"
          title={
            comparison
              ? `Naïve: ${comparison.naive_moved_count} moved (${comparison.naive_solve_ms} ms, ${comparison.naive_hard_violations} hard violations) vs Stability-Aware: ${movedCount} moved (${solveMs} ms)`
              : 'Run RSVP Chaos to compare Naïve vs. Stability-Aware moves'
          }
        >
          <span className="kpi-comparison-pill__label">Naïve vs. Stability</span>
          {comparison ? (
            <span className="kpi-comparison-pill__values">
              <span className="pill-naive">{comparison.naive_moved_count}</span>
              <span aria-hidden="true">→</span>
              <span className="pill-stable">{movedCount} moved</span>
            </span>
          ) : (
            <span className="kpi-comparison-pill__values kpi-comparison-pill__muted">
              {status === 'INFEASIBLE' || status === 'UNKNOWN'
                ? 'No comparison'
                : 'Baseline layout'}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
