"""OR-Tools CP-SAT seating optimizer with stability-aware re-solving and 2-stage diagnosis.

Implements:
- Stage 1 fast arithmetic precheck (< 10 ms)
- Hard-constrained CP-SAT seating optimization (OPTIMAL | FEASIBLE | INFEASIBLE | UNKNOWN)
- Stage 2 MUS conflict diagnosis using sufficient_assumptions_for_infeasibility() with
  cp_model_presolve = False (safeguard against OR-Tools Issue #5141)
- Ranked single-rule relaxation proposer with feasibility verification
"""

from __future__ import annotations

import time
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from ortools.sat.python import cp_model

from diff import (
    audit_hard_constraints,
    deduplicated_keep_apart_pairs,
    effective_avoid_draught,
    effective_wheelchair_slots,
)
from models import (
    RELAX_ALLOW_DRAUGHT_NON_ELDERS,
    ConflictItem,
    Guest,
    PlanStatus,
    RelaxationSuggestion,
    SolverConfig,
    Table,
    relax_expand_wheelchair_key,
    relax_keep_apart_key,
)


@dataclass(slots=True)
class SolveResult:
    """Raw output of a CP-SAT solve invocation."""

    status: PlanStatus
    assignments: dict[str, str] = field(default_factory=dict)
    solve_ms: int = 0
    objective_value: float | None = None
    hard_violations: list[str] = field(default_factory=list)


def _map_cp_status(cp_status: Any) -> PlanStatus:
    if cp_status == cp_model.OPTIMAL:
        return "OPTIMAL"
    if cp_status == cp_model.FEASIBLE:
        return "FEASIBLE"
    if cp_status == cp_model.INFEASIBLE:
        return "INFEASIBLE"
    return "UNKNOWN"


def precheck_constraints(
    tables: list[Table],
    guests: list[Guest],
    relaxed_rules: Iterable[str] | None = None,
) -> list[ConflictItem]:
    """Stage 1 fast arithmetic precheck (< 10 ms) for aggregate capacity overloads."""
    active_relaxations = frozenset(relaxed_rules or ())
    confirmed = [g for g in guests if g.rsvp_status == "confirmed"]
    table_by_id = {t.table_id: t for t in tables}
    conflicts: list[ConflictItem] = []

    total_seats = sum(t.capacity for t in tables)
    if len(confirmed) > total_seats:
        conflicts.append(
            ConflictItem(
                code="CAPACITY_OVERLOAD",
                label=(
                    f"Total confirmed guests ({len(confirmed)}) exceed total hall seats "
                    f"({total_seats})."
                ),
                guest_ids=[],
                table_ids=[t.table_id for t in tables],
                rule_key=None,
            )
        )

    non_draught_seats = sum(t.capacity for t in tables if t.zone != "draught")
    draught_protected = [g for g in confirmed if effective_avoid_draught(g, active_relaxations)]
    if len(draught_protected) > non_draught_seats:
        non_elder_protected = [g for g in draught_protected if not g.is_elder]
        rule_key = (
            RELAX_ALLOW_DRAUGHT_NON_ELDERS
            if non_elder_protected and RELAX_ALLOW_DRAUGHT_NON_ELDERS not in active_relaxations
            else None
        )
        conflicts.append(
            ConflictItem(
                code="DRAUGHT_OVERLOAD",
                label=(
                    f"Draught-protected guests ({len(draught_protected)}) exceed non-draught "
                    f"seats ({non_draught_seats})."
                ),
                guest_ids=[g.guest_id for g in non_elder_protected[:10]],
                table_ids=[t.table_id for t in tables if t.zone == "draught"],
                rule_key=rule_key,
            )
        )

    total_wc_slots = sum(effective_wheelchair_slots(t, active_relaxations) for t in tables)
    wc_guests = [g for g in confirmed if g.wheelchair]
    if len(wc_guests) > total_wc_slots:
        candidate_table = _pick_wheelchair_expansion_table(tables, active_relaxations)
        conflicts.append(
            ConflictItem(
                code="WHEELCHAIR_OVERLOAD",
                label=(
                    f"Wheelchair guests ({len(wc_guests)}) exceed accessible slots "
                    f"({total_wc_slots})."
                ),
                guest_ids=[g.guest_id for g in wc_guests],
                table_ids=[candidate_table.table_id] if candidate_table else [],
                rule_key=(
                    relax_expand_wheelchair_key(candidate_table.table_id)
                    if candidate_table is not None
                    else None
                ),
            )
        )

    # Per-table locked guest arithmetic checks
    locked_by_table: dict[str, list[Guest]] = defaultdict(list)
    for guest in confirmed:
        if guest.locked_table_id is None:
            continue
        if guest.locked_table_id not in table_by_id:
            conflicts.append(
                ConflictItem(
                    code="UNKNOWN_LOCKED_TABLE",
                    label=(
                        f"{guest.name} ({guest.guest_id}) is locked to missing table "
                        f"{guest.locked_table_id}."
                    ),
                    guest_ids=[guest.guest_id],
                    table_ids=[guest.locked_table_id],
                    rule_key=None,
                )
            )
            continue
        locked_by_table[guest.locked_table_id].append(guest)

    for table_id, locked_guests in locked_by_table.items():
        table = table_by_id[table_id]
        if len(locked_guests) > table.capacity:
            conflicts.append(
                ConflictItem(
                    code="LOCKED_CAPACITY_OVERLOAD",
                    label=(
                        f"{len(locked_guests)} guests locked to {table.label} "
                        f"(capacity {table.capacity})."
                    ),
                    guest_ids=[g.guest_id for g in locked_guests],
                    table_ids=[table_id],
                    rule_key=None,
                )
            )
        locked_wc = [g for g in locked_guests if g.wheelchair]
        max_wc = effective_wheelchair_slots(table, active_relaxations)
        if len(locked_wc) > max_wc:
            conflicts.append(
                ConflictItem(
                    code="LOCKED_WHEELCHAIR_OVERLOAD",
                    label=(
                        f"{len(locked_wc)} wheelchair guests locked to {table.label} "
                        f"(slots {max_wc})."
                    ),
                    guest_ids=[g.guest_id for g in locked_wc],
                    table_ids=[table_id],
                    rule_key=relax_expand_wheelchair_key(table_id),
                )
            )

    return conflicts


