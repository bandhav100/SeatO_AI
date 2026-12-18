import {
  type AsyncExecutionAccepted,
  type ExecutionResponse,
  type Guest,
  type ManualRuleToggles,
  type NewGuestInput,
  type ParsedConstraintsPreview,
  type PlanSnapshot,
  type ResetResponse,
  type StateResponse,
} from '../types/contract';
import { auditPlanSnapshot, seatManualGuestInMock } from '../utils/seating';

/**
 * Default to local mock mode so the demo runs standalone without deployed AWS infra.
 * Set USE_MOCK = false and configure VITE_API_URL at build/runtime to connect to API Gateway.
 */
export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
export const EVENT_ID = import.meta.env.VITE_EVENT_ID || 'shaadi-2026';

export const POLL_INTERVAL_MS = 750;
export const POLL_TIMEOUT_MS = 90_000;

const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

export interface RequestOptions {
  eventId?: string;
  onStepUpdate?: (currentState: string, arn: string) => void;
  signal?: AbortSignal;
}

async function cloneInitialState(): Promise<StateResponse> {
  const { default: mockInitialRaw } = await import('../../../shared/mock_initial_plan.json');
  return structuredClone(mockInitialRaw) as StateResponse;
}

async function cloneDiffState(): Promise<StateResponse> {
  const { default: mockDiffRaw } = await import('../../../shared/mock_diff_plan.json');
  return structuredClone(mockDiffRaw) as StateResponse;
}

async function cloneConflictPlan(): Promise<PlanSnapshot> {
  const { default: mockConflictRaw } = await import('../../../shared/mock_conflict.json');
  return structuredClone(mockConflictRaw) as PlanSnapshot;
}

