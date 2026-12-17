"""CLI loader pushing base tables, 400 base guests, and META#ACTIVE to DynamoDB."""

from __future__ import annotations

import argparse
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import boto3

from models import MetaActive
from seed_wedding import EVENT_ID, build_base_guests, build_base_tables


def _to_ddb(value: Any) -> Any:
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {str(k): _to_ddb(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_to_ddb(item) for item in value]
    return value


def load_seed_to_dynamodb(
    *,
    event_id: str,
    region: str,
    venues_table: str = "ShaadiVenues",
    guests_table: str = "ShaadiGuests",
    plans_table: str = "ShaadiPlans",
) -> None:
    """Batch-write 40 base tables, 400 base guests, and initial META#ACTIVE pointer."""
    ddb = boto3.resource("dynamodb", region_name=region)
    t_venues = ddb.Table(venues_table)
    t_guests = ddb.Table(guests_table)
    t_plans = ddb.Table(plans_table)

    tables = build_base_tables(event_id)
    guests = build_base_guests(event_id)

    with t_venues.batch_writer() as batch:
        for table in tables:
            batch.put_item(Item=_to_ddb(table.to_dict()))

    with t_guests.batch_writer() as batch:
        for guest in guests:
            batch.put_item(Item=_to_ddb(guest.to_dict()))

    now_iso = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    meta = MetaActive(
        event_id=event_id,
        active_plan_id=None,
        state_version=0,
        relaxed_rules=[],
        active_execution_arn=None,
        updated_at=now_iso,
    ).to_dict()
    meta["plan_id"] = "META#ACTIVE"
    t_plans.put_item(Item=_to_ddb(meta))

    print(
        f"Seeded {len(tables)} tables -> {venues_table}, "
        f"{len(guests)} guests -> {guests_table}, "
        f"and META#ACTIVE -> {plans_table} (event_id={event_id}, region={region})."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Load Shaadi Seating Solver seed data into AWS.")
    parser.add_argument("--event-id", default=EVENT_ID, help="Event partition key")
    parser.add_argument("--region", default="ap-south-1", help="AWS region")
    parser.add_argument("--venues-table", default="ShaadiVenues")
    parser.add_argument("--guests-table", default="ShaadiGuests")
    parser.add_argument("--plans-table", default="ShaadiPlans")
    args = parser.parse_args()

    load_seed_to_dynamodb(
        event_id=args.event_id,
        region=args.region,
        venues_table=args.venues_table,
        guests_table=args.guests_table,
        plans_table=args.plans_table,
    )


if __name__ == "__main__":
    main()
