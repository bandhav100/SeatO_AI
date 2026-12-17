"""Typed domain models mirroring shared/contract.json for Shaadi Seating Solver."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Literal, cast

TableZone = Literal["warm", "neutral", "draught"]
FamilySide = Literal["bride", "groom", "mutual"]
RsvpStatus = Literal["confirmed", "cancelled"]
GuestCohort = Literal["base", "chaos_rsvp", "impossible_case", "manual"]
PlanStatus = Literal["OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN"]
SolveMode = Literal["initial", "rsvp", "impossible", "relax"]
ExecutionStatus = Literal["RUNNING", "SUCCEEDED", "FAILED", "TIMED_OUT", "ABORTED"]
MovedReason = Literal[
    "new_guest",
    "wheelchair_rebalance",
    "draught_protection",
    "keep_apart_resolution",
    "family_grouping",
    "capacity_rebalance",
    "locked_table",
]

VALID_TABLE_ZONES: frozenset[str] = frozenset({"warm", "neutral", "draught"})
VALID_FAMILY_SIDES: frozenset[str] = frozenset({"bride", "groom", "mutual"})
VALID_RSVP_STATUSES: frozenset[str] = frozenset({"confirmed", "cancelled"})
VALID_GUEST_COHORTS: frozenset[str] = frozenset(
    {"base", "chaos_rsvp", "impossible_case", "manual"}
)
VALID_PLAN_STATUSES: frozenset[str] = frozenset({"OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN"})
VALID_SOLVE_MODES: frozenset[str] = frozenset({"initial", "rsvp", "impossible", "relax"})
VALID_MOVED_REASONS: frozenset[str] = frozenset(
    {
        "new_guest",
        "wheelchair_rebalance",
        "draught_protection",
        "keep_apart_resolution",
        "family_grouping",
        "capacity_rebalance",
        "locked_table",
    }
)

RELAX_ALLOW_DRAUGHT_NON_ELDERS = "allow_draught_for_non_elders"
RELAX_KEEP_APART_PREFIX = "relax_keep_apart:"
RELAX_EXPAND_WHEELCHAIR_PREFIX = "expand_wheelchair_slot:"


def canonical_pair_key(guest_a: str, guest_b: str) -> str:
    """Return a deterministic lexicographically sorted pair key for two guest IDs."""
    first, second = sorted((guest_a, guest_b))
    return f"{first}_{second}"


def relax_keep_apart_key(guest_a: str, guest_b: str) -> str:
    """Return the canonical relaxation rule key for a keep-apart guest pair."""
    return f"{RELAX_KEEP_APART_PREFIX}{canonical_pair_key(guest_a, guest_b)}"


def relax_expand_wheelchair_key(table_id: str) -> str:
    """Return the canonical relaxation rule key for expanding a table's wheelchair capacity."""
    return f"{RELAX_EXPAND_WHEELCHAIR_PREFIX}{table_id}"


def _as_str(data: Mapping[str, Any], key: str) -> str:
    value = data[key]
    if not isinstance(value, str):
        raise TypeError(f"Expected str for '{key}', got {type(value).__name__}")
    return value


def _as_opt_str(data: Mapping[str, Any], key: str) -> str | None:
    value = data.get(key)
    if value is None:
        return None
    if not isinstance(value, str):
        raise TypeError(f"Expected str | None for '{key}', got {type(value).__name__}")
    return value


def _as_int(data: Mapping[str, Any], key: str) -> int:
    value = data[key]
    if isinstance(value, bool) or not isinstance(value, int):
        raise TypeError(f"Expected int for '{key}', got {type(value).__name__}")
    return int(value)


def _as_float(data: Mapping[str, Any], key: str) -> float:
    value = data[key]
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise TypeError(f"Expected float for '{key}', got {type(value).__name__}")
    return float(value)


def _as_bool(data: Mapping[str, Any], key: str) -> bool:
    value = data[key]
    if not isinstance(value, bool):
        raise TypeError(f"Expected bool for '{key}', got {type(value).__name__}")
    return value


def _as_str_list(data: Mapping[str, Any], key: str) -> list[str]:
    value = data.get(key, [])
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise TypeError(f"Expected list[str] for '{key}'")
    return list(value)


def _as_str_dict(data: Mapping[str, Any], key: str) -> dict[str, str]:
    value = data.get(key, {})
    if not isinstance(value, Mapping):
        raise TypeError(f"Expected dict[str, str] for '{key}'")
    result: dict[str, str] = {}
    for k, v in value.items():
        if not isinstance(k, str) or not isinstance(v, str):
            raise TypeError(f"Expected str keys and values in '{key}'")
        result[k] = v
    return result