function buildImpossibleVipGuests(eventId: string): Guest[] {
  return [
    {
      event_id: eventId,
      guest_id: 'G407',
      name: 'Prakash Luthra (VIP)',
      family_id: 'F52',
      family_name: 'Luthra',
      side: 'groom',
      is_elder: true,
      wheelchair: false,
      avoid_draught: true,
      prefer_warm: true,
      keep_apart_ids: ['G408'],
      locked_table_id: 'T41',
      rsvp_status: 'confirmed',
      cohort: 'impossible_case',
    },
    {
      event_id: eventId,
      guest_id: 'G408',
      name: 'Devendra Luthra (VIP)',
      family_id: 'F52',
      family_name: 'Luthra',
      side: 'groom',
      is_elder: true,
      wheelchair: false,
      avoid_draught: true,
      prefer_warm: true,
      keep_apart_ids: ['G407'],
      locked_table_id: 'T41',
      rsvp_status: 'confirmed',
      cohort: 'impossible_case',
    },
  ];
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Polling aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Polling aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function assertApiConfigured(): string {
  if (!API_BASE_URL) {
    throw new Error(
      'VITE_API_URL is not configured. Set VITE_API_URL or keep USE_MOCK = true.'
    );
  }
  return API_BASE_URL;
}

async function simulateMockSteps(
  steps: string[],
  arn: string,
  onStepUpdate?: (currentState: string, arn: string) => void,
  signal?: AbortSignal
): Promise<void> {
  for (const step of steps) {
    onStepUpdate?.(step, arn);
    await sleep(150, signal);
  }
}

/**
 * Polls GET /execution?arn=... every 750ms until the Step Functions workflow reaches a terminal state
 * or exceeds POLL_TIMEOUT_MS.
 */
export async function pollExecution(
  arn: string,
  onStepUpdate?: (currentState: string, arn: string) => void,
  signal?: AbortSignal
): Promise<ExecutionResponse> {
  const baseUrl = assertApiConfigured();
  const startMs = Date.now();

  while (Date.now() - startMs <= POLL_TIMEOUT_MS) {
    if (signal?.aborted) {
      throw new DOMException('Polling aborted', 'AbortError');
    }

    const url = `${baseUrl}/execution?arn=${encodeURIComponent(arn)}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => response.statusText);
      throw new Error(`Execution poll failed (${response.status}): ${detail}`);
    }

    const payload = (await response.json()) as ExecutionResponse;
    if (payload.current_state) {
      onStepUpdate?.(payload.current_state, payload.execution_arn);
    }

    if (payload.status === 'SUCCEEDED') {
      return payload;
    }

    if (
      payload.status === 'FAILED' ||
      payload.status === 'TIMED_OUT' ||
      payload.status === 'ABORTED'
    ) {
      throw new Error(payload.error || `Step Functions execution ${payload.status}.`);
    }

    await sleep(POLL_INTERVAL_MS, signal);
  }

  throw new Error(
    `Execution polling timed out after ${Math.round(POLL_TIMEOUT_MS / 1000)}s.`
  );
}

async function postAsyncAndPoll(
  path: string,
  body: Record<string, unknown>,
  options?: RequestOptions
): Promise<{ execution: ExecutionResponse; state: StateResponse }> {
  const baseUrl = assertApiConfigured();
  const eventId = options?.eventId ?? EVENT_ID;

  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    signal: options?.signal,
  });

  if (response.status === 409) {
    const detail = await response.text().catch(() => 'Execution already running');
    throw new Error(`Conflict (409): ${detail}`);
  }

  if (response.status !== 202 && !response.ok) {
    const detail = await response.text().catch(() => response.statusText);
    throw new Error(`Request to ${path} failed (${response.status}): ${detail}`);
  }

  const accepted = (await response.json()) as AsyncExecutionAccepted;
  if (!accepted.execution_arn) {
    throw new Error(`${path} response missing execution_arn.`);
  }

  options?.onStepUpdate?.('Starting...', accepted.execution_arn);
  const execution = await pollExecution(
    accepted.execution_arn,
    options?.onStepUpdate,
    options?.signal
  );

  const state = await fetchState({ eventId, signal: options?.signal });
  if (execution.plan) {
    state.active_plan = execution.plan;
  }

  return { execution, state };
}

/**
 * GET /state?event_id=...
 */
export async function fetchState(options?: RequestOptions): Promise<StateResponse> {
  if (USE_MOCK) {
    return cloneInitialState();
  }

  const baseUrl = assertApiConfigured();
  const eventId = options?.eventId ?? EVENT_ID;
  const response = await fetch(`${baseUrl}/state?event_id=${encodeURIComponent(eventId)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: options?.signal,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => response.statusText);
    throw new Error(`GET /state failed (${response.status}): ${detail}`);
  }

  return (await response.json()) as StateResponse;
}

/**
 * POST /solve { event_id, mode: "initial" } -> loads mock_initial_plan.json when USE_MOCK=true
 */
export async function solveInitialPlan(options?: RequestOptions): Promise<StateResponse> {
  const eventId = options?.eventId ?? EVENT_ID;

  if (USE_MOCK) {
    const initialState = await cloneInitialState();
    const arn =
      initialState.active_plan?.execution_arn ??
      'arn:aws:states:ap-south-1:000000000000:execution:shaadi:mock-initial';
    await simulateMockSteps(
      ['PrecheckConstraints', 'RunORToolsSolver', 'AuditAndPersist'],
      arn,
      options?.onStepUpdate,
      options?.signal
    );
    return initialState;
  }

  const { state } = await postAsyncAndPoll(
    '/solve',
    { event_id: eventId, mode: 'initial' },
    options
  );
  return state;
}

/**
 * POST /rsvp { event_id, preset: "chaos_rsvp" } -> loads mock_diff_plan.json when USE_MOCK=true
 */
export async function triggerRsvpChaos(options?: RequestOptions): Promise<StateResponse> {
  const eventId = options?.eventId ?? EVENT_ID;

  if (USE_MOCK) {
    const diffState = await cloneDiffState();
    const arn =
      diffState.active_plan?.execution_arn ??
      'arn:aws:states:ap-south-1:000000000000:execution:shaadi:mock-rsvp';
    await simulateMockSteps(
      [
        'PrecheckConstraints',
        'AddTable41AndRsvps',
        'StabilityAwareSolve',
        'NaiveBaselineCompare',
        'AuditAndPersist',
      ],
      arn,
      options?.onStepUpdate,
      options?.signal
    );
    return diffState;
  }

  const { state } = await postAsyncAndPoll(
    '/rsvp',
    { event_id: eventId, preset: 'chaos_rsvp' },
    options
  );
  return state;
}

/**
 * POST /force-impossible { event_id, preset: "impossible_case" } -> loads mock_conflict.json when USE_MOCK=true
 */
export async function forceImpossibleConstraint(
  options?: RequestOptions
): Promise<StateResponse> {
  const eventId = options?.eventId ?? EVENT_ID;

  if (USE_MOCK) {
    const [conflictPlan, diffBase] = await Promise.all([
      cloneConflictPlan(),
      cloneDiffState(),
    ]);
    const vipGuests = buildImpossibleVipGuests(eventId);
    const existingIds = new Set(diffBase.guests.map((g) => g.guest_id));
    const mergedGuests = [
      ...diffBase.guests,
      ...vipGuests.filter((g) => !existingIds.has(g.guest_id)),
    ];

    await simulateMockSteps(
      ['PrecheckConstraints', 'RunORToolsSolver', 'DiagnoseAndRelax'],
      conflictPlan.execution_arn,
      options?.onStepUpdate,
      options?.signal
    );

    return {
      tables: diffBase.tables,
      guests: mergedGuests,
      active_plan: conflictPlan,
      meta: {
        ...diffBase.meta,
        active_plan_id: conflictPlan.plan_id,
        state_version: diffBase.meta.state_version + 1,
        active_execution_arn: null,
        updated_at: conflictPlan.created_at,
      },
    };
  }

  const { state } = await postAsyncAndPoll(
    '/force-impossible',
    { event_id: eventId, preset: 'impossible_case' },
    options
  );
  return state;
}

/**
 * POST /relax { event_id, rule_key } -> applies suggested relaxation & re-solves
 */
export async function applyRelaxation(
  ruleKey: string,
  currentState: StateResponse,
  options?: RequestOptions
): Promise<StateResponse> {
  const eventId = options?.eventId ?? EVENT_ID;

  if (USE_MOCK) {
    const diffState = await cloneDiffState();
    const arn = `arn:aws:states:ap-south-1:000000000000:execution:shaadi:mock-relax-${Date.now()}`;

    await simulateMockSteps(
      ['PersistRelaxation', 'StabilityAwareSolve', 'AuditAndPersist'],
      arn,
      options?.onStepUpdate,
      options?.signal
    );

    const relaxedRules = Array.from(
      new Set([...currentState.meta.relaxed_rules, ruleKey])
    );
    const vipGuests = buildImpossibleVipGuests(eventId);
    const guestMap = new Map(diffState.guests.map((g) => [g.guest_id, g]));
    for (const vip of vipGuests) {
      if (!guestMap.has(vip.guest_id)) {
        guestMap.set(vip.guest_id, vip);
      }
    }

    const basePlan = diffState.active_plan!;
    const nextAssignments = {
      ...basePlan.assignments,
      G407: 'T41',
      G408: 'T41',
    };

    const nextPlan: PlanSnapshot = {
      ...basePlan,
      plan_id: `PLAN#RELAX#${Date.now()}`,
      parent_plan_id: currentState.active_plan?.plan_id ?? basePlan.plan_id,
      execution_arn: arn,
      status: 'OPTIMAL',
      mode: 'relax',
      solve_ms: 412,
      hard_violations: 0,
      conflicts: [],
      suggested_relaxation: null,
      assignments: nextAssignments,
      moved: [
        ...basePlan.moved,
        {
          guest_id: 'G407',
          name: 'Prakash Luthra (VIP)',
          from_table: null,
          to_table: 'T41',
          reason: 'locked_table',
        },
        {
          guest_id: 'G408',
          name: 'Devendra Luthra (VIP)',
          from_table: null,
          to_table: 'T41',
          reason: 'locked_table',
        },
      ],
      moved_count: basePlan.moved.length + 2,
      created_at: new Date().toISOString(),
    };

    return {
      tables: diffState.tables,
      guests: Array.from(guestMap.values()),
      active_plan: nextPlan,
      meta: {
        ...diffState.meta,
        active_plan_id: nextPlan.plan_id,
        state_version: currentState.meta.state_version + 1,
        relaxed_rules: relaxedRules,
        active_execution_arn: null,
        updated_at: nextPlan.created_at,
      },
    };
  }

  const { state } = await postAsyncAndPoll(
    '/relax',
    { event_id: eventId, rule_key: ruleKey },
    options
  );
  return state;
}

/**
 * POST /reset { event_id } -> resets cleanly to 40 base tables & initial plan
 */
export async function resetDemo(options?: RequestOptions): Promise<StateResponse> {
  const eventId = options?.eventId ?? EVENT_ID;

  if (USE_MOCK) {
    const initialState = await cloneInitialState();
    const arn =
      initialState.active_plan?.execution_arn ??
      'arn:aws:states:ap-south-1:000000000000:execution:shaadi:mock-reset';
    await simulateMockSteps(
      ['ResetState', 'LoadInitialSnapshot'],
      arn,
      options?.onStepUpdate,
      options?.signal
    );
    return initialState;
  }

  const baseUrl = assertApiConfigured();
  const response = await fetch(`${baseUrl}/reset`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ event_id: eventId }),
    signal: options?.signal,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => response.statusText);
    throw new Error(`POST /reset failed (${response.status}): ${detail}`);
  }

  const resetPayload = (await response.json()) as ResetResponse;
  const freshState = await fetchState({ eventId, signal: options?.signal });
  freshState.meta = resetPayload.meta;
  return freshState;
}

