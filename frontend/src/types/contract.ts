/**
 * TypeScript contract mirroring shared/contract.json for Shaadi Seating Solver.
 */

export type Status = 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'UNKNOWN';

export type TableZone = 'warm' | 'neutral' | 'draught';

export type FamilySide = 'bride' | 'groom' | 'mutual';

export type DemoScenario = 'initial' | 'rsvp_chaos' | 'impossible' | 'custom';

export interface Guest {
  id: string;
  name: string;
  side: FamilySide;
  family_group: string;
  table_id: string | null;
  locked_table_id: string | null;
  keep_apart_ids: string[];
  wheelchair: boolean;
  is_elder: boolean;
  avoid_draught: boolean;
  prefer_warm: boolean;
  why_seated_here: string[];
  is_new_rsvp?: boolean;
}

export interface Table {
  id: string;
  label: string;
  number: number;
  capacity: number;
  zone: TableZone;
  wheelchair_slots: number;
  is_base: boolean;
  x: number;
  y: number;
}

export interface MovedGuest {
  guest_id: string;
  guest_name: string;
  from_table_id: string;
  to_table_id: string;
  reason: string;
}

export interface NaiveComparison {
  naive_moved_count: number;
  stability_moved_count: number;
  naive_solve_ms?: number;
  stability_solve_ms?: number;
  note?: string;
}

export interface SuggestedRelaxation {
  id: string;
  label: string;
  description: string;
  target_guest_id?: string;
  target_table_id?: string;
}

export interface ConflictDetail {
  message: string;
  conflicting_guest_ids: string[];
  conflicting_table_id?: string;
  suggested_relaxation: SuggestedRelaxation;
}

export interface PlanSnapshot {
  plan_id: string;
  scenario: DemoScenario;
  status: Status;
  solve_ms: number;
  hard_violations: number;
  family_splits: number;
  total_guests: number;
  moved: MovedGuest[];
  naive_comparison: NaiveComparison | null;
  tables: Table[];
  guests: Guest[];
  conflict: ConflictDetail | null;
  step_name?: string;
  timestamp: string;
}

export interface StepExecutionState {
  status: 'IDLE' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  execution_arn?: string;
  current_step: string;
  error?: string;
}

export interface SolveRequest {
  scenario: DemoScenario;
  guests?: Guest[];
  tables?: Table[];
  baseline_plan_id?: string;
  relax_constraint_id?: string;
  nl_rule?: string;
  rule_toggles?: ManualRuleToggles;
}

export interface ManualRuleToggles {
  enforce_keep_apart: boolean;
  enforce_wheelchair_slots: boolean;
  enforce_elder_no_draught: boolean;
  prefer_warm_for_elders: boolean;
  stability_penalty_enabled: boolean;
}

export interface SolveAcceptedResponse {
  executionArn: string;
  status: 'RUNNING';
  current_step?: string;
}

export interface ExecutionStatusResponse {
  executionArn: string;
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  current_step?: string;
  output?: PlanSnapshot;
  error?: string;
}

export interface NlRuleParseResponse {
  parsed_summary: string;
  confidence: number;
  is_mock_placeholder: boolean;
  suggested_patch: {
    guest_id?: string;
    avoid_draught?: boolean;
    prefer_warm?: boolean;
    keep_apart_with?: string[];
    locked_table_id?: string | null;
  };
}
