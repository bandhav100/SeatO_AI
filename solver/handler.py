"""AWS Step Functions Lambda adapters for Shaadi Seating Solver.

Exposes four handlers matching infra/state_machine.asl.json:
1. validate_constraints_handler (ValidateConstraints)
2. solve_seating_handler        (SolveSeating)
3. diagnose_and_relax_handler   (DiagnoseAndRelax)
4. compute_diff_and_save_handler (ComputeDiffAndSave)

All handlers exchange compact (< 2 KB) ExecutionEnvelope payloads via Step Functions
and read/write full venue, guest, and plan records in DynamoDB.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Mapping
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import boto3
from boto3.dynamodb.conditions import Key

from diff import audit_hard_constraints, compute_moved_guests, compute_plan_metrics
from models import (
    ConflictItem,
    ExecutionEnvelope,
    Guest,
    MetaActive,
    NaiveComparison,
    PlanSnapshot,
    SolverConfig,
    Table,
)
from solver import diagnose_conflicts, precheck_constraints, solve_seating, suggest_relaxation

VENUES_TABLE_NAME = os.environ.get("VENUES_TABLE", "ShaadiVenues")
GUESTS_TABLE_NAME = os.environ.get("GUESTS_TABLE", "ShaadiGuests")
PLANS_TABLE_NAME = os.environ.get("PLANS_TABLE", "ShaadiPlans")
META_SORT_KEY = "META#ACTIVE"


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def _to_ddb(value: Any) -> Any:
    """Recursively convert floats to Decimal for DynamoDB serialization."""
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {str(k): _to_ddb(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_to_ddb(item) for item in value]
    return value


def _from_ddb(value: Any) -> Any:
    """Recursively convert DynamoDB Decimals back to int or float."""
    if isinstance(value, Decimal):
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, dict):
        return {str(k): _from_ddb(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_from_ddb(item) for item in value]
    return value


class ShaadiStore:
    """Thin DynamoDB repository for ShaadiVenues, ShaadiGuests, and ShaadiPlans."""

    def __init__(self, region_name: str | None = None) -> None:
        resource = boto3.resource("dynamodb", region_name=region_name)
        self._venues = resource.Table(VENUES_TABLE_NAME)
        self._guests = resource.Table(GUESTS_TABLE_NAME)
        self._plans = resource.Table(PLANS_TABLE_NAME)

    def load_tables(self, event_id: str) -> list[Table]:
        items = self._query_all(self._venues, event_id)
        tables = [Table.from_dict(_from_ddb(item)) for item in items]
        return sorted(tables, key=lambda t: t.table_id)

    def load_guests(self, event_id: str) -> list[Guest]:
        items = self._query_all(self._guests, event_id)
        guests = [Guest.from_dict(_from_ddb(item)) for item in items]
        return sorted(guests, key=lambda g: g.guest_id)

    def load_meta(self, event_id: str) -> MetaActive:
        resp = self._plans.get_item(Key={"event_id": event_id, "plan_id": META_SORT_KEY})
        item = resp.get("Item")
        if item is None:
            return MetaActive(event_id=event_id)
        raw = _from_ddb(item)
        raw.pop("plan_id", None)
        return MetaActive.from_dict(raw)

    def load_plan(self, event_id: str, plan_id: str) -> PlanSnapshot | None:
        resp = self._plans.get_item(Key={"event_id": event_id, "plan_id": plan_id})
        item = resp.get("Item")
        if item is None:
            return None
        return PlanSnapshot.from_dict(_from_ddb(item))

    def save_plan(self, snapshot: PlanSnapshot) -> None:
        self._plans.put_item(Item=_to_ddb(snapshot.to_dict()))

    def update_meta_active(
        self,
        *,
        event_id: str,
        active_plan_id: str,
        expected_version: int,
        relaxed_rules: list[str],
    ) -> int:
        """Conditionally advance META#ACTIVE pointer using optimistic state_version locking."""
        next_version = expected_version + 1
        item = MetaActive(
            event_id=event_id,
            active_plan_id=active_plan_id,
            state_version=next_version,
            relaxed_rules=list(relaxed_rules),
            active_execution_arn=None,
            updated_at=_utc_now_iso(),
        ).to_dict()
        item["plan_id"] = META_SORT_KEY
        self._plans.put_item(
            Item=_to_ddb(item),
            ConditionExpression="attribute_not_exists(state_version) OR state_version = :expected",
            ExpressionAttributeValues={":expected": expected_version},
        )
        return next_version

    @staticmethod
    def _query_all(ddb_table: Any, event_id: str) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        kwargs: dict[str, Any] = {"KeyConditionExpression": Key("event_id").eq(event_id)}
        while True:
            resp: Mapping[str, Any] = ddb_table.query(**kwargs)
            items.extend(resp.get("Items", []))
            last_key = resp.get("LastEvaluatedKey")
            if last_key is None:
                break
            kwargs["ExclusiveStartKey"] = last_key
        return items


