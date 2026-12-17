import json
import os
import uuid
import boto3

dynamodb = boto3.resource("dynamodb")
sfn = boto3.client("stepfunctions")

TABLE_NAME = os.environ["JOBS_TABLE"]
STATE_MACHINE_ARN = os.environ["STATE_MACHINE_ARN"]
table = dynamodb.Table(TABLE_NAME)


def response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
        "body": json.dumps(body),
    }


def lambda_handler(event, context):
    route_key = event.get("routeKey", "")
    http_method = event.get("requestContext", {}).get("http", {}).get("method", "")

    if route_key == "POST /jobs" or http_method == "POST":
        body = json.loads(event.get("body") or "{}")
        job_id = str(uuid.uuid4())
        event_id = body.get("event_id", "shaadi-2026")
        mode = body.get("mode", "initial")
        parent_plan_id = body.get("parent_plan_id")
        state_version = int(body.get("state_version", 0))

        # Construct execution ARN matching Step Functions Standard format
        execution_name = f"job-{job_id}"
        execution_arn = STATE_MACHINE_ARN.replace(":stateMachine:", ":execution:") + f":{execution_name}"

        envelope = {
            "jobId": job_id,
            "event_id": event_id,
            "mode": mode,
            "parent_plan_id": parent_plan_id,
            "execution_arn": execution_arn,
            "state_version": state_version,
            "payload": body,
        }

        table.put_item(
            Item={
                "jobId": job_id,
                "status": "QUEUED",
                "payload": body,
            }
        )

        sfn.start_execution(
            stateMachineArn=STATE_MACHINE_ARN,
            name=execution_name,
            input=json.dumps(envelope),
        )

        return response(202, {"jobId": job_id, "status": "QUEUED"})

    if route_key == "GET /jobs/{jobId}" or http_method == "GET":
        path_params = event.get("pathParameters") or {}
        job_id = path_params.get("jobId")
        if not job_id:
            return response(400, {"error": "Missing jobId"})

        res = table.get_item(Key={"jobId": job_id})
        item = res.get("Item")
        if not item:
            return response(404, {"error": "Job not found"})

        return response(200, item)

    return response(400, {"error": "Unsupported route"})
