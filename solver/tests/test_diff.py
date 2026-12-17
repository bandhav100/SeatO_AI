"""Pure-Python unit tests for solver/diff.py (auditor, metrics, and moved[] reasons)."""

from __future__ import annotations

from diff import (
    audit_hard_constraints,
    compute_moved_guests,
    compute_plan_metrics,
    deduplicated_keep_apart_pairs,
)
from models import (
    RELAX_ALLOW_DRAUGHT_NON_ELDERS,
    Guest,
    Table,
    relax_expand_wheelchair_key,
    relax_keep_apart_key,
)


def _sample_tables() -> list[Table]:
    return [
        Table("shaadi-2026", "T01", "Table 1 (Warm)", 2, 1, "warm", 100.0, 100.0, True),
        Table("shaadi-2026", "T02", "Table 2 (Draught)", 2, 0, "draught", 200.0, 100.0, True),
    ]


def _sample_guests() -> list[Guest]:
    return [
        Guest(
            event_id="shaadi-2026",
            guest_id="G01",
            name="Asha Sharma",
            family_id="F01",
            family_name="Sharma",
            side="bride",
            is_elder=True,
            wheelchair=True,
            avoid_draught=True,
            prefer_warm=True,
            locked_table_id="T01",
        ),
        Guest(
            event_id="shaadi-2026",
            guest_id="G02",
            name="Rohan Sharma",
            family_id="F01",
            family_name="Sharma",
            side="bride",
            is_elder=False,
            wheelchair=False,
            avoid_draught=True,
            prefer_warm=True,
            keep_apart_ids=["G03"],
        ),
        Guest(
            event_id="shaadi-2026",
            guest_id="G03",
            name="Vikram Verma",
            family_id="F02",
            family_name="Verma",
            side="groom",
            keep_apart_ids=["G02"],
        ),
    ]


def test_audit_passes_valid_assignment() -> None:
    tables = _sample_tables()
    guests = _sample_guests()
    assignments = {"G01": "T01", "G02": "T01", "G03": "T02"}
    assert audit_hard_constraints(tables, guests, assignments) == []


def test_audit_catches_all_hard_violations() -> None:
    tables = _sample_tables()
    guests = _sample_guests()
    # G01 violates locked_table + wheelchair + draught; G02 & G03 violate keep_apart + capacity
    assignments = {"G01": "T02", "G02": "T02", "G03": "T02"}
    violations = audit_hard_constraints(tables, guests, assignments)
    joined = "\n".join(violations)
    assert "Capacity overflow" in joined
    assert "Wheelchair overflow" in joined
    assert "Draught violation" in joined
    assert "Locked table violation" in joined
    assert "Keep-apart violation" in joined


def test_audit_honors_relaxation_rules() -> None:
    tables = _sample_tables()
    guests = _sample_guests()
    # Non-elder G02 on draught T02 + G02/G03 keep-apart relaxed
    assignments = {"G01": "T01", "G02": "T02", "G03": "T02"}
    relaxed = [
        RELAX_ALLOW_DRAUGHT_NON_ELDERS,
        relax_keep_apart_key("G03", "G02"),
    ]
    assert audit_hard_constraints(tables, guests, assignments, relaxed) == []

    # Wheelchair expansion allows 2 wheelchair guests on T01
    guests[1].wheelchair = True
    assignments_wc = {"G01": "T01", "G02": "T01", "G03": "T02"}
    assert len(audit_hard_constraints(tables, guests, assignments_wc)) == 1
    assert (
        audit_hard_constraints(
            tables,
            guests,
            assignments_wc,
            [relax_expand_wheelchair_key("T01")],
        )
        == []
    )


def test_metrics_and_deduplicated_pairs() -> None:
    tables = _sample_tables()
    guests = _sample_guests()
    assert deduplicated_keep_apart_pairs(guests) == [("G02", "G03")]

    metrics = compute_plan_metrics(tables, guests, {"G01": "T01", "G02": "T02", "G03": "T01"})
    assert metrics.family_splits == 1  # F01 split across T01 and T02
    assert metrics.warm_seat_pct == 50.0  # 1 of 2 prefer_warm guests at T01


def test_moved_guests_deterministic_and_unique() -> None:
    tables = _sample_tables()
    guests = _sample_guests()
    prev = {"G01": "T01", "G02": "T02", "G03": "T01"}
    curr = {"G01": "T01", "G02": "T01", "G03": "T02"}

    moved = compute_moved_guests(tables, guests, prev, curr)
    assert [m.guest_id for m in moved] == ["G02", "G03"]
    assert moved[0].from_table == "T02" and moved[0].to_table == "T01"
    assert moved[0].reason == "draught_protection"
    assert moved[1].from_table == "T01" and moved[1].to_table == "T02"
    assert moved[1].reason == "keep_apart_resolution"