/**
 * Add a manual guest from RuleDrawer and re-solve / re-audit.
 */
export async function addGuestAndReSolve(
  currentState: StateResponse,
  input: NewGuestInput,
  ruleToggles: ManualRuleToggles,
  options?: RequestOptions
): Promise<StateResponse> {
  const eventId = options?.eventId ?? EVENT_ID;

  const nextNumericId =
    currentState.guests.reduce((max, g) => {
      const n = Number.parseInt(g.guest_id.replace(/\D+/g, ''), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 900) + 1;

  const newGuest: Guest = {
    event_id: eventId,
    guest_id: `G${String(nextNumericId).padStart(3, '0')}`,
    name: input.name.trim(),
    family_id: `F${String(60 + nextNumericId).padStart(2, '0')}`,
    family_name:
      input.family_name.trim() || input.name.trim().split(' ').slice(-1)[0] || 'Guest',
    side: input.side,
    is_elder: input.is_elder,
    wheelchair: input.wheelchair,
    avoid_draught: input.avoid_draught,
    prefer_warm: input.prefer_warm,
    keep_apart_ids: input.keep_apart_ids,
    locked_table_id: input.locked_table_id,
    rsvp_status: 'confirmed',
    cohort: 'manual',
  };

  if (USE_MOCK) {
    const arn = `arn:aws:states:ap-south-1:000000000000:execution:shaadi:mock-manual-${Date.now()}`;
    await simulateMockSteps(
      ['PrecheckConstraints', 'StabilityAwareSolve', 'AuditAndPersist'],
      arn,
      options?.onStepUpdate,
      options?.signal
    );

    const basePlan = currentState.active_plan ?? (await cloneInitialState()).active_plan!;
    const { guests, plan } = seatManualGuestInMock(
      currentState.tables,
      currentState.guests,
      basePlan,
      newGuest,
      ruleToggles,
      currentState.meta.relaxed_rules
    );

    return {
      ...currentState,
      guests,
      active_plan: plan,
      meta: {
        ...currentState.meta,
        active_plan_id: plan.plan_id,
        state_version: currentState.meta.state_version + 1,
        updated_at: plan.created_at,
      },
    };
  }

  const { state } = await postAsyncAndPoll(
    '/rsvp',
    { event_id: eventId, guests: [newGuest] },
    options
  );
  return state;
}

/**
 * Re-solve / re-audit current layout when manual rule toggles change.
 */
export async function reSolveWithRules(
  currentState: StateResponse,
  ruleToggles: ManualRuleToggles,
  options?: RequestOptions
): Promise<StateResponse> {
  const eventId = options?.eventId ?? EVENT_ID;

  if (USE_MOCK) {
    const arn = `arn:aws:states:ap-south-1:000000000000:execution:shaadi:mock-rules-${Date.now()}`;
    await simulateMockSteps(
      ['ValidateRuleToggles', 'AuditAndPersist'],
      arn,
      options?.onStepUpdate,
      options?.signal
    );

    const basePlan = currentState.active_plan ?? (await cloneInitialState()).active_plan!;
    const audit = auditPlanSnapshot(
      currentState.tables,
      currentState.guests,
      basePlan.assignments,
      ruleToggles,
      currentState.meta.relaxed_rules
    );

    const nextPlan: PlanSnapshot = {
      ...basePlan,
      plan_id: `PLAN#AUDIT#${Date.now()}`,
      status: audit.hard_violations > 0 ? 'INFEASIBLE' : basePlan.status,
      solve_ms: 95,
      hard_violations: audit.hard_violations,
      family_splits: audit.family_splits,
      warm_seat_pct: audit.warm_seat_pct,
      conflicts: audit.conflicts,
      suggested_relaxation: audit.suggested_relaxation,
      created_at: new Date().toISOString(),
    };

    return {
      ...currentState,
      active_plan: nextPlan,
    };
  }

  const { state } = await postAsyncAndPoll(
    '/solve',
    { event_id: eventId, mode: 'initial', rule_toggles: ruleToggles },
    options
  );
  return state;
}

/**
 * Stretch endpoint: POST /constraints/parse { event_id, text } -> ParsedConstraintsPreview
 */
export async function parseNaturalLanguageRule(
  text: string,
  options?: RequestOptions
): Promise<ParsedConstraintsPreview> {
  const eventId = options?.eventId ?? EVENT_ID;

  if (USE_MOCK) {
    await sleep(160, options?.signal);
    const lower = text.toLowerCase();
    return {
      event_id: eventId,
      raw_text: text.trim(),
      proposed_updates: [
        {
          avoid_draught:
            lower.includes('draught') || lower.includes('ac') || lower.includes('door'),
          prefer_warm:
            lower.includes('warm') || lower.includes('heater') || lower.includes('elder'),
          allow_draught_for_non_elders: lower.includes('allow draught'),
        },
      ],
      warnings: ['Mock preview active — requires organizer approval before persisting.'],
      requires_approval: true,
    };
  }

  const baseUrl = assertApiConfigured();
  const response = await fetch(`${baseUrl}/constraints/parse`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ event_id: eventId, text }),
    signal: options?.signal,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => response.statusText);
    throw new Error(`POST /constraints/parse failed (${response.status}): ${detail}`);
  }

  return (await response.json()) as ParsedConstraintsPreview;
}

export function getApiConfigSummary(): { useMock: boolean; apiUrl: string | null } {
  return {
    useMock: USE_MOCK,
    apiUrl: API_BASE_URL || null,
  };
}
