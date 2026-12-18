import json
import os
import uuid
from datetime import datetime, timezone
from decimal import Decimal
import boto3
from boto3.dynamodb.conditions import Key

from seed_wedding import (
    build_chaos_rsvp_delta,
    build_impossible_case_delta,
    build_impossible_wheelchair_delta,
)

dynamodb = boto3.resource("dynamodb")
sfn = boto3.client("stepfunctions")
venues_tbl = dynamodb.Table(os.environ.get("VENUES_TABLE", "ShaadiVenues"))
guests_tbl = dynamodb.Table(os.environ.get("GUESTS_TABLE", "ShaadiGuests"))
plans_tbl = dynamodb.Table(os.environ.get("PLANS_TABLE", "ShaadiPlans"))
STATE_MACHINE_ARN = os.environ["STATE_MACHINE_ARN"]
DEFAULT_EVENT_ID = "shaadi-2026"

def _utc_now():
    return datetime.now(timezone.utc).isoformat()

def _to_ddb(obj):
    if isinstance(obj, float): return Decimal(str(obj))
    if isinstance(obj, dict): return {k: _to_ddb(v) for k, v in obj.items()}
    if isinstance(obj, list): return [_to_ddb(v) for v in obj]
    return obj

def _from_ddb(obj):
    if isinstance(obj, Decimal): return int(obj) if obj % 1 == 0 else float(obj)
    if isinstance(obj, dict): return {k: _from_ddb(v) for k, v in obj.items()}
    if isinstance(obj, list): return [_from_ddb(v) for v in obj]
    return obj

def response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "Content-Type,Authorization",
            "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        },
        "body": json.dumps(_from_ddb(body)),
    }

def _query_all(table, event_id):
    items, kwargs = [], {"KeyConditionExpression": Key("event_id").eq(event_id)}
    while True:
        res = table.query(**kwargs)
        items.extend(res.get("Items", []))
        if not res.get("LastEvaluatedKey"): break
        kwargs["ExclusiveStartKey"] = res["LastEvaluatedKey"]
    return items

def _get_or_init_meta(event_id):
    res = plans_tbl.get_item(Key={"event_id": event_id, "plan_id": "META#ACTIVE"})
    if res.get("Item"): return _from_ddb(res["Item"])
    return {"event_id": event_id, "active_plan_id": None, "state_version": 0, "relaxed_rules": [], "active_execution_arn": None, "updated_at": _utc_now()}

def _is_execution_running(arn):
    if not arn: return False
    try: return sfn.describe_execution(executionArn=arn).get("status") == "RUNNING"
    except Exception: return False

def _apply_delta(delta):
    with venues_tbl.batch_writer() as batch:
        for t in delta.tables: batch.put_item(Item=_to_ddb(t.to_dict()))
    with guests_tbl.batch_writer() as batch:
        for g in delta.guests: batch.put_item(Item=_to_ddb(g.to_dict()))

def _start_sfn(event_id, mode, meta):
    active_arn = meta.get("active_execution_arn")
    if _is_execution_running(active_arn):
        return response(409, {"error": "An execution is already RUNNING", "execution_arn": active_arn})
    job_id = str(uuid.uuid4())
    execution_name = f"{mode}-{job_id[:8]}"
    execution_arn = STATE_MACHINE_ARN.replace(":stateMachine:", ":execution:") + f":{execution_name}"
    next_version = int(meta.get("state_version", 0)) + 1
    envelope = {"jobId": job_id, "event_id": event_id, "mode": mode, "parent_plan_id": meta.get("active_plan_id"), "execution_arn": execution_arn, "state_version": next_version}
    sfn.start_execution(stateMachineArn=STATE_MACHINE_ARN, name=execution_name, input=json.dumps(envelope))
    meta.update({"active_execution_arn": execution_arn, "state_version": next_version, "updated_at": _utc_now()})
    plans_tbl.put_item(Item=_to_ddb({**meta, "plan_id": "META#ACTIVE"}))
    return response(202, {"execution_arn": execution_arn, "status": "RUNNING", "event_id": event_id, "mode": mode})

