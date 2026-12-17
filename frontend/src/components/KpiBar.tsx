import type { PlanSnapshot, Status } from '../types/contract';

interface KpiBarProps {
  plan: PlanSnapshot;
  useMock: boolean;
  apiUrl: string | null;
  isSolving: boolean;
}

const STATUS_CLASS: Record<Status, string> = {
  OPTIMAL: 'kpi-status--optimal',
  FEASIBLE: 'kpi-status--feasible',
  INFEASIBLE: 'kpi-status--infeasible',
  UNKNOWN: 'kpi-status--unknown',
};

export function KpiBar({ plan, useMock, apiUrl, isSolving }: KpiBarProps) {
  const movedCount = plan.moved.length;
  const totalGuests = plan.total_guests || plan.guests.length;
  const comparison = plan.naive_comparison;

  return (
    <header className="kpi-bar" aria-label="Plan Metrics">
      <div className="kpi-brand">
        <div className="kpi-brand__title-row">
          <span className="kpi-brand__dot" aria-hidden="true" />
          <h1 className="kpi-brand__title">Shaadi Seating Solver</h1>
          <span
            className={`mode-pill ${useMock ? 'mode-pill--mock' : 'mode-pill--live'}`}
            title={apiUrl ? `API: ${apiUrl}` : 'Using local mock snapshots'}
          >
            {useMock ? 'MOCK MODE' : 'LIVE API'}
          </span>
        </div>
        <p className="kpi-brand__subtitle">
          Stability-aware wedding seating optimizer · {plan.tables.length} tables
        </p>
      </div>

      <div className="kpi-metrics">
        <div className="kpi-card">
          <span className="kpi-card__label">Status</span>
          <span className={`kpi-status ${STATUS_CLASS[plan.status]}`}>
            {isSolving ? 'SOLVING…' : plan.status}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-card__label">Solve Time</span>
          <span className="kpi-card__value">{plan.solve_ms} ms</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-card__label">Audited Hard Violations</span>
          <span
            className={`kpi-card__value ${
              plan.hard_violations > 0 ? 'text-danger' : 'text-success'
            }`}
          >
            {plan.hard_violations}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-card__label">Moved Guests</span>
          <span className="kpi-card__value">
            Moved: {movedCount} / {totalGuests}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-card__label">Family Splits</span>
          <span className="kpi-card__value">{plan.family_splits}</span>
        </div>

        <div className="kpi-comparison-pill" title={comparison?.note ?? 'Stability comparison'}>
          <span className="kpi-comparison-pill__label">Naive vs. Stability-Aware</span>
          {comparison ? (
            <span className="kpi-comparison-pill__values">
              <span className="pill-naive">{comparison.naive_moved_count} moved</span>
              <span aria-hidden="true">→</span>
              <span className="pill-stable">{comparison.stability_moved_count} moved</span>
            </span>
          ) : (
            <span className="kpi-comparison-pill__values">Baseline run</span>
          )}
        </div>
      </div>
    </header>
  );
}
