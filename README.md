# SeatO AI — Shaadi Seating Solver

A stability-aware seating optimizer for weddings and large events, built with Google OR-Tools (CP-SAT), React + TypeScript, and serverless AWS workflows.

When late RSVPs arrive or guests change plans, naïve re-solving can reshuffle nearly the entire room. SeatO AI anchors already-seated guests (`w_stay = 100`) so changes trigger minimal disruptions—typically moving **1 guest instead of 382–383** on a 400-guest hall—while surfacing unsatisfiable rule clashes via Minimal Unsatisfiable Subset (MUS) diagnosis with one-click relaxation.

- **Live App:** https://seato-ai.amplify.app
- **Demo Video (<3:00):** `[TODO: Add YouTube / Loom / Drive link]`

## Key Features

- **Stability-Aware CP-SAT Solver:** Enforces hard constraints (capacity, wheelchair slots, keep-apart pairs) and optimizes soft preferences (family grouping, warm-zone placement for elders, and minimal seat moves).
- **Late RSVP & Overflow Handling:** Supports both the 1-click `+6` Chaos RSVP scenario and manual `+ Add Guest` entries (`G901+`), persisting records in DynamoDB and automatically adding Overflow Table 41 (`T41`) when confirmed guests exceed 400.
- **Conflict Diagnosis & 1-Click Relaxation:** Detects infeasible rule combinations (`Force Impossible`), identifies the conflicting constraints, and offers automated relaxation back to a `FEASIBLE` seating plan.
- **Interactive 2D Floorplan & Inspector:** Color-coded zones (`Warm`, `Central`, `Draught`), wheelchair indicators, keep-apart arc links, relocation diff arrows, and instant Guest Search (`/` to focus, `Escape` to clear/close).
- **Demo Mode Toggle:** Header pill switch (defaults **ON** for judges). Toggle **OFF** to switch to a streamlined real-time event-day planner view (`Re-Optimize Seating`, `+ Add Guest`, Guest Search, and floorplan) without touching backend APIs.

## Measured Benchmarks

| Environment | Scenario | Solver Status | Solve Time | Moved Guests | Hard Violations |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **Live AWS Lambda** (`ap-south-1`, 3008 MB) | Initial 400-guest plan | `FEASIBLE` | 8.09 s (`8,093 ms`) | — | 0 |
| **Live AWS Lambda** (`ap-south-1`, 3008 MB) | Chaos RSVP (+6 guests + `T41`) — **Stability-Aware** | `FEASIBLE` | 8.05 s (`8,049 ms`) | **1** (`G115`: `T20 → T41`) | 0 |
| **Live AWS Lambda** (`ap-south-1`, 3008 MB) | Chaos RSVP (+6 guests + `T41`) — Naïve baseline | — | 8.05 s (`8,045 ms`) | 383 | 0 |
| **Live AWS Lambda** (`ap-south-1`, 3008 MB) | Force Impossible → Apply Relaxation | `INFEASIBLE` → `FEASIBLE` | 8.03 s (`8,025 ms`) relax | — | 3 → 0 |
| **Local** (`solver/benchmark.py`) | Chaos RSVP — **Stability-Aware** | `OPTIMAL` | 2.86 s (`2,858 ms`) | **1** | 0 |
| **Local** (`solver/benchmark.py`) | Chaos RSVP — Naïve baseline | `FEASIBLE` | 8.07 s (`8,073 ms`) | 368 | 0 |

**Result:** **99.7% fewer disruptions** compared to naïve re-solving (1 vs. 383 moved live on AWS; 1 vs. 368 locally) with 0 hard violations. Across live 3008 MB Lambda runs under the 8 s CP-SAT budget, Chaos RSVP typically finishes in **6.7–8.1 s** (1 vs. 382–383 naïve moves).

## Architecture & AWS Services

```text
React + TypeScript (AWS Amplify Hosting)
        │
        ▼
Amazon API Gateway (HTTP API) ──► API Handler Lambda (Python)
        │                                  │
        ▼                                  ▼
AWS Step Functions                Amazon DynamoDB
  ├─ ValidateConstraints            ├─ ShaadiVenues
  ├─ SolveSeating (OR-Tools)        ├─ ShaadiGuests
  ├─ DiagnoseAndRelax (MUS)         ├─ ShaadiPlans
  ├─ ComputeDiffAndSave             └─ seato-jobs
  └─ MarkJobCompleted
```

* `[TODO: Confirm final deployed AWS services list and exact resource names/sizes with Member B]`
  * **AWS Amplify Hosting** (`seato-ai`) — frontend hosting & CI/CD
  * **Amazon API Gateway (HTTP API)** — REST endpoints (`GET /state`, `GET /execution`, `POST /solve`, `POST /rsvp`, `POST /force-impossible`, `POST /relax`, `POST /reset`)
  * **AWS Step Functions** — async orchestration (on `INFEASIBLE`, branches `DiagnoseAndRelax → MarkJobCompleted`, skipping `ComputeDiffAndSave`)
  * **AWS Lambda** (Python, OR-Tools CP-SAT) — constraint validation, seating solver, MUS diagnosis, diff computation, and API handler
  * **Amazon DynamoDB** — persistent venue, guest, plan, and job state (`ap-south-1`)
  * **Amazon CloudWatch** — Lambda and execution logs

## Repository Structure

```text
SeatO_AI/
├── frontend/                  # React + TypeScript + Vite UI (Amplify root)
├── solver/                    # OR-Tools CP-SAT solver, models, seeder, benchmarks
├── infra/                     # API handler, Step Functions ASL, SAM template
├── shared/                    # Shared contract.json and mock JSON fixtures
└── .github/workflows/ci.yml   # Solver checks + frontend build CI
```

## Local Setup

### Frontend
```bash
cd frontend
npm ci
npm run dev       # Runs with local lazy-loaded mock fixtures by default
npm run build     # TypeScript check + production Vite bundle
```

To point the local frontend at the live API, set `VITE_USE_MOCK=false`, `VITE_API_URL`, and `VITE_EVENT_ID=shaadi-2026` in `frontend/.env.local`.

### Solver & Benchmarks
```bash
cd solver
pip install -r requirements.txt
python benchmark.py
```

## v2 / Roadmap

- **Custom Hall & Room Blueprint Editor:** The solver and shared contract are already venue-agnostic—each `Table` only requires `capacity`, `zone`, `wheelchair_slots`, `x`, and `y`—so conferences, classrooms, banquets, and alternate halls work out of the box via JSON. A visual drag-and-drop blueprint builder is planned for v2.
- **One-Click Guest Removal (`cancel_guest_ids`):** Both `precheck_constraints` and `solve_seating` already filter strictly on `rsvp_status == "confirmed"` with `w_stay = 100` keeping remaining guests anchored; wiring `cancel_guest_ids` through `POST /rsvp` will expose live mid-event seat freeing.
- **Natural-Language Rule Parser:** A prototype rule-parsing UI is gated to mock mode for this submission and planned for live backend integration in v2.

## AI Disclosure

AI coding and writing assistants were used during development for UI scaffolding, code reviews, QA audits, documentation drafting, and debugging support. Architecture, constraint modeling, AWS deployment, and final verification were executed and validated by the team.