def _pick_wheelchair_expansion_table(
    tables: list[Table],
    active_relaxations: frozenset[str],
) -> Table | None:
    """Prefer Table 41 (overflow warm table) or the first non-draught table not yet expanded."""
    eligible = [
        t
        for t in tables
        if t.zone != "draught" and relax_expand_wheelchair_key(t.table_id) not in active_relaxations
    ]
    if not eligible:
        return None
    for table in eligible:
        if not table.is_base:
            return table
    warm_tables = [t for t in eligible if t.zone == "warm"]
    return warm_tables[0] if warm_tables else eligible[0]


def _add_initial_hints(
    model: cp_model.CpModel,
    x: list[list[Any]],
    tables: list[Table],
    confirmed: list[Guest],
    table_index: Mapping[str, int],
    active_relaxations: frozenset[str],
) -> None:
    """Seed CP-SAT with a fast greedy valid hint when no previous_assignments exist."""
    seats_left = [t.capacity for t in tables]
    wc_left = [effective_wheelchair_slots(t, active_relaxations) for t in tables]
    seated_ids: list[set[str]] = [set() for _ in tables]
    family_tables: dict[str, set[int]] = defaultdict(set)

    rivals_of: dict[str, set[str]] = defaultdict(set)
    for u_id, v_id in deduplicated_keep_apart_pairs(confirmed, active_relaxations):
        rivals_of[u_id].add(v_id)
        rivals_of[v_id].add(u_id)

    placed: set[int] = set()

    def _assign(g_i: int, t_i: int) -> None:
        guest = confirmed[g_i]
        seats_left[t_i] -= 1
        if guest.wheelchair:
            wc_left[t_i] -= 1
        seated_ids[t_i].add(guest.guest_id)
        family_tables[guest.family_id].add(t_i)
        placed.add(g_i)
        model.add_hint(x[g_i][t_i], 1)

    def _pick_table(guest: Guest) -> int | None:
        needs_no_draught = effective_avoid_draught(guest, active_relaxations)
        rivals = rivals_of.get(guest.guest_id, set())
        fam_set = family_tables.get(guest.family_id, set())

        def _score(t_i: int) -> tuple[int, int, int]:
            zone = tables[t_i].zone
            if guest.prefer_warm:
                zone_rank = 0 if zone == "warm" else (1 if zone == "neutral" else 2)
            else:
                zone_rank = 0 if zone == "draught" else (1 if zone == "neutral" else 2)
            return (0 if t_i in fam_set else 1, zone_rank, t_i)

        candidates = [
            t_i
            for t_i, table in enumerate(tables)
            if seats_left[t_i] > 0
            and (not guest.wheelchair or wc_left[t_i] > 0)
            and (not needs_no_draught or table.zone != "draught")
            and rivals.isdisjoint(seated_ids[t_i])
        ]
        return min(candidates, key=_score) if candidates else None

    # 1. Locked guests first
    for g_i, guest in enumerate(confirmed):
        if guest.locked_table_id is not None:
            t_star = table_index.get(guest.locked_table_id)
            if t_star is not None and seats_left[t_star] > 0:
                _assign(g_i, t_star)

    # 2. Wheelchair guests, 3. Draught-protected guests, 4. Remaining guests by family
    buckets: tuple[list[int], list[int], list[int]] = ([], [], [])
    for g_i, guest in enumerate(confirmed):
        if g_i in placed:
            continue
        if guest.wheelchair:
            buckets[0].append(g_i)
        elif effective_avoid_draught(guest, active_relaxations):
            buckets[1].append(g_i)
        else:
            buckets[2].append(g_i)

    for bucket in buckets:
        bucket.sort(key=lambda idx: (confirmed[idx].family_id, confirmed[idx].guest_id))
        for g_i in bucket:
            t_i = _pick_table(confirmed[g_i])
            if t_i is not None:
                _assign(g_i, t_i)