@dataclass(slots=True)
class Table:
    """Banquet hall table record stored in ShaadiVenues."""

    event_id: str
    table_id: str
    label: str
    capacity: int
    wheelchair_slots: int
    zone: TableZone
    x: float
    y: float
    is_base: bool = True

    def to_dict(self) -> dict[str, Any]:
        return {
            "event_id": self.event_id,
            "table_id": self.table_id,
            "label": self.label,
            "capacity": self.capacity,
            "wheelchair_slots": self.wheelchair_slots,
            "zone": self.zone,
            "x": self.x,
            "y": self.y,
            "is_base": self.is_base,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> Table:
        zone = _as_str(data, "zone")
        if zone not in VALID_TABLE_ZONES:
            raise ValueError(f"Invalid table zone: {zone!r}")
        return cls(
            event_id=_as_str(data, "event_id"),
            table_id=_as_str(data, "table_id"),
            label=_as_str(data, "label"),
            capacity=_as_int(data, "capacity"),
            wheelchair_slots=_as_int(data, "wheelchair_slots"),
            zone=cast(TableZone, zone),
            x=_as_float(data, "x"),
            y=_as_float(data, "y"),
            is_base=_as_bool(data, "is_base") if "is_base" in data else True,
        )


@dataclass(slots=True)
class Guest:
    """Wedding guest record stored in ShaadiGuests."""

    event_id: str
    guest_id: str
    name: str
    family_id: str
    family_name: str
    side: FamilySide
    is_elder: bool = False
    wheelchair: bool = False
    avoid_draught: bool = False
    prefer_warm: bool = False
    keep_apart_ids: list[str] = field(default_factory=list)
    locked_table_id: str | None = None
    rsvp_status: RsvpStatus = "confirmed"
    cohort: GuestCohort = "base"

    def to_dict(self) -> dict[str, Any]:
        return {
            "event_id": self.event_id,
            "guest_id": self.guest_id,
            "name": self.name,
            "family_id": self.family_id,
            "family_name": self.family_name,
            "side": self.side,
            "is_elder": self.is_elder,
            "wheelchair": self.wheelchair,
            "avoid_draught": self.avoid_draught,
            "prefer_warm": self.prefer_warm,
            "keep_apart_ids": list(self.keep_apart_ids),
            "locked_table_id": self.locked_table_id,
            "rsvp_status": self.rsvp_status,
            "cohort": self.cohort,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> Guest:
        side = _as_str(data, "side")
        if side not in VALID_FAMILY_SIDES:
            raise ValueError(f"Invalid family side: {side!r}")
        rsvp_status = _as_str(data, "rsvp_status") if "rsvp_status" in data else "confirmed"
        if rsvp_status not in VALID_RSVP_STATUSES:
            raise ValueError(f"Invalid rsvp_status: {rsvp_status!r}")
        cohort = _as_str(data, "cohort") if "cohort" in data else "base"
        if cohort not in VALID_GUEST_COHORTS:
            raise ValueError(f"Invalid guest cohort: {cohort!r}")
        return cls(
            event_id=_as_str(data, "event_id"),
            guest_id=_as_str(data, "guest_id"),
            name=_as_str(data, "name"),
            family_id=_as_str(data, "family_id"),
            family_name=_as_str(data, "family_name"),
            side=cast(FamilySide, side),
            is_elder=_as_bool(data, "is_elder") if "is_elder" in data else False,
            wheelchair=_as_bool(data, "wheelchair") if "wheelchair" in data else False,
            avoid_draught=_as_bool(data, "avoid_draught") if "avoid_draught" in data else False,
            prefer_warm=_as_bool(data, "prefer_warm") if "prefer_warm" in data else False,
            keep_apart_ids=_as_str_list(data, "keep_apart_ids"),
            locked_table_id=_as_opt_str(data, "locked_table_id"),
            rsvp_status=cast(RsvpStatus, rsvp_status),
            cohort=cast(GuestCohort, cohort),
        )


@dataclass(slots=True)
class MovedGuest:
    """Deterministic diff entry explaining why a guest changed or received a table."""

    guest_id: str
    name: str
    from_table: str | None
    to_table: str
    reason: MovedReason

    def to_dict(self) -> dict[str, Any]:
        return {
            "guest_id": self.guest_id,
            "name": self.name,
            "from_table": self.from_table,
            "to_table": self.to_table,
            "reason": self.reason,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> MovedGuest:
        reason = _as_str(data, "reason")
        if reason not in VALID_MOVED_REASONS:
            raise ValueError(f"Invalid moved reason: {reason!r}")
        return cls(
            guest_id=_as_str(data, "guest_id"),
            name=_as_str(data, "name"),
            from_table=_as_opt_str(data, "from_table"),
            to_table=_as_str(data, "to_table"),
            reason=cast(MovedReason, reason),
        )


@dataclass(slots=True)
class NaiveComparison:
    """Measured comparison against a fresh naive re-solve (w_stay = 0)."""

    naive_moved_count: int
    naive_solve_ms: int
    naive_hard_violations: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "naive_moved_count": self.naive_moved_count,
            "naive_solve_ms": self.naive_solve_ms,
            "naive_hard_violations": self.naive_hard_violations,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> NaiveComparison:
        return cls(
            naive_moved_count=_as_int(data, "naive_moved_count"),
            naive_solve_ms=_as_int(data, "naive_solve_ms"),
            naive_hard_violations=_as_int(data, "naive_hard_violations"),
        )


@dataclass(slots=True)
class ConflictItem:
    """Structured infeasibility diagnosis item from Stage 1 precheck or Stage 2 MUS."""

    code: str
    label: str
    guest_ids: list[str] = field(default_factory=list)
    table_ids: list[str] = field(default_factory=list)
    rule_key: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "label": self.label,
            "guest_ids": list(self.guest_ids),
            "table_ids": list(self.table_ids),
            "rule_key": self.rule_key,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> ConflictItem:
        return cls(
            code=_as_str(data, "code"),
            label=_as_str(data, "label"),
            guest_ids=_as_str_list(data, "guest_ids"),
            table_ids=_as_str_list(data, "table_ids"),
            rule_key=_as_opt_str(data, "rule_key"),
        )


@dataclass(slots=True)
class RelaxationSuggestion:
    """Verified single-rule relaxation candidate that restores feasibility."""

    rule_key: str
    label: str
    impact_summary: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "rule_key": self.rule_key,
            "label": self.label,
            "impact_summary": self.impact_summary,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> RelaxationSuggestion:
        return cls(
            rule_key=_as_str(data, "rule_key"),
            label=_as_str(data, "label"),
            impact_summary=_as_str(data, "impact_summary"),
        )


@dataclass(slots=True)
class PlanSnapshot:
    """Canonical ShaadiPlans snapshot item returned to the UI."""

    event_id: str
    plan_id: str
    parent_plan_id: str | None
    execution_arn: str
    status: PlanStatus
    mode: SolveMode
    solve_ms: int
    hard_violations: int
    family_splits: int
    warm_seat_pct: float
    moved_count: int
    naive_comparison: NaiveComparison | None = None
    assignments: dict[str, str] = field(default_factory=dict)
    moved: list[MovedGuest] = field(default_factory=list)
    conflicts: list[ConflictItem] = field(default_factory=list)
    suggested_relaxation: RelaxationSuggestion | None = None
    created_at: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "event_id": self.event_id,
            "plan_id": self.plan_id,
            "parent_plan_id": self.parent_plan_id,
            "execution_arn": self.execution_arn,
            "status": self.status,
            "mode": self.mode,
            "solve_ms": self.solve_ms,
            "hard_violations": self.hard_violations,
            "family_splits": self.family_splits,
            "warm_seat_pct": self.warm_seat_pct,
            "moved_count": self.moved_count,
            "naive_comparison": (
                self.naive_comparison.to_dict() if self.naive_comparison is not None else None
            ),
            "assignments": dict(self.assignments),
            "moved": [item.to_dict() for item in self.moved],
            "conflicts": [item.to_dict() for item in self.conflicts],
            "suggested_relaxation": (
                self.suggested_relaxation.to_dict()
                if self.suggested_relaxation is not None
                else None
            ),
            "created_at": self.created_at,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> PlanSnapshot:
        status = _as_str(data, "status")
        if status not in VALID_PLAN_STATUSES:
            raise ValueError(f"Invalid plan status: {status!r}")
        mode = _as_str(data, "mode")
        if mode not in VALID_SOLVE_MODES:
            raise ValueError(f"Invalid solve mode: {mode!r}")

        raw_naive = data.get("naive_comparison")
        naive_comparison = (
            NaiveComparison.from_dict(raw_naive) if isinstance(raw_naive, Mapping) else None
        )

        raw_moved = data.get("moved", [])
        if not isinstance(raw_moved, list):
            raise TypeError("Expected list for 'moved'")
        moved = [MovedGuest.from_dict(item) for item in raw_moved if isinstance(item, Mapping)]

        raw_conflicts = data.get("conflicts", [])
        if not isinstance(raw_conflicts, list):
            raise TypeError("Expected list for 'conflicts'")
        conflicts = [
            ConflictItem.from_dict(item) for item in raw_conflicts if isinstance(item, Mapping)
        ]

        raw_relax = data.get("suggested_relaxation")
        suggested_relaxation = (
            RelaxationSuggestion.from_dict(raw_relax) if isinstance(raw_relax, Mapping) else None
        )

        return cls(
            event_id=_as_str(data, "event_id"),
            plan_id=_as_str(data, "plan_id"),
            parent_plan_id=_as_opt_str(data, "parent_plan_id"),
            execution_arn=_as_str(data, "execution_arn"),
            status=cast(PlanStatus, status),
            mode=cast(SolveMode, mode),
            solve_ms=_as_int(data, "solve_ms"),
            hard_violations=_as_int(data, "hard_violations"),
            family_splits=_as_int(data, "family_splits"),
            warm_seat_pct=_as_float(data, "warm_seat_pct"),
            moved_count=_as_int(data, "moved_count"),
            naive_comparison=naive_comparison,
            assignments=_as_str_dict(data, "assignments"),
            moved=moved,
            conflicts=conflicts,
            suggested_relaxation=suggested_relaxation,
            created_at=_as_str(data, "created_at") if "created_at" in data else "",
        )


@dataclass(slots=True)
class MetaActive:
    """META#ACTIVE pointer item in ShaadiPlans."""

    event_id: str
    active_plan_id: str | None = None
    state_version: int = 0
    relaxed_rules: list[str] = field(default_factory=list)
    active_execution_arn: str | None = None
    updated_at: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "event_id": self.event_id,
            "active_plan_id": self.active_plan_id,
            "state_version": self.state_version,
            "relaxed_rules": list(self.relaxed_rules),
            "active_execution_arn": self.active_execution_arn,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> MetaActive:
        return cls(
            event_id=_as_str(data, "event_id"),
            active_plan_id=_as_opt_str(data, "active_plan_id"),
            state_version=_as_int(data, "state_version") if "state_version" in data else 0,
            relaxed_rules=_as_str_list(data, "relaxed_rules"),
            active_execution_arn=_as_opt_str(data, "active_execution_arn"),
            updated_at=_as_str(data, "updated_at") if "updated_at" in data else "",
        )


@dataclass(slots=True)
class ExecutionEnvelope:
    """Compact (< 2 KB) Step Functions metadata envelope passed between Lambda states."""

    event_id: str
    mode: SolveMode
    parent_plan_id: str | None
    execution_arn: str
    state_version: int
    precheck_ok: bool = True
    precheck_errors: list[ConflictItem] = field(default_factory=list)
    plan_id: str | None = None
    status: PlanStatus | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "event_id": self.event_id,
            "mode": self.mode,
            "parent_plan_id": self.parent_plan_id,
            "execution_arn": self.execution_arn,
            "state_version": self.state_version,
            "precheck_ok": self.precheck_ok,
            "precheck_errors": [item.to_dict() for item in self.precheck_errors],
            "plan_id": self.plan_id,
            "status": self.status,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> ExecutionEnvelope:
        mode = _as_str(data, "mode")
        if mode not in VALID_SOLVE_MODES:
            raise ValueError(f"Invalid solve mode: {mode!r}")
        raw_status = _as_opt_str(data, "status")
        status: PlanStatus | None = None
        if raw_status is not None:
            if raw_status not in VALID_PLAN_STATUSES:
                raise ValueError(f"Invalid plan status: {raw_status!r}")
            status = cast(PlanStatus, raw_status)
        raw_errors = data.get("precheck_errors", [])
        if not isinstance(raw_errors, list):
            raise TypeError("Expected list for 'precheck_errors'")
        precheck_errors = [
            ConflictItem.from_dict(item) for item in raw_errors if isinstance(item, Mapping)
        ]
        return cls(
            event_id=_as_str(data, "event_id"),
            mode=cast(SolveMode, mode),
            parent_plan_id=_as_opt_str(data, "parent_plan_id"),
            execution_arn=_as_str(data, "execution_arn"),
            state_version=_as_int(data, "state_version"),
            precheck_ok=_as_bool(data, "precheck_ok") if "precheck_ok" in data else True,
            precheck_errors=precheck_errors,
            plan_id=_as_opt_str(data, "plan_id"),
            status=status,
        )


@dataclass(frozen=True, slots=True)
class SolverConfig:
    """Hyperparameters and objective weights for the CP-SAT seating solver."""

    w_warm: int = 30
    w_family_split: int = 20
    w_stay: int = 100
    time_limit_s: float = 8.0
    num_workers: int = 4


@dataclass(frozen=True, slots=True)
class ScenarioDelta:
    """Additive preset delta (new tables and/or non-base guests) for demo scenarios."""

    preset_name: str
    description: str
    tables: list[Table]
    guests: list[Guest]
