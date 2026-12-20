<div align="center">
  <img src="assets/logo.png" alt="SeatO AI Logo" width="180" />

  <h1>SeatO AI — Shaadi Seating Solver</h1>

  <p>
    <strong>Stability-aware seating optimization for weddings and large events.</strong><br/>
    Built with Google OR-Tools (CP-SAT), React + TypeScript, and serverless AWS workflows.
  </p>

  <p>
    <a href="https://seato-ai.amplify.app"><img src="https://img.shields.io/badge/Live_Demo-Amplify-FF9900?style=for-the-badge&logo=awsamplify&logoColor=white" alt="Live Demo" /></a>
    <img src="https://img.shields.io/badge/Solver-Google_OR--Tools_CP--SAT-4285F4?style=for-the-badge&logo=google&logoColor=white" alt="OR-Tools" />
    <img src="https://img.shields.io/badge/Frontend-React_+_TypeScript-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React + TypeScript" />
    <img src="https://img.shields.io/badge/Backend-AWS_Serverless-232F3E?style=for-the-badge&logo=amazonaws&logoColor=white" alt="AWS Serverless" />
  </p>

  <p>
    <a href="https://seato-ai.amplify.app"><strong>Launch Live App</strong></a> •
    <a href="#-demo-video"><strong>Demo Video (<3:00)</strong></a> •
    <a href="#-measured-benchmarks"><strong>Benchmarks</strong></a> •
    <a href="#-architecture--aws-services"><strong>Architecture</strong></a>
  </p>
</div>

---

## 📖 Overview

When late RSVPs arrive or guests change plans, naïve re-solving can reshuffle nearly the entire banquet hall. **SeatO AI** anchors already-seated guests (`w_stay = 100`) so changes trigger minimal disruptions—typically moving **1 guest instead of 382–383** on a 400-guest hall—while surfacing unsatisfiable rule clashes via **Minimal Unsatisfiable Subset (MUS)** diagnosis with one-click relaxation.

- **Live App:** [https://seato-ai.amplify.app](https://seato-ai.amplify.app)
- **Demo Video (<3:00):** `[TODO: Add YouTube / Loom / Drive link]`

---

## ✨ Key Features

- **Stability-Aware CP-SAT Solver:** Enforces hard constraints (capacity, wheelchair slots, keep-apart pairs) and optimizes soft preferences (family grouping, warm-zone placement for elders, and minimal seat moves).
- **Late RSVP & Overflow Handling:** Supports both the 1-click `+6` Chaos RSVP scenario and manual `+ Add Guest` entries (`G901+`), persisting records in DynamoDB and automatically adding Overflow Table 41 (`T41`) when confirmed guests exceed 400.
- **Conflict Diagnosis & 1-Click Relaxation:** Detects infeasible rule combinations (`Force Impossible`), identifies the conflicting constraints, and offers automated relaxation back to a `FEASIBLE` seating plan.
- **Interactive 2D Floorplan & Inspector:** Color-coded zones (`Warm`, `Central`, `Draught`), wheelchair indicators, keep-apart arc links, relocation diff arrows, and instant Guest Search (`/` to focus, `Escape` to clear/close).
- **Demo Mode Toggle:** Header pill switch (defaults **ON** for judges). Toggle **OFF** to switch to a streamlined real-time event-day planner view (`Re-Optimize Seating`, `+ Add Guest`, Guest Search, and floorplan) without touching backend APIs.

---

## 📊 Measured Benchmarks

> **Result:** **99.7% fewer disruptions** compared to naïve re-solving (**1 vs. 383** moved live on AWS; **1 vs. 368** locally) with **0 hard violations**. Across live 3008 MB Lambda runs under the 8 s CP-SAT budget, Chaos RSVP typically finishes in **6.7–8.1 s** (1 vs. 382–383 naïve moves).

| Environment | Scenario | Solver Status | Solve Time | Moved Guests | Hard Violations |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Live AWS Lambda** (`ap-south-1`, 3008 MB) | Initial 400-guest plan | `FEASIBLE` | 8.09 s (`8,093 ms`) | — | 0 |
| **Live AWS Lambda** (`ap-south-1`, 3008 MB) | Chaos RSVP (+6 guests + `T41`) — **Stability-Aware** | `FEASIBLE` | 8.05 s (`8,049 ms`) | **1** (`G115`: `T20 → T41`) | 0 |
| **Live AWS Lambda** (`ap-south-1`, 3008 MB) | Chaos RSVP (+6 guests + `T41`) — Naïve baseline | — | 8.05 s (`8,045 ms`) | 383 | 0 |
| **Live AWS Lambda** (`ap-south-1`, 3008 MB) | Force Impossible → Apply Relaxation | `INFEASIBLE` → `FEASIBLE` | 8.03 s (`8,025 ms`) relax | — | 3 → 0 |
| **Local** (`solver/benchmark.py`) | Chaos RSVP — **Stability-Aware** | `OPTIMAL` | 2.86 s (`2,858 ms`) | **1** | 0 |
| **Local** (`solver/benchmark.py`) | Chaos RSVP — Naïve baseline | `FEASIBLE` | 8.07 s (`8,073 ms`) | 368 | 0 |

---

## 🏗️ Architecture & AWS Services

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
