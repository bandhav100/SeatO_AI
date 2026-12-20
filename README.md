# SeatO AI — Serverless Wedding Seating Optimizer

[](https://seato-ai.amplify.app/)
[](https://youtu.be/848tXai77W0)
[AWS Serverless](https://www.google.com/search?q=https%3A%2F%2Faws.amazon.com%2F)
[Google OR-Tools](https://www.google.com/search?q=https%3A%2F%2Fdevelopers.google.com%2Foptimization)

> **Constraint-driven, stability-aware wedding seating optimization for 400+ guests—built by Team Vikings (`665YGB`) for WeMakeDevs AWS Winter Hacks 2026.**

- **Live App (zero login required):** [https://seato-ai.amplify.app/](https://seato-ai.amplify.app/)
- **Demo Video (2:20 HD):** [https://youtu.be/848tXai77W0](https://youtu.be/848tXai77W0)
- **Repository:** [https://github.com/bandhav100/SeatO_AI](https://github.com/bandhav100/SeatO_AI)

---

## The Problem

Seating 400+ guests across 40 tables at an Indian winter wedding or large banquet is far more than filling chairs:

- **Elders** must stay away from freezing draught doors and near warm heater zones.
- **Wheelchair guests** require accessible seating slots.
- **Families** should stay grouped together, while **rival relatives** must be kept strictly apart.

Worse, when surprise late VIP RSVPs arrive hours before dinner, standard re-solvers reshuffle hundreds of guests across the hall—invalidating printed place cards, table charts, and hospitality prep.

## What SeatO AI Does

- **Guaranteed Zero-Violation Initial Seating:** Uses Google OR-Tools CP-SAT with greedy warm-start hints and `symmetry_level=0` to seat 400 confirmed guests across 40 tables in ~8 seconds with **0 hard constraint violations**.
- **Stability-Aware Late RSVP Re-Solving (`w_stay = 100`):** When 6 late VIP guests arrive—or when planners add live custom guests via **+ Add Guest**—SeatO AI opens overflow **Table 41 (`T41`)** and minimizes disruption, moving only **1–4 guests** instead of **381–383 guests** in a naïve re-solve (**99.0%–99.7% fewer disruptions**). Changes are rendered with animated floorplan relocation arrows (`DiffArrows`) and a live Naïve vs. Stability comparison chart.
- **Explainable Conflict Diagnosis (2-Stage MUS) & 1-Click Relaxation:** When conflicting rules make a seating plan mathematically impossible (for example, two guests pinned to `T41` with a mutual keep-apart rule), Stage 1 runs a `<10 ms` arithmetic precheck and Stage 2 computes a **Minimal Unsatisfiable Subset (MUS)** (`cp_model_presolve=False`) to pinpoint the exact conflicting rules and propose a ranked 1-click relaxation that restores feasibility with 0 violations.
- **Light-Hospitality Floorplan & Demo Mode:** Interactive 2D architectural SVG banquet hall with Warm/Draught zones, table inspection drawers, live guest search, and a **Demo Mode** toggle (default ON for judges; OFF for clean event-day planning).

## Live AWS Benchmarks (`ap-south-1`, 3008 MB Lambda)

| Scenario | Solver Status | Live Runtime | Hard Violations | Guests Displaced |
| :--- | :--- | ---: | ---: | :--- |
| Initial Seating (400 guests, 40 tables) | `FEASIBLE` | `8.05–8.10 s` | `0` | N/A (initial plan) |
| Late VIP RSVP Re-Solve (406 guests, `w_stay = 100`, overflow `T41`) | `OPTIMAL` / `FEASIBLE` | `6.66–8.05 s` | `0` | **1–4 moved** vs. 381–383 naïve (**99.0%–99.7% fewer**) |
| Impossible Rules (`POST /force-impossible`) | `INFEASIBLE` (3-item MUS) | `<10 ms` precheck + MUS | Diagnosed | Identifies `KEEP_APART_CONFLICT` + 2 `LOCKED_TABLE_PIN` on `T41` |
| 1-Click Relaxation (`POST /relax`) | `FEASIBLE` | ~8 s | `0` | Feasibility restored automatically |

## Serverless AWS Architecture

All backend compute and state orchestration run serverlessly in `ap-south-1`. Step Functions passes compact `< 2 KB` execution envelopes between stages while full venue, guest, and plan state resides in DynamoDB with optimistic `state_version` locking (`META#ACTIVE`).

```mermaid
flowchart LR
    UI["React + Vite Frontend (AWS Amplify)"] --> APIGW["Amazon API Gateway (HTTP API)"]
    APIGW --> APIH["AWS Lambda: seato-api-handler"]
    APIH --> DDB["Amazon DynamoDB (4 Tables)"]
    APIH --> SFN["AWS Step Functions (seato-workflow)"]

    subgraph Workflow["Step Functions Conditional Pipeline"]
        V["ValidateConstraints (Lambda / ECR)"] --> S["SolveSeating (CP-SAT Lambda / ECR)"]
        S -->|Feasible| D["ComputeDiffAndSave (Lambda / ECR)"]
        S -->|Infeasible| R["DiagnoseAndRelax (MUS Lambda / ECR)"]
    end

    SFN --> V
    D --> DDB
    R --> DDB
```

### AWS Services & Open Source Stack

| Component | Service / Tool | Role in SeatO AI |
| :--- | :--- | :--- |
| **Frontend Hosting** | AWS Amplify Hosting | Continuous GitHub deployments from `main` and automated PR preview builds |
| **API Layer** | Amazon API Gateway (HTTP API) | Exposes 7 contract routes with CORS configured for Amplify origins |
| **API Router Lambda** | AWS Lambda (`seato-api-handler`) | Request routing, manual guest persistence (`POST /rsvp`), auto-overflow `T41` provisioning, and `409` concurrency guards |
| **Solver Lambdas** | AWS Lambda Container Images (3008 MB) | 4 functions (`seato-validate-constraints`, `seato-solve-seating`, `seato-diagnose-relax`, `seato-compute-diff`) sharing one immutable ECR image via `ImageConfig.Command` |
| **Container Registry** | Amazon ECR (`shaadi-solver:latest`) | `linux/amd64` image built on `public.ecr.aws/lambda/python:3.12` bundling `ortools==9.11.4210` and `boto3` |
| **Orchestration** | AWS Step Functions (`seato-workflow`) | Conditional state machine defined in Amazon States Language (`infra/state_machine.asl.json`) |
| **State & Locking** | Amazon DynamoDB | 4 tables: `ShaadiVenues`, `ShaadiGuests`, `ShaadiPlans` (`META#ACTIVE` optimistic locking), and `seato-jobs` (polling) |
| **IaC & SDK** | AWS SAM & `boto3` | Infrastructure templates (`infra/template.yaml`) and Python AWS SDK across API and solver stages |

## API Contract (`shared/contract.json` v2.0.0)

| Method & Route | Description |
| :--- | :--- |
| `GET /state` | Returns active venue layout, confirmed guests, current seating plan, and `state_version` |
| `GET /execution` | Polls Step Functions job status and results from `seato-jobs` |
| `POST /solve` | Triggers initial or full CP-SAT seating solve via `seato-workflow` |
| `POST /rsvp` | Persists late VIPs or manual custom guests, provisions overflow `T41` when >400 guests, and runs stability-aware re-solve (`w_stay = 100`) |
| `POST /force-impossible` | Injects conflicting pin + keep-apart constraints on `T41` to demonstrate 2-stage MUS diagnosis |
| `POST /relax` | Applies a selected ranked relaxation proposal and re-solves to 0 violations |
| `POST /reset` | Resets the active wedding state cleanly for fresh runs |

## Repository Structure

```text
SeatO_AI/
├── solver/                     # Google OR-Tools CP-SAT engine & Lambda adapters
│   ├── models.py               # Typed Pydantic/domain schemas
│   ├── solver.py               # Stage 1 precheck, CP-SAT warm-start, Stage 2 MUS & relaxation
│   ├── diff.py                 # Independent hard-constraint auditor & disruption diffing
│   ├── handler.py              # 4 AWS Step Functions Lambda entrypoints
│   ├── seed_wedding.py         # 400-guest Indian winter wedding dataset generator
│   ├── load_seed.py            # DynamoDB seed loader
│   ├── benchmark.py            # Local & stability benchmark harness
│   └── tests/                  # Pytest unit & invariant test suite
├── frontend/                   # React + TypeScript + Vite interactive floorplan app
│   └── src/api/client.ts       # Typed HTTP API polling client & live-mode guards
├── infra/                      # Serverless AWS infrastructure & containerization
│   ├── template.yaml           # AWS SAM infrastructure template
│   ├── state_machine.asl.json  # Step Functions ASL definition
│   ├── api_handler.py          # API Gateway Lambda handler (7 routes + 409 locking)
│   └── Dockerfile              # Lambda Python 3.12 container image for OR-Tools
├── shared/
│   └── contract.json           # Locked v2.0.0 API contract & measured mock fixtures
└── .github/workflows/ci.yml    # Solver CI (ruff, mypy --strict, pytest) & Frontend CI
```

## Local Development & Verification

### 1. Solver Checks & Tests

```bash
# Lint, strict type-check, and run solver unit tests
ruff check .
mypy --strict .
pytest
```

### 2. Frontend Development

```bash
cd frontend
npm install
npm run dev
```

### 3. Building the AWS Lambda Container Image

Docker Desktop's default BuildKit OCI image index and provenance/SBOM attestations are rejected by AWS Lambda. Build explicitly for `linux/amd64` with attestations disabled:

```bash
docker build \
  --platform linux/amd64 \
  --provenance=false \
  --sbom=false \
  -t shaadi-solver:latest \
  -f infra/Dockerfile .
```

## Future Roadmap (v2)

Because the CP-SAT solver is already venue-agnostic, v2 extends the same AWS Step Functions pipeline with:

- **Unstructured Guest-List Ingestion:** Parse messy PDFs and Google Docs directly into structured guest and constraint JSON using **Amazon Textract** and **Amazon Bedrock**.
- **Custom Venue Blueprints:** Allow event planners to upload or sketch custom banquet hall layouts with configurable heater, draught, and accessibility zones.

## Team Vikings (`665YGB`)

| Member | Role & Contributions | Profiles |
| :--- | :--- | :--- |
| **Venkata Manideep Ippagunta** *(Team Leader)* | Architected OR-Tools CP-SAT solver, stability objective (`w_stay = 100`), greedy warm-start + `symmetry_level=0`, 2-stage MUS & 1-click relaxation, independent auditor (`solver/diff.py`), 4 Step Functions Lambda adapters, v2.0.0 API contract, Dockerfile & Solver CI, live AWS E2E verification, and Light Hospitality UI redesign | [GitHub](https://github.com/manideepippagunta) · [LinkedIn](https://www.linkedin.com/in/ippagunta-manideep-17124a331) |
| **Yama Ram Charan** | Built React + TypeScript + Vite interactive floorplan, API polling client (`frontend/src/api/client.ts`), animated relocation arrows (`DiffArrows`), guest search/inspection drawers, Demo Mode toggle, live-mode QA hardening, Frontend CI, and AWS Amplify Hosting | [GitHub](https://github.com/ramcharanyama) · [LinkedIn](https://www.linkedin.com/in/yama-ram-charan-4a8a4533b) |
| **Bandhav Arugonda** | Provisioned and deployed the serverless AWS stack in `ap-south-1` (ECR, 4 solver Lambdas, Step Functions, 4 DynamoDB tables, HTTP API Gateway + CORS) and built `infra/api_handler.py` (7 contract routes, 409 concurrency guards, live guest persistence, auto-overflow `T41`) | [GitHub](https://github.com/bandhav100) · [LinkedIn](https://www.linkedin.com/in/bandhav-a-048a7033b/) |

## AI Tool Disclosure

We used **Antigravity** and **Gemini** during development for code scaffolding, TypeScript/Python debugging, UI polish, and documentation drafting. All solver logic, AWS infrastructure, CI tests, and live end-to-end benchmarks were verified by our team.
