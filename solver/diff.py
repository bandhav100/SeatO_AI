"""Independent pure-Python hard-constraint auditor, plan metrics, and diff calculator.

This module intentionally has zero OR-Tools dependencies so it acts as an independent
verification layer for every seating plan produced by solver.py.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from models import (
    RELAX_ALLOW_DRAUGHT_NON_ELDERS,
    RELAX_EXPAND_WHEELCHAIR_PREFIX,
    Guest,
    MovedGuest,
    MovedReason,
    Table,
    relax_keep_apart_key,
)


@dataclass(frozen=True, slots=True)
class PlanMetrics:
    """Computed quality metrics for a seating assignment."""

    family_splits: int
    warm_seat_pct: float


def effective_wheelchair_slots(table: Table, relaxed_rules: frozenset[str]) -> int:
    """Return effective wheelchair slots for a table after applying active relaxations."""
    bonus = 1 if f"{RELAX_EXPAND_WHEELCHAIR_PREFIX}{table.table_id}" in relaxed_rules else 0
    return table.wheelchair_slots + bonus


def effective_avoid_draught(guest: Guest, relaxed_rules: frozenset[str]) -> bool:
    """Return whether draught protection is enforced for a guest."""
    if not guest.avoid_draught:
        return False
    return guest.is_elder or RELAX_ALLOW_DRAUGHT_NON_ELDERS not in relaxed_rules


def deduplicated_keep_apart_pairs(
    guests: Iterable[Guest],
    relaxed_rules: frozenset[str] = frozenset(),
) -> list[tuple[str, str]]:
    """Return sorted, deduplicated active keep-apart pairs among confirmed guests."""
    confirmed_ids = {g.guest_id for g in guests if g.rsvp_status == "confirmed"}
    pairs: set[tuple[str, str]] = set()
    for guest in guests:
        if guest.rsvp_status != "confirmed":
            continue
        for rival_id in guest.keep_apart_ids:
            if rival_id not in confirmed_ids or rival_id == guest.guest_id:
                continue
            u, v = sorted((guest.guest_id, rival_id))
            if relax_keep_apart_key(u, v) in relaxed_rules:
                continue
            pairs.add((u, v))
    return sorted(pairs)


def audit_hard_constraints(
    tables: list[Table],
    guests: list[Guest],
    assignments: Mapping[str, str],
    relaxed_rules: Iterable[str] | None = None,
) -> list[str]:
    """Independently verify all 6 hard constraints and return any violation messages."""
    active_relaxations = frozenset(relaxed_rules or ())
    table_by_id = {t.table_id: t for t in tables}
    confirmed_guests = [g for g in guests if g.rsvp_status == "confirmed"]
    guest_by_id = {g.guest_id: g for g in confirmed_guests}
    violations: list[str] = []

    seat_counts: dict[str, int] = defaultdict(int)
    wc_counts: dict[str, int] = defaultdict(int)

    # 1. Unique valid seat, draught protection, and locked table pinning
    for guest in confirmed_guests:
        assigned_table_id = assignments.get(guest.guest_id)
        if assigned_table_id is None:
            violations.append(f"Unassigned confirmed guest: {guest.guest_id}")
            continue
        table = table_by_id.get(assigned_table_id)
        if table is None:
            violations.append(
                f"Guest {guest.guest_id} assigned to unknown table {assigned_table_id}"
            )
            continue

        seat_counts[assigned_table_id] += 1
        if guest.wheelchair:
            wc_counts[assigned_table_id] += 1

        if effective_avoid_draught(guest, active_relaxations) and table.zone == "draught":
            violations.append(
                f"Draught violation: {guest.guest_id} placed at draught table {assigned_table_id}"
            )

        if guest.locked_table_id is not None and assigned_table_id != guest.locked_table_id:
            violations.append(
                f"Locked table violation: {guest.guest_id} pinned to {guest.locked_table_id} "
                f"but seated at {assigned_table_id}"
            )

    # 2. Seat capacity & wheelchair slot limits
    for table in tables:
        used_seats = seat_counts.get(table.table_id, 0)
        if used_seats > table.capacity:
            violations.append(
                f"Capacity overflow at {table.table_id}: {used_seats} > {table.capacity}"
            )
        max_wc = effective_wheelchair_slots(table, active_relaxations)
        used_wc = wc_counts.get(table.table_id, 0)
        if used_wc > max_wc:
            violations.append(
                f"Wheelchair overflow at {table.table_id}: {used_wc} > {max_wc}"
            )

    # 3. Deduplicated keep-apart pairs
    for u, v in deduplicated_keep_apart_pairs(confirmed_guests, active_relaxations):
        if u in assignments and v in assignments and assignments[u] == assignments[v]:
            violations.append(
                f"Keep-apart violation: {u} ({guest_by_id[u].name}) and "
                f"{v} ({guest_by_id[v].name}) both at {assignments[u]}"
            )

    return violations


def compute_plan_metrics(
    tables: list[Table],
    guests: list[Guest],
    assignments: Mapping[str, str],
) -> PlanMetrics:
    """Compute family_splits and warm_seat_pct for a seating assignment."""
    table_by_id = {t.table_id: t for t in tables}
    confirmed_guests = [g for g in guests if g.rsvp_status == "confirmed"]

    family_tables: dict[str, set[str]] = defaultdict(set)
    prefer_warm_total = 0
    prefer_warm_satisfied = 0

    for guest in confirmed_guests:
        table_id = assignments.get(guest.guest_id)
        if table_id is None:
            continue
        family_tables[guest.family_id].add(table_id)
        if guest.prefer_warm:
            prefer_warm_total += 1
            table = table_by_id.get(table_id)
            if table is not None and table.zone == "warm":
                prefer_warm_satisfied += 1

    family_splits = sum(max(0, len(t_ids) - 1) for t_ids in family_tables.values())
    warm_seat_pct = (
        100.0
        if prefer_warm_total == 0
        else round((prefer_warm_satisfied / prefer_warm_total) * 100.0, 1)
    )
    return PlanMetrics(family_splits=family_splits, warm_seat_pct=warm_seat_pct)


def compute_moved_guests(
    tables: list[Table],
    guests: list[Guest],
    previous_assignments: Mapping[str, str] | None,
    new_assignments: Mapping[str, str],
    *,
    include_new_guests: bool = False,
) -> list[MovedGuest]:
    """Return deterministic moved[] records with reasons, counting each guest at most once."""
    if previous_assignments is None:
        return []

    table_by_id = {t.table_id: t for t in tables}
    confirmed_guests = sorted(
        (g for g in guests if g.rsvp_status == "confirmed"),
        key=lambda g: g.guest_id,
    )

    # Precompute incoming wheelchair guests per table and family counts per table
    incoming_wc_tables: set[str] = set()
    new_table_occupants: dict[str, set[str]] = defaultdict(set)
    prev_family_counts: dict[tuple[str, str], int] = defaultdict(int)
    new_family_counts: dict[tuple[str, str], int] = defaultdict(int)

    for guest in confirmed_guests:
        prev_t = previous_assignments.get(guest.guest_id)
        new_t = new_assignments.get(guest.guest_id)
        if prev_t is not None:
            prev_family_counts[(guest.family_id, prev_t)] += 1
        if new_t is not None:
            new_table_occupants[new_t].add(guest.guest_id)
            new_family_counts[(guest.family_id, new_t)] += 1
            if guest.wheelchair and prev_t != new_t:
                incoming_wc_tables.add(new_t)

    # Build symmetric rival map for reason attribution
    rivals_by_guest: dict[str, set[str]] = defaultdict(set)
    for guest in confirmed_guests:
        for rival_id in guest.keep_apart_ids:
            rivals_by_guest[guest.guest_id].add(rival_id)
            rivals_by_guest[rival_id].add(guest.guest_id)

    moved: list[MovedGuest] = []
    for guest in confirmed_guests:
        new_t = new_assignments.get(guest.guest_id)
        if new_t is None:
            continue
        prev_t = previous_assignments.get(guest.guest_id)
        if prev_t is None:
            if include_new_guests:
                moved.append(
                    MovedGuest(
                        guest_id=guest.guest_id,
                        name=guest.name,
                        from_table=None,
                        to_table=new_t,
                        reason="new_guest",
                    )
                )
            continue
        if prev_t == new_t:
            continue

        reason = _classify_move_reason(
            guest=guest,
            old_table=table_by_id.get(prev_t),
            old_table_id=prev_t,
            new_table_id=new_t,
            incoming_wc_tables=incoming_wc_tables,
            new_table_occupants=new_table_occupants,
            rivals_by_guest=rivals_by_guest,
            prev_family_counts=prev_family_counts,
            new_family_counts=new_family_counts,
        )
        moved.append(
            MovedGuest(
                guest_id=guest.guest_id,
                name=guest.name,
                from_table=prev_t,
                to_table=new_t,
                reason=reason,
            )
        )

    return moved


def _classify_move_reason(
    *,
    guest: Guest,
    old_table: Table | None,
    old_table_id: str,
    new_table_id: str,
    incoming_wc_tables: set[str],
    new_table_occupants: Mapping[str, set[str]],
    rivals_by_guest: Mapping[str, set[str]],
    prev_family_counts: Mapping[tuple[str, str], int],
    new_family_counts: Mapping[tuple[str, str], int],
) -> MovedReason:
    if guest.locked_table_id == new_table_id:
        return "locked_table"
    if guest.wheelchair or old_table_id in incoming_wc_tables:
        return "wheelchair_rebalance"
    if guest.avoid_draught and old_table is not None and old_table.zone == "draught":
        return "draught_protection"
    old_occupants = new_table_occupants.get(old_table_id, set())
    if rivals_by_guest.get(guest.guest_id, set()) & old_occupants:
        return "keep_apart_resolution"
    if new_family_counts.get((guest.family_id, new_table_id), 0) > prev_family_counts.get(
        (guest.family_id, old_table_id), 0
    ):
        return "family_grouping"
    return "capacity_rebalance"