def _handle_request(event, context):
    method = event.get("requestContext", {}).get("http", {}).get("method", "")
    path = event.get("rawPath", "")
    route_key = event.get("routeKey", f"{method} {path}")
    query = event.get("queryStringParameters") or {}
    if method == "OPTIONS":
        return response(200, {"ok": True})
    body = {}
    if event.get("body"):
        try: body = json.loads(event["body"])
        except Exception: return response(400, {"error": "Invalid JSON body"})
    event_id = query.get("event_id") or body.get("event_id") or DEFAULT_EVENT_ID

    if route_key == "GET /state" or (method == "GET" and path.endswith("/state")):
        meta = _get_or_init_meta(event_id)
        active_plan = plans_tbl.get_item(Key={"event_id": event_id, "plan_id": meta["active_plan_id"]}).get("Item") if meta.get("active_plan_id") else None
        return response(200, {"tables": _query_all(venues_tbl, event_id), "guests": _query_all(guests_tbl, event_id), "active_plan": active_plan, "meta": meta})

    if route_key == "POST /solve" or (method == "POST" and path.endswith("/solve")):
        return _start_sfn(event_id, "initial", _get_or_init_meta(event_id))

    if route_key == "POST /rsvp" or (method == "POST" and path.endswith("/rsvp")):
        meta = _get_or_init_meta(event_id)
        if _is_execution_running(meta.get("active_execution_arn")):
            return response(409, {"error": "An execution is already RUNNING", "execution_arn": meta["active_execution_arn"]})

        manual_guests = body.get("guests") or []
        if manual_guests:
            with guests_tbl.batch_writer() as batch:
                for g in manual_guests:
                    guest_item = {
                        **g,
                        "event_id": event_id,
                        "guest_id": g.get("guest_id") or f"G-RSVP-{uuid.uuid4().hex[:6].upper()}",
                        "cohort": "manual",
                        "rsvp_status": "confirmed",
                    }
                    batch.put_item(Item=_to_ddb(guest_item))

            all_guests = _query_all(guests_tbl, event_id)
            confirmed_count = sum(1 for g in all_guests if g.get("rsvp_status", "confirmed") == "confirmed")
            all_tables = _query_all(venues_tbl, event_id)
            if confirmed_count > 400 and not any(t.get("table_id") == "T41" for t in all_tables):
                venues_tbl.put_item(Item=_to_ddb({
                    "event_id": event_id,
                    "table_id": "T41",
                    "label": "Table 41 (Overflow)",
                    "capacity": 10,
                    "zone": "neutral",
                    "wheelchair_slots": 2,
                    "x": 920,
                    "y": 520,
                    "is_base": False,
                }))
        else:
            _apply_delta(build_chaos_rsvp_delta(event_id))

        return _start_sfn(event_id, "rsvp", meta)

    if route_key == "POST /force-impossible" or (method == "POST" and path.endswith("/force-impossible")):
        meta = _get_or_init_meta(event_id)
        if _is_execution_running(meta.get("active_execution_arn")):
            return response(409, {"error": "An execution is already RUNNING", "execution_arn": meta["active_execution_arn"]})
        preset = body.get("preset", "impossible_case")
        _apply_delta(build_impossible_wheelchair_delta(event_id) if preset == "impossible_wheelchair" else build_impossible_case_delta(event_id))
        return _start_sfn(event_id, "impossible", meta)

    if route_key == "POST /relax" or (method == "POST" and path.endswith("/relax")):
        rule_key = body.get("rule_key")
        if not rule_key: return response(400, {"error": "Missing rule_key"})
        meta = _get_or_init_meta(event_id)
        if _is_execution_running(meta.get("active_execution_arn")):
            return response(409, {"error": "An execution is already RUNNING", "execution_arn": meta["active_execution_arn"]})
        rules = list(meta.get("relaxed_rules") or [])
        if rule_key not in rules: rules.append(rule_key)
        meta["relaxed_rules"] = rules
        return _start_sfn(event_id, "relax", meta)

    if route_key == "GET /execution" or (method == "GET" and path.endswith("/execution")):
        arn = query.get("arn")
        if not arn: return response(400, {"error": "Missing arn query parameter"})
        try: desc = sfn.describe_execution(executionArn=arn)
        except Exception as e: return response(404, {"error": str(e)})
        status, current_state = desc.get("status", "RUNNING"), "Starting"
        try:
            for ev in sfn.get_execution_history(executionArn=arn, reverseOrder=True, maxResults=10).get("events", []):
                if ev.get("stateEnteredEventDetails", {}).get("name"):
                    current_state = ev["stateEnteredEventDetails"]["name"]
                    break
        except Exception: pass
        plan = None
        if status == "SUCCEEDED":
            meta = _get_or_init_meta(event_id)
            if meta.get("active_plan_id"):
                plan = plans_tbl.get_item(Key={"event_id": event_id, "plan_id": meta["active_plan_id"]}).get("Item")
        err = (desc.get("cause") or desc.get("error")) if status in ("FAILED", "TIMED_OUT", "ABORTED") else None
        return response(200, {"execution_arn": arn, "status": status, "current_state": current_state, "plan": plan, "error": err})

    if route_key == "POST /reset" or (method == "POST" and path.endswith("/reset")):
        rem_g, rem_t = [], []
        with guests_tbl.batch_writer() as batch:
            for g in _query_all(guests_tbl, event_id):
                if g.get("cohort", "base") != "base":
                    batch.delete_item(Key={"event_id": event_id, "guest_id": g["guest_id"]})
                    rem_g.append(g["guest_id"])
        with venues_tbl.batch_writer() as batch:
            for t in _query_all(venues_tbl, event_id):
                if not t.get("is_base", True):
                    batch.delete_item(Key={"event_id": event_id, "table_id": t["table_id"]})
                    rem_t.append(t["table_id"])
        meta = {"event_id": event_id, "active_plan_id": None, "state_version": 0, "relaxed_rules": [], "active_execution_arn": None, "updated_at": _utc_now()}
        plans_tbl.put_item(Item=_to_ddb({**meta, "plan_id": "META#ACTIVE"}))
        return response(200, {"event_id": event_id, "removed_guest_ids": rem_g, "removed_table_ids": rem_t, "meta": meta})

    return response(404, {"error": f"Unsupported route: {route_key}"})

def lambda_handler(event, context):
    try:
        return _handle_request(event, context)
    except Exception as exc:
        print(f"Unhandled error: {exc}")
        return response(500, {"error": "Internal server error", "detail": str(exc)})
