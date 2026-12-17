"""Measured benchmark comparing naive fresh re-solve vs. stability-aware re-solve.

Also supports exporting real measured OR-Tools outputs as shared/mock_*.json
fixtures for Member C (frontend development on USE_MOCK=true).
"""

from __future__ import annotations

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path

from diff import audit_hard_constraints, compute_moved_guests, compute_plan_metrics
from models import MetaActive, NaiveComparison, PlanSnapshot, SolverConfig
from seed_wedding import (
    EVENT_ID,
    build_base_guests,
    build_base_tables,
    build_chaos_rsvp_delta,
    build_impossible_case_delta,
)
from solver import diagnose_conflicts, solve_seating, suggest_relaxation


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def run_benchmark(*, export_mocks_dir: Path | None = None, time_limit_s: float = 8.0) -> None:
    """Run initial, chaos_rsvp (stable vs. naive), and impossible_case solves."""
    base_tables = build_base_tables(EVENT_ID)
    base_guests = build_base_guests(EVENT_ID)
    chaos = build_chaos_rsvp_delta(EVENT_ID)
    impossible = build_impossible_case_delta(EVENT_ID)

    # 1. Base 400-guest initial layout
    initial_res = solve_seating(
        base_tables,
        base_guests,
        config=SolverConfig(w_stay=0, time_limit_s=time_limit_s),
    )
    initial_violations = audit_hard_constraints(base_tables, base_guests, initial_res.assignments)
    initial_metrics = compute_plan_metrics(base_tables, base_guests, initial_res.assignments)

    # 2. Chaos RSVP: stability-aware (w_stay=100) vs. naive fresh (w_stay=0)
    chaos_tables = base_tables + chaos.tables
    chaos_guests = base_guests + chaos.guests

    stable_res = solve_seating(
        chaos_tables,
        chaos_guests,
        previous_assignments=initial_res.assignments,
        config=SolverConfig(w_stay=100, time_limit_s=time_limit_s),
    )
    stable_violations = audit_hard_constraints(chaos_tables, chaos_guests, stable_res.assignments)
    stable_metrics = compute_plan_metrics(chaos_tables, chaos_guests, stable_res.assignments)
    stable_moved = compute_moved_guests(
        chaos_tables, chaos_guests, initial_res.assignments, stable_res.assignments
    )

    naive_res = solve_seating(
        chaos_tables,
        chaos_guests,
        previous_assignments=initial_res.assignments,
        config=SolverConfig(w_stay=0, time_limit_s=time_limit_s),
    )
    naive_violations = audit_hard_constraints(chaos_tables, chaos_guests, naive_res.assignments)
    naive_metrics = compute_plan_metrics(chaos_tables, chaos_guests, naive_res.assignments)
    naive_moved = compute_moved_guests(
        chaos_tables, chaos_guests, initial_res.assignments, naive_res.assignments
    )

    print("\n## Measured Solver Benchmark (400 Base Guests -> +6 Chaos RSVP + Table 41)\n")
    print(
        "| Scenario | Status | Solve (ms) | Hard Violations | "
        "Moved Guests | Family Splits | Warm % |"
    )
    print("| --- | --- | ---: | ---: | ---: | ---: | ---: |")
    print(
        f"| Initial (400 guests / 40 tables) | {initial_res.status} | {initial_res.solve_ms} | "
        f"{len(initial_violations)} | 0 | {initial_metrics.family_splits} | "
        f"{initial_metrics.warm_seat_pct:.1f}% |"
    )
    print(
        f"| Chaos RSVP — Naive (`w_stay=0`) | {naive_res.status} | {naive_res.solve_ms} | "
        f"{len(naive_violations)} | {len(naive_moved)} | {naive_metrics.family_splits} | "
        f"{naive_metrics.warm_seat_pct:.1f}% |"
    )
    print(
        f"| Chaos RSVP — Stability (`w_stay=100`) | {stable_res.status} | {stable_res.solve_ms} | "
        f"{len(stable_violations)} | {len(stable_moved)} | {stable_metrics.family_splits} | "
        f"{stable_metrics.warm_seat_pct:.1f}% |"
    )

    if export_mocks_dir is None:
        return

    export_mocks_dir.mkdir(parents=True, exist_ok=True)
    now_iso = _utc_now_iso()

    # Export mock_initial_plan.json (StateResponse shape)
    initial_plan = PlanSnapshot(
        event_id=EVENT_ID,
        plan_id="PLAN#INITIAL#mock001",
        parent_plan_id=None,
        execution_arn="arn:aws:states:ap-south-1:000000000000:execution:shaadi:mock-initial",
        status=initial_res.status,
        mode="initial",
        solve_ms=initial_res.solve_ms,
        hard_violations=len(initial_violations),
        family_splits=initial_metrics.family_splits,
        warm_seat_pct=initial_metrics.warm_seat_pct,
        moved_count=0,
        assignments=initial_res.assignments,
        created_at=now_iso,
    )
    initial_payload = {
        "tables": [t.to_dict() for t in base_tables],
        "guests": [g.to_dict() for g in base_guests],
        "active_plan": initial_plan.to_dict(),
        "meta": MetaActive(
            event_id=EVENT_ID,
            active_plan_id=initial_plan.plan_id,
            state_version=1,
            relaxed_rules=[],
            active_execution_arn=None,
            updated_at=now_iso,
        ).to_dict(),
    }
    (export_mocks_dir / "mock_initial_plan.json").write_text(
        json.dumps(initial_payload, indent=2), encoding="utf-8"
    )

    # Export mock_diff_plan.json (StateResponse shape after chaos_rsvp)
    diff_plan = PlanSnapshot(
        event_id=EVENT_ID,
        plan_id="PLAN#RSVP#mock002",
        parent_plan_id=initial_plan.plan_id,
        execution_arn="arn:aws:states:ap-south-1:000000000000:execution:shaadi:mock-rsvp",
        status=stable_res.status,
        mode="rsvp",
        solve_ms=stable_res.solve_ms,
        hard_violations=len(stable_violations),
        family_splits=stable_metrics.family_splits,
        warm_seat_pct=stable_metrics.warm_seat_pct,
        moved_count=len(stable_moved),
        naive_comparison=NaiveComparison(
            naive_moved_count=len(naive_moved),
            naive_solve_ms=naive_res.solve_ms,
            naive_hard_violations=len(naive_violations),
        ),
        assignments=stable_res.assignments,
        moved=stable_moved,
        created_at=now_iso,
    )
    diff_payload = {
        "tables": [t.to_dict() for t in chaos_tables],
        "guests": [g.to_dict() for g in chaos_guests],
        "active_plan": diff_plan.to_dict(),
        "meta": MetaActive(
            event_id=EVENT_ID,
            active_plan_id=diff_plan.plan_id,
            state_version=2,
            relaxed_rules=[],
            active_execution_arn=None,
            updated_at=now_iso,
        ).to_dict(),
    }
    (export_mocks_dir / "mock_diff_plan.json").write_text(
        json.dumps(diff_payload, indent=2), encoding="utf-8"
    )

    # Export mock_conflict.json (INFEASIBLE + MUS conflicts + suggested_relaxation)
    imp_tables = base_tables + impossible.tables
    imp_guests = base_guests + impossible.guests
    conflicts = diagnose_conflicts(imp_tables, imp_guests)
    suggestion = suggest_relaxation(imp_tables, imp_guests, conflicts)
    conflict_plan = PlanSnapshot(
        event_id=EVENT_ID,
        plan_id="PLAN#IMPOSSIBLE#mock003",
        parent_plan_id=diff_plan.plan_id,
        execution_arn="arn:aws:states:ap-south-1:000000000000:execution:shaadi:mock-impossible",
        status="INFEASIBLE",
        mode="impossible",
        solve_ms=0,
        hard_violations=len(conflicts),
        family_splits=0,
        warm_seat_pct=0.0,
        moved_count=0,
        conflicts=conflicts,
        suggested_relaxation=suggestion,
        created_at=now_iso,
    )
    (export_mocks_dir / "mock_conflict.json").write_text(
        json.dumps(conflict_plan.to_dict(), indent=2), encoding="utf-8"
    )
    print(f"\nExported 3 mock JSON files to {export_mocks_dir.resolve()}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Shaadi Seating Solver benchmark.")
    parser.add_argument(
        "--export-mocks",
        type=Path,
        default=None,
        help="Optional directory (e.g. ../shared) to write mock_*.json fixtures",
    )
    parser.add_argument("--time-limit", type=float, default=8.0, help="CP-SAT time limit (s)")
    args = parser.parse_args()
    run_benchmark(export_mocks_dir=args.export_mocks, time_limit_s=args.time_limit)


if __name__ == "__main__":
    main()