def _new_plan_id(mode: str) -> str:
    return f"PLAN#{mode.upper()}#{uuid.uuid4().hex[:10]}"


def validate_constraints_handler(event: Mapping[str, Any], _context: Any) -> dict[str, Any]:
    """Step 1: Fast arithmetic pre-check (< 10 ms) before invoking OR-Tools."""
    envelope = ExecutionEnvelope.from_dict(event)
    store = ShaadiStore()
    tables = store.load_tables(envelope.event_id)
    guests = store.load_guests(envelope.event_id)
    meta = store.load_meta(envelope.event_id)

    errors = precheck_constraints(tables, guests, meta.relaxed_rules)
    envelope.state_version = meta.state_version
    envelope.parent_plan_id = envelope.parent_plan_id or meta.active_plan_id
    envelope.precheck_ok = len(errors) == 0
    envelope.precheck_errors = errors
    return envelope.to_dict()


def solve_seating_handler(event: Mapping[str, Any], _context: Any) -> dict[str, Any]:
    """Step 3: Run CP-SAT optimization and persist provisional PlanSnapshot."""
    envelope = ExecutionEnvelope.from_dict(event)
    store = ShaadiStore()
    tables = store.load_tables(envelope.event_id)
    guests = store.load_guests(envelope.event_id)
    meta = store.load_meta(envelope.event_id)

    previous_assignments: dict[str, str] | None = None
    if envelope.parent_plan_id is not None and envelope.mode != "initial":
        parent = store.load_plan(envelope.event_id, envelope.parent_plan_id)
        if parent is not None and parent.assignments:
            previous_assignments = parent.assignments

    result = solve_seating(
        tables,
        guests,
        previous_assignments=previous_assignments,
        relaxed_rules=meta.relaxed_rules,
        config=SolverConfig(),
    )

    plan_id = _new_plan_id(envelope.mode)
    envelope.plan_id = plan_id
    envelope.status = result.status

    if result.status in ("OPTIMAL", "FEASIBLE"):
        metrics = compute_plan_metrics(tables, guests, result.assignments)
        provisional = PlanSnapshot(
            event_id=envelope.event_id,
            plan_id=plan_id,
            parent_plan_id=envelope.parent_plan_id,
            execution_arn=envelope.execution_arn,
            status=result.status,
            mode=envelope.mode,
            solve_ms=result.solve_ms,
            hard_violations=len(result.hard_violations),
            family_splits=metrics.family_splits,
            warm_seat_pct=metrics.warm_seat_pct,
            moved_count=0,
            assignments=result.assignments,
            created_at=_utc_now_iso(),
        )
        store.save_plan(provisional)

    return envelope.to_dict()


