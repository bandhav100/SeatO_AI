"""Pytest suite for solver/solver.py (CP-SAT solve, stability, Stage 1/2 diagnosis, relax)."""

from __future__ import annotations

from diff import audit_hard_constraints, compute_moved_guests
from models import SolverConfig, relax_expand_wheelchair_key, relax_keep_apart_key
from seed_wedding import (
    build_base_guests,
    build_base_tables,
    build_chaos_rsvp_delta,
    build_impossible_case_delta,
    build_impossible_wheelchair_delta,
)
from solver import diagnose_conflicts, precheck_constraints, solve_seating, suggest_relaxation


def test_base_400_guest_solve_feasible_and_zero_violations() -> None:
    tables = build_base_tables()
    guests = build_base_guests()

    result = solve_seating(tables, guests, config=SolverConfig(time_limit_s=8.0))
    assert result.status in ("OPTIMAL", "FEASIBLE")
    assert len(result.assignments) == 400
    assert result.hard_violations == []
    assert audit_hard_constraints(tables, guests, result.assignments) == []


def test_chaos_rsvp_stability_beats_naive_resolve() -> None:
    base_tables = build_base_tables()
    base_guests = build_base_guests()
    initial = solve_seating(base_tables, base_guests, config=SolverConfig(time_limit_s=8.0))
    assert initial.status in ("OPTIMAL", "FEASIBLE")

    chaos = build_chaos_rsvp_delta()
    all_tables = base_tables + chaos.tables
    all_guests = base_guests + chaos.guests

    stable = solve_seating(
        all_tables,
        all_guests,
        previous_assignments=initial.assignments,
        config=SolverConfig(w_stay=100, time_limit_s=8.0),
    )
    naive = solve_seating(
        all_tables,
        all_guests,
        previous_assignments=initial.assignments,
        config=SolverConfig(w_stay=0, time_limit_s=8.0),
    )

    assert stable.status in ("OPTIMAL", "FEASIBLE")
    assert naive.status in ("OPTIMAL", "FEASIBLE")
    assert stable.hard_violations == []
    assert naive.hard_violations == []

    stable_moved = compute_moved_guests(
        all_tables, all_guests, initial.assignments, stable.assignments
    )
    naive_moved = compute_moved_guests(
        all_tables, all_guests, initial.assignments, naive.assignments
    )
    assert len(stable_moved) <= len(naive_moved)


def test_impossible_case_triggers_stage2_mus_and_relaxation() -> None:
    base_tables = build_base_tables()
    base_guests = build_base_guests()
    imp = build_impossible_case_delta()

    tables = base_tables + imp.tables
    guests = base_guests + imp.guests

    # Passes Stage 1 arithmetic precheck
    assert precheck_constraints(tables, guests) == []

    # Fails CP-SAT with INFEASIBLE
    failed = solve_seating(tables, guests, config=SolverConfig(time_limit_s=5.0))
    assert failed.status == "INFEASIBLE"

    # Stage 2 MUS diagnoses the keep-apart + locked-table deadlock
    conflicts = diagnose_conflicts(tables, guests)
    assert conflicts
    expected_rule = relax_keep_apart_key("G407", "G408")
    assert any(c.rule_key == expected_rule for c in conflicts)

    # Ranked relaxation suggests and verifies relax_keep_apart:G407_G408
    suggestion = suggest_relaxation(tables, guests, conflicts)
    assert suggestion is not None
    assert suggestion.rule_key == expected_rule

    # Re-solving with the suggested relaxation succeeds with 0 hard violations
    recovered = solve_seating(
        tables,
        guests,
        relaxed_rules=[suggestion.rule_key],
        config=SolverConfig(time_limit_s=8.0),
    )
    assert recovered.status in ("OPTIMAL", "FEASIBLE")
    assert recovered.hard_violations == []


def test_impossible_wheelchair_triggers_stage1_precheck_and_relaxation() -> None:
    base_tables = build_base_tables()
    base_guests = build_base_guests()
    chaos = build_chaos_rsvp_delta()
    imp_wc = build_impossible_wheelchair_delta()

    tables = base_tables + chaos.tables
    guests = base_guests + chaos.guests + imp_wc.guests

    # Caught immediately by Stage 1 arithmetic precheck (< 10 ms)
    conflicts = precheck_constraints(tables, guests)
    assert any(c.code == "WHEELCHAIR_OVERLOAD" for c in conflicts)

    # Ranked relaxation proposes expanding Table 41 wheelchair slots and verifies feasibility
    suggestion = suggest_relaxation(tables, guests, conflicts)
    assert suggestion is not None
    assert suggestion.rule_key == relax_expand_wheelchair_key("T41")
