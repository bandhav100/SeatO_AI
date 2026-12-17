/**
 * TypeScript contract matching shared/contract.json (contract_version 2.0.0) 100%.
 */

export const CONTRACT_VERSION = '2.0.0' as const;
export const EVENT_ID_DEFAULT = 'shaadi-2026' as const;

/* -------------------------------------------------------------------------- */
/*                                    Enums                                   */
/* -------------------------------------------------------------------------- */

export type TableZone = 'warm' | 'neutral' | 'draught';

export type FamilySide = 'bride' | 'groom' | 'mutual';

export type RsvpStatus = 'confirmed' | 'cancelled';

export type GuestCohort = 'base' | 'chaos_rsvp' | 'impossible_case' | 'manual';

export type PlanStatus = 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'UNKNOWN';

export type SolveMode = 'initial' | 'rsvp' | 'impossible' | 'relax';

export type ExecutionStatus =
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'TIMED_OUT'
  | 'ABORTED';

export type MovedReason =
  | 'new_guest'
  | 'wheelchair_rebalance'
  | 'draught_protection'
  | 'keep_apart_resolution'
  | 'family_grouping'
  | 'capacity_rebalance'
  | 'locked_table';

/* -------------------------------------------------------------------------- */
/*                               Core Schemas                                 */
/* -------------------------------------------------------------------------- */

export interface Table {
  event_id: string;
  table_id: string;
  label: string;
  capacity: number;
  wheelchair_slots: number;
  zone: TableZone;
  x: number;
  y: number;
  is_base: boolean;
}

export interface Guest {
  event_id: string;
  guest_id: string;
  name: string;
  family_id: string;
  family_name: string;
  side: FamilySide;
  is_elder: boolean;
  wheelchair: boolean;
  avoid_draught: boolean;
  prefer_warm: boolean;
  keep_apart_ids: string[];
  locked_table_id: string | null;
  rsvp_status: RsvpStatus;
  cohort: GuestCohort;
}

export interface MovedGuest {
  guest_id: string;
  name: string;
  from_table: string | null;
  to_table: string;
  reason: MovedReason;
}

export interface NaiveComparison {
  naive_moved_count: number;
  naive_solve_ms: number;
  naive_hard_violations: number;
}

export interface ConflictItem {
  code: string;
  label: string;
  guest_ids: string[];
  table_ids: string[];
  rule_key: string | null;
}

export interface RelaxationSuggestion {
  rule_key: string;
  label: string;
  impact_summary: string;
}

export interface PlanSnapshot {
  event_id: string;
  plan_id: string;
  parent_plan_id: string | null;
  execution_arn: string;
  status: PlanStatus;
  mode: SolveMode;
  solve_ms: number;
  hard_violations: number;
  family_splits: number;
  warm_seat_pct: number;
  moved_count: number;
  naive_comparison: NaiveComparison | null;
  assignments: Record<string, string>;
  moved: MovedGuest[];
  conflicts: ConflictItem[];
  suggested_relaxation: RelaxationSuggestion | null;
  created_at: string;
}

export interface MetaActive {
  event_id: string;
  active_plan_id: string | null;
  state_version: number;
  relaxed_rules: string[];
  active_execution_arn: string | null;
  updated_at: string;
}

export interface ExecutionEnvelope {
  event_id: string;
  mode: SolveMode;
  parent_plan_id: string | null;
  execution_arn: string;
  state_version: number;
  precheck_ok: boolean;
  precheck_errors: ConflictItem[];
  plan_id: string | null;
  status: PlanStatus | null;
}

/* -------------------------------------------------------------------------- */
/*                              API Responses                                 */
/* -------------------------------------------------------------------------- */

export interface AsyncExecutionAccepted {
  execution_arn: string;
  status: 'RUNNING';
  event_id: string;
  mode: SolveMode;
}

export interface StateResponse {
  tables: Table[];
  guests: Guest[];
  active_plan: PlanSnapshot | null;
  meta: MetaActive;
}

export interface ExecutionResponse {
  execution_arn: string;
  status: ExecutionStatus;
  current_state: string;
  plan: PlanSnapshot | null;
  error: string | null;
}

export interface ResetResponse {
  event_id: string;
  removed_guest_ids: string[];
  removed_table_ids: string[];
  meta: MetaActive;
}

export interface ParsedConstraintsPreview {
  event_id: string;
  raw_text: string;
  proposed_updates: Record<string, unknown>[];
  warnings: string[];
  requires_approval: boolean;
}

/* -------------------------------------------------------------------------- */
/*                              UI State Types                                */
/* -------------------------------------------------------------------------- */

export interface StepExecutionState {
  status: 'IDLE' | ExecutionStatus;
  execution_arn?: string;
  current_state: string;
  error?: string;
}

export interface ManualRuleToggles {
  enforce_keep_apart: boolean;
  enforce_wheelchair_slots: boolean;
  enforce_elder_no_draught: boolean;
  prefer_warm_for_elders: boolean;
  stability_penalty_enabled: boolean;
}

export interface NewGuestInput {
  name: string;
  side: FamilySide;
  family_name: string;
  is_elder: boolean;
  wheelchair: boolean;
  avoid_draught: boolean;
  prefer_warm: boolean;
  keep_apart_ids: string[];
  locked_table_id: string | null;
}