def solve_seating(
    tables: list[Table],
    guests: list[Guest],
    *,
    previous_assignments: Mapping[str, str] | None = None,
    relaxed_rules: Iterable[str] | None = None,
    config: SolverConfig | None = None,
) -> SolveResult:
    """Solve the winter wedding seating problem with OR-Tools CP-SAT."""
    cfg = config or SolverConfig()
    active_relaxations = frozenset(relaxed_rules or ())
    confirmed = [g for g in guests if g.rsvp_status == "confirmed"]
    table_index = {t.table_id: idx for idx, t in enumerate(tables)}
    guest_index = {g.guest_id: idx for idx, g in enumerate(confirmed)}

    model = cp_model.CpModel()
    num_guests = len(confirmed)
    num_tables = len(tables)

    # Decision variables x[g, t]: guest g sits at table t
    x: list[list[Any]] = [
        [model.new_bool_var(f"x_{g_i}_{t_i}") for t_i in range(num_tables)]
        for g_i in range(num_guests)
    ]

    # Family indicator variables y[f, t]: family f occupies at least one seat at table t
    family_to_guests: dict[str, list[int]] = defaultdict(list)
    for g_i, guest in enumerate(confirmed):
        family_to_guests[guest.family_id].append(g_i)

    family_ids = sorted(family_to_guests.keys())
    y: dict[tuple[str, int], Any] = {}
    for fam_id in family_ids:
        member_indices = family_to_guests[fam_id]
        for t_i in range(num_tables):
            y_var = model.new_bool_var(f"y_{fam_id}_{t_i}")
            y[(fam_id, t_i)] = y_var
            for g_i in member_indices:
                model.add(x[g_i][t_i] <= y_var)

    # Hard Constraint 1: Unique seat per confirmed guest
    for g_i in range(num_guests):
        model.add(sum(x[g_i][t_i] for t_i in range(num_tables)) == 1)

    # Hard Constraint 2: Table seat capacity & wheelchair slot limits
    wc_indices = [g_i for g_i, g in enumerate(confirmed) if g.wheelchair]
    for t_i, table in enumerate(tables):
        model.add(sum(x[g_i][t_i] for g_i in range(num_guests)) <= table.capacity)
        max_wc = effective_wheelchair_slots(table, active_relaxations)
        if wc_indices:
            model.add(sum(x[g_i][t_i] for g_i in wc_indices) <= max_wc)

    # Hard Constraint 3: Draught protection
    draught_table_indices = [t_i for t_i, t in enumerate(tables) if t.zone == "draught"]
    for g_i, guest in enumerate(confirmed):
        if effective_avoid_draught(guest, active_relaxations):
            for t_i in draught_table_indices:
                model.add(x[g_i][t_i] == 0)

    # Hard Constraint 4: Deduplicated keep-apart pairs
    for u_id, v_id in deduplicated_keep_apart_pairs(confirmed, active_relaxations):
        u_i = guest_index[u_id]
        v_i = guest_index[v_id]
        for t_i in range(num_tables):
            model.add(x[u_i][t_i] + x[v_i][t_i] <= 1)

    # Hard Constraint 5: Locked table pinning
    for g_i, guest in enumerate(confirmed):
        if guest.locked_table_id is not None:
            t_star = table_index.get(guest.locked_table_id)
            if t_star is None:
                return SolveResult(status="INFEASIBLE", solve_ms=0)
            model.add(x[g_i][t_star] == 1)

    # Soft maximization objective
    objective_terms: list[Any] = []

    # +w_warm for prefer_warm guests seated at warm tables
    warm_table_indices = [t_i for t_i, t in enumerate(tables) if t.zone == "warm"]
    if cfg.w_warm != 0 and warm_table_indices:
        for g_i, guest in enumerate(confirmed):
            if guest.prefer_warm:
                for t_i in warm_table_indices:
                    objective_terms.append(cfg.w_warm * x[g_i][t_i])

    # -w_family_split per table occupied by a family (equivalent to extra tables beyond 1)
    if cfg.w_family_split != 0:
        for y_var in y.values():
            objective_terms.append(-cfg.w_family_split * y_var)

    # +w_stay reward for keeping previously seated guests at their previous table
    if previous_assignments is not None and cfg.w_stay != 0:
        for g_i, guest in enumerate(confirmed):
            prev_table_id = previous_assignments.get(guest.guest_id)
            if prev_table_id is not None and prev_table_id in table_index:
                objective_terms.append(cfg.w_stay * x[g_i][table_index[prev_table_id]])

    model.maximize(sum(objective_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = cfg.time_limit_s
    solver.parameters.num_search_workers = cfg.num_workers

    if previous_assignments is None:
        _add_initial_hints(model, x, tables, confirmed, table_index, active_relaxations)
        # Disable presolve orbitope symmetry breaking so it does not invalidate the greedy hint.
        solver.parameters.symmetry_level = 0

    start = time.perf_counter()
    cp_status = solver.solve(model)
    solve_ms = int((time.perf_counter() - start) * 1000)

    status = _map_cp_status(cp_status)
    if status not in ("OPTIMAL", "FEASIBLE"):
        return SolveResult(status=status, solve_ms=solve_ms)

    assignments: dict[str, str] = {}
    for g_i, guest in enumerate(confirmed):
        for t_i, table in enumerate(tables):
            if solver.boolean_value(x[g_i][t_i]):
                assignments[guest.guest_id] = table.table_id
                break

    violations = audit_hard_constraints(tables, guests, assignments, active_relaxations)
    return SolveResult(
        status=status,
        assignments=assignments,
        solve_ms=solve_ms,
        objective_value=float(solver.objective_value),
        hard_violations=violations,
    )


def diagnose_conflicts(
    tables: list[Table],
    guests: list[Guest],
    *,
    relaxed_rules: Iterable[str] | None = None,
    time_limit_s: float = 5.0,
) -> list[ConflictItem]:
    """Two-stage conflict diagnosis: Stage 1 precheck -> Stage 2 CP-SAT MUS."""
    active_relaxations = frozenset(relaxed_rules or ())
    stage1 = precheck_constraints(tables, guests, active_relaxations)
    if stage1:
        return stage1

    confirmed = [g for g in guests if g.rsvp_status == "confirmed"]
    guest_by_id = {g.guest_id: g for g in confirmed}
    table_index = {t.table_id: idx for idx, t in enumerate(tables)}
    guest_index = {g.guest_id: idx for idx, g in enumerate(confirmed)}

    model = cp_model.CpModel()
    num_guests = len(confirmed)
    num_tables = len(tables)

    x: list[list[Any]] = [
        [model.new_bool_var(f"x_{g_i}_{t_i}") for t_i in range(num_tables)]
        for g_i in range(num_guests)
    ]

    # Core structural constraints (always enforced)
    for g_i in range(num_guests):
        model.add(sum(x[g_i][t_i] for t_i in range(num_tables)) == 1)
    for t_i, table in enumerate(tables):
        model.add(sum(x[g_i][t_i] for g_i in range(num_guests)) <= table.capacity)

    # Elder draught protection is non-negotiable; non-elder draught is tracked via assumption
    draught_indices = [t_i for t_i, t in enumerate(tables) if t.zone == "draught"]
    assumption_meta: dict[int, ConflictItem] = {}
    assumptions: list[Any] = []

    non_elder_draught_indices = [
        g_i
        for g_i, g in enumerate(confirmed)
        if effective_avoid_draught(g, active_relaxations) and not g.is_elder
    ]
    for g_i, guest in enumerate(confirmed):
        if effective_avoid_draught(guest, active_relaxations) and guest.is_elder:
            for t_i in draught_indices:
                model.add(x[g_i][t_i] == 0)

    if non_elder_draught_indices and draught_indices:
        a_draught = model.new_bool_var("assume_non_elder_draught")
        assumptions.append(a_draught)
        assumption_meta[a_draught.index] = ConflictItem(
            code="DRAUGHT_CONFLICT",
            label="Non-elder draught avoidance prevents feasible table packing.",
            guest_ids=[confirmed[i].guest_id for i in non_elder_draught_indices[:10]],
            table_ids=[tables[t_i].table_id for t_i in draught_indices],
            rule_key=RELAX_ALLOW_DRAUGHT_NON_ELDERS,
        )
        for g_i in non_elder_draught_indices:
            for t_i in draught_indices:
                model.add(x[g_i][t_i] == 0).only_enforce_if(a_draught)

    # Per-table wheelchair assumptions
    wc_indices = [g_i for g_i, g in enumerate(confirmed) if g.wheelchair]
    if wc_indices:
        for t_i, table in enumerate(tables):
            a_wc = model.new_bool_var(f"assume_wc_{table.table_id}")
            assumptions.append(a_wc)
            max_wc = effective_wheelchair_slots(table, active_relaxations)
            assumption_meta[a_wc.index] = ConflictItem(
                code="WHEELCHAIR_LIMIT",
                label=f"Wheelchair slot limit ({max_wc}) at {table.label}.",
                guest_ids=[confirmed[i].guest_id for i in wc_indices[:10]],
                table_ids=[table.table_id],
                rule_key=relax_expand_wheelchair_key(table.table_id),
            )
            model.add(sum(x[g_i][t_i] for g_i in wc_indices) <= max_wc).only_enforce_if(a_wc)

    # Keep-apart pair assumptions
    for u_id, v_id in deduplicated_keep_apart_pairs(confirmed, active_relaxations):
        a_ka = model.new_bool_var(f"assume_ka_{u_id}_{v_id}")
        assumptions.append(a_ka)
        assumption_meta[a_ka.index] = ConflictItem(
            code="KEEP_APART_CONFLICT",
            label=(
                f"Keep-apart rule between {guest_by_id[u_id].name} ({u_id}) and "
                f"{guest_by_id[v_id].name} ({v_id})."
            ),
            guest_ids=[u_id, v_id],
            table_ids=[],
            rule_key=relax_keep_apart_key(u_id, v_id),
        )
        u_i = guest_index[u_id]
        v_i = guest_index[v_id]
        for t_i in range(num_tables):
            model.add(x[u_i][t_i] + x[v_i][t_i] <= 1).only_enforce_if(a_ka)

    # Locked table assumptions
    for g_i, guest in enumerate(confirmed):
        if guest.locked_table_id is None or guest.locked_table_id not in table_index:
            continue
        t_star = table_index[guest.locked_table_id]
        a_lock = model.new_bool_var(f"assume_lock_{guest.guest_id}_{guest.locked_table_id}")
        assumptions.append(a_lock)
        assumption_meta[a_lock.index] = ConflictItem(
            code="LOCKED_TABLE_PIN",
            label=(
                f"{guest.name} ({guest.guest_id}) is locked to {tables[t_star].label} "
                f"({guest.locked_table_id})."
            ),
            guest_ids=[guest.guest_id],
            table_ids=[guest.locked_table_id],
            rule_key=None,
        )
        model.add(x[g_i][t_star] == 1).only_enforce_if(a_lock)

    model.add_assumptions(assumptions)

    solver = cp_model.CpSolver()
    # CRITICAL: Disable presolve to avoid OR-Tools Issue #5141 where presolve can return
    # literals outside the assumption list in sufficient_assumptions_for_infeasibility().
    solver.parameters.cp_model_presolve = False
    solver.parameters.max_time_in_seconds = time_limit_s
    solver.parameters.num_search_workers = 1

    status = solver.solve(model)
    if _map_cp_status(status) != "INFEASIBLE":
        return [
            ConflictItem(
                code="UNRESOLVED_INFEASIBILITY",
                label="Solver could not isolate a minimal unsatisfiable subset within time limit.",
                guest_ids=[],
                table_ids=[],
                rule_key=None,
            )
        ]

    mus_indices = solver.sufficient_assumptions_for_infeasibility()
    conflicts: list[ConflictItem] = []
    for lit_idx in mus_indices:
        item = assumption_meta.get(int(lit_idx))
        if item is not None:
            conflicts.append(item)

    return conflicts


def suggest_relaxation(
    tables: list[Table],
    guests: list[Guest],
    conflicts: list[ConflictItem],
    *,
    relaxed_rules: Iterable[str] | None = None,
    time_limit_s: float = 4.0,
) -> RelaxationSuggestion | None:
    """Test single-rule relaxations in lowest-harm order and verify feasibility.

    Order:
    1. allow_draught_for_non_elders
    2. relax_keep_apart:<u_v>
    3. expand_wheelchair_slot:<table_id>
    """
    active_relaxations = frozenset(relaxed_rules or ())
    confirmed = [g for g in guests if g.rsvp_status == "confirmed"]
    guest_by_id = {g.guest_id: g for g in confirmed}
    table_by_id = {t.table_id: t for t in tables}

    candidates: list[RelaxationSuggestion] = []

    # Tier 1: allow_draught_for_non_elders
    if RELAX_ALLOW_DRAUGHT_NON_ELDERS not in active_relaxations:
        candidates.append(
            RelaxationSuggestion(
                rule_key=RELAX_ALLOW_DRAUGHT_NON_ELDERS,
                label="Allow non-elder guests at garden-door tables",
                impact_summary="Protects all elders while freeing non-draught seats.",
            )
        )

    # Tier 2: relax_keep_apart:<u_v> (conflict-surfaced pairs first)
    seen_ka_keys: set[str] = set()
    for conflict in conflicts:
        if (
            conflict.rule_key is not None
            and conflict.rule_key.startswith("relax_keep_apart:")
            and conflict.rule_key not in active_relaxations
            and conflict.rule_key not in seen_ka_keys
        ):
            seen_ka_keys.add(conflict.rule_key)
            candidates.append(
                RelaxationSuggestion(
                    rule_key=conflict.rule_key,
                    label=f"Relax keep-apart rule ({conflict.rule_key.split(':', 1)[1]})",
                    impact_summary=conflict.label,
                )
            )
    for u_id, v_id in deduplicated_keep_apart_pairs(confirmed, active_relaxations):
        key = relax_keep_apart_key(u_id, v_id)
        if key not in seen_ka_keys:
            seen_ka_keys.add(key)
            candidates.append(
                RelaxationSuggestion(
                    rule_key=key,
                    label=(
                        f"Allow {guest_by_id[u_id].name} & {guest_by_id[v_id].name} at same table"
                    ),
                    impact_summary="Relaxes a single rival keep-apart constraint.",
                )
            )

    # Tier 3: expand_wheelchair_slot:<table_id> (conflict-surfaced tables first, then overflow/warm)
    seen_wc_keys: set[str] = set()
    ordered_table_ids: list[str] = []
    for conflict in conflicts:
        for tid in conflict.table_ids:
            if tid in table_by_id and tid not in ordered_table_ids:
                ordered_table_ids.append(tid)
    for table in sorted(tables, key=lambda t: (t.is_base, t.zone != "warm", t.table_id)):
        if table.zone != "draught" and table.table_id not in ordered_table_ids:
            ordered_table_ids.append(table.table_id)

    for tid in ordered_table_ids:
        key = relax_expand_wheelchair_key(tid)
        if key in active_relaxations or key in seen_wc_keys:
            continue
        seen_wc_keys.add(key)
        table = table_by_id[tid]
        candidates.append(
            RelaxationSuggestion(
                rule_key=key,
                label=f"Add 1 wheelchair slot to {table.label}",
                impact_summary=(
                    f"Expands {table.table_id} from {table.wheelchair_slots} to "
                    f"{table.wheelchair_slots + 1} accessible slots."
                ),
            )
        )

    verify_cfg = SolverConfig(
        w_warm=0,
        w_family_split=0,
        w_stay=0,
        time_limit_s=time_limit_s,
        num_workers=2,
    )

    for candidate in candidates:
        trial_rules = active_relaxations | {candidate.rule_key}
        if precheck_constraints(tables, guests, trial_rules):
            continue
        trial = solve_seating(
            tables,
            guests,
            relaxed_rules=trial_rules,
            config=verify_cfg,
        )
        if trial.status in ("OPTIMAL", "FEASIBLE") and not trial.hard_violations:
            return candidate

    return None