def diagnose_and_relax_handler(event: Mapping[str, Any], _context: Any) -> dict[str, Any]:
    """Step 5: Two-stage conflict diagnosis + ranked single-rule relaxation proposal."""
    envelope = ExecutionEnvelope.from_dict(event)
    store = ShaadiStore()
    tables = store.load_tables(envelope.event_id)
    guests = store.load_guests(envelope.event_id)
    meta = store.load_meta(envelope.event_id)

    conflicts: list[ConflictItem] = (
        list(envelope.precheck_errors)
        if not envelope.precheck_ok and envelope.precheck_errors
        else diagnose_conflicts(tables, guests, relaxed_rules=meta.relaxed_rules)
    )
    suggestion = suggest_relaxation(
        tables,
        guests,
        conflicts,
        relaxed_rules=meta.relaxed_rules,
    )

    plan_id = envelope.plan_id or _new_plan_id(envelope.mode)
    status = envelope.status if envelope.status in ("INFEASIBLE", "UNKNOWN") else "INFEASIBLE"
    snapshot = PlanSnapshot(
        event_id=envelope.event_id,
        plan_id=plan_id,
        parent_plan_id=envelope.parent_plan_id,
        execution_arn=envelope.execution_arn,
        status=status,
        mode=envelope.mode,
        solve_ms=0,
        hard_violations=len(conflicts),
        family_splits=0,
        warm_seat_pct=0.0,
        moved_count=0,
        conflicts=conflicts,
        suggested_relaxation=suggestion,
        created_at=_utc_now_iso(),
    )
    store.save_plan(snapshot)
    new_version = store.update_meta_active(
        event_id=envelope.event_id,
        active_plan_id=plan_id,
        expected_version=envelope.state_version,
        relaxed_rules=meta.relaxed_rules,
    )

    envelope.plan_id = plan_id
    envelope.status = status
    envelope.state_version = new_version
    return envelope.to_dict()


def compute_diff_and_save_handler(event: Mapping[str, Any], _context: Any) -> dict[str, Any]:
    """Step 6: Independent audit, deterministic moved[] reasons, naive comparison, save."""
    envelope = ExecutionEnvelope.from_dict(event)
    if envelope.plan_id is None:
        raise ValueError("ComputeDiffAndSave requires plan_id in ExecutionEnvelope")

    store = ShaadiStore()
    tables = store.load_tables(envelope.event_id)
    guests = store.load_guests(envelope.event_id)
    meta = store.load_meta(envelope.event_id)
    plan = store.load_plan(envelope.event_id, envelope.plan_id)
    if plan is None:
        raise RuntimeError(f"Provisional plan {envelope.plan_id} not found in DynamoDB")

    # Independent pure-Python hard-constraint audit
    violations = audit_hard_constraints(tables, guests, plan.assignments, meta.relaxed_rules)
    metrics = compute_plan_metrics(tables, guests, plan.assignments)

    previous_assignments: dict[str, str] | None = None
    if envelope.parent_plan_id is not None and envelope.mode != "initial":
        parent = store.load_plan(envelope.event_id, envelope.parent_plan_id)
        if parent is not None and parent.assignments:
            previous_assignments = parent.assignments

    moved = compute_moved_guests(tables, guests, previous_assignments, plan.assignments)

    naive_comparison: NaiveComparison | None = None
    if previous_assignments is not None and envelope.mode == "rsvp":
        naive_result = solve_seating(
            tables,
            guests,
            previous_assignments=previous_assignments,
            relaxed_rules=meta.relaxed_rules,
            config=SolverConfig(w_stay=0),
        )
        if naive_result.status in ("OPTIMAL", "FEASIBLE"):
            naive_moved = compute_moved_guests(
                tables,
                guests,
                previous_assignments,
                naive_result.assignments,
            )
            naive_violations = audit_hard_constraints(
                tables,
                guests,
                naive_result.assignments,
                meta.relaxed_rules,
            )
            naive_comparison = NaiveComparison(
                naive_moved_count=len(naive_moved),
                naive_solve_ms=naive_result.solve_ms,
                naive_hard_violations=len(naive_violations),
            )

    plan.hard_violations = len(violations)
    plan.family_splits = metrics.family_splits
    plan.warm_seat_pct = metrics.warm_seat_pct
    plan.moved = moved
    plan.moved_count = len(moved)
    plan.naive_comparison = naive_comparison

    store.save_plan(plan)
    new_version = store.update_meta_active(
        event_id=envelope.event_id,
        active_plan_id=plan.plan_id,
        expected_version=envelope.state_version,
        relaxed_rules=meta.relaxed_rules,
    )
    envelope.state_version = new_version
    return envelope.to_dict()
