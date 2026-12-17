import mockConflictRaw from '../../../shared/mock_conflict.json';
import mockDiffRaw from '../../../shared/mock_diff_plan.json';
import mockInitialRaw from '../../../shared/mock_initial_plan.json';
import type {
  DemoScenario,
  ExecutionStatusResponse,
  NlRuleParseResponse,
  PlanSnapshot,
  SolveAcceptedResponse,
  SolveRequest,
} from '../types/contract';
import {
  createFallbackConflictPlan,
  createFallbackDiffPlan,
  createFallbackInitialPlan,
} from './mockFallback';

/**
 * Default to local mock mode so the demo works standalone without deployed AWS infra.
 * Set USE_MOCK = false and configure VITE_API_URL at build/runtime to hit API Gateway.
 */
export const USE_MOCK: boolean = true;

export const POLL_INTERVAL_MS = 750;

const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

function isPopulatedPlan(raw: unknown): raw is PlanSnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<PlanSnapshot>;
  return Array.isArray(candidate.tables) && candidate.tables.length > 0 && Array.isArray(candidate.guests);
}

function resolveMockPlan(scenario: DemoScenario): PlanSnapshot {
  if (scenario === 'rsvp_chaos') {
    return isPopulatedPlan(mockDiffRaw)
      ? structuredClone(mockDiffRaw)
      : createFallbackDiffPlan();
  }
  if (scenario === 'impossible') {
    return isPopulatedPlan(mockConflictRaw)
      ? structuredClone(mockConflictRaw)
      : createFallbackConflictPlan();
  }
  return isPopulatedPlan(mockInitialRaw)
    ? structuredClone(mockInitialRaw)
    : createFallbackInitialPlan();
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

/**
 * Polls GET /execution?arn=... every 750ms until the Step Functions workflow
 * finishes with SUCCEEDED or FAILED.
 */
export async function pollExecution(
  arn: string,
  onStepUpdate?: (stepName: string, arn: string) => void,
  signal?: AbortSignal
): Promise<PlanSnapshot> {
  const baseUrl = assertApiConfigured();

  while (true) {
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

    const payload = (await response.json()) as ExecutionStatusResponse;
    if (payload.current_step) {
      onStepUpdate?.(payload.current_step, arn);
    }

    if (payload.status === 'SUCCEEDED') {
      if (!payload.output) {
        throw new Error('Step Functions SUCCEEDED without plan output.');
      }
      return payload.output;
    }

    if (payload.status === 'FAILED') {
      throw new Error(payload.error || 'Step Functions execution failed.');
    }

    await sleep(POLL_INTERVAL_MS, signal);
  }
}

async function simulateMockSteps(
  steps: string[],
  onStepUpdate?: (stepName: string, arn: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const mockArn = `arn:aws:states:us-east-1:000000000000:execution:ShaadiSolver:mock-${Date.now()}`;
  for (const step of steps) {
    onStepUpdate?.(step, mockArn);
    await sleep(140, signal);
  }
}

/**
 * Submits a solve request. Supports both synchronous 200 OK responses and
 * asynchronous 202 Accepted Step Functions responses (polling GET /execution?arn=...).
 */
export async function solvePlan(
  request: SolveRequest,
  options?: {
    onStepUpdate?: (stepName: string, arn: string) => void;
    signal?: AbortSignal;
    useMockOverride?: boolean;
  }
): Promise<PlanSnapshot> {
  const useMock = options?.useMockOverride ?? USE_MOCK;

  if (useMock) {
    const steps =
      request.scenario === 'impossible'
        ? ['ValidateConstraints', 'RunORToolsSolver', 'DetectConflict']
        : request.scenario === 'rsvp_chaos'
          ? ['ValidateInputs', 'StabilityAwareSolve', 'AuditViolations', 'ComputePlanDiff']
          : ['ValidateInputs', 'RunORToolsSolver', 'AuditViolations'];

    await simulateMockSteps(steps, options?.onStepUpdate, options?.signal);

    if (request.relax_constraint_id) {
      const resolved = resolveMockPlan('rsvp_chaos');
      return {
        ...resolved,
        plan_id: `plan-relaxed-${Date.now()}`,
        step_name: 'RelaxationApplied',
        timestamp: new Date().toISOString(),
      };
    }

    const basePlan = resolveMockPlan(request.scenario);

    // If caller supplied modified guests (e.g. from RuleDrawer), reflect them in mock mode
    if (request.guests && request.guests.length > 0 && request.scenario === 'custom') {
      return {
        ...basePlan,
        plan_id: `plan-custom-${Date.now()}`,
        scenario: 'custom',
        guests: request.guests,
        tables: request.tables && request.tables.length > 0 ? request.tables : basePlan.tables,
        total_guests: request.guests.length,
        solve_ms: 162,
        step_name: 'AuditViolations',
        timestamp: new Date().toISOString(),
      };
    }

    return basePlan;
  }

  const baseUrl = assertApiConfigured();
  const response = await fetch(`${baseUrl}/solve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(request),
    signal: options?.signal,
  });

  if (response.status === 202) {
    const accepted = (await response.json()) as SolveAcceptedResponse;
    if (!accepted.executionArn) {
      throw new Error('202 Accepted response missing executionArn.');
    }
    options?.onStepUpdate?.(accepted.current_step || 'Started', accepted.executionArn);
    return pollExecution(accepted.executionArn, options?.onStepUpdate, options?.signal);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => response.statusText);
    throw new Error(`Solve request failed (${response.status}): ${detail}`);
  }

  const plan = (await response.json()) as PlanSnapshot;
  options?.onStepUpdate?.(plan.step_name || 'Complete', 'sync');
  return plan;
}

/**
 * Optional Bedrock Natural Language Rule Parser endpoint / placeholder.
 */
export async function parseNaturalLanguageRule(
  ruleText: string,
  options?: { signal?: AbortSignal; useMockOverride?: boolean }
): Promise<NlRuleParseResponse> {
  const useMock = options?.useMockOverride ?? USE_MOCK;

  if (useMock) {
    await sleep(180, options?.signal);
    const lower = ruleText.toLowerCase();
    return {
      parsed_summary: `Parsed rule placeholder: "${ruleText.trim()}"`,
      confidence: 0.91,
      is_mock_placeholder: true,
      suggested_patch: {
        avoid_draught: lower.includes('draught') || lower.includes('ac') || lower.includes('vent'),
        prefer_warm: lower.includes('warm') || lower.includes('stage') || lower.includes('elder'),
      },
    };
  }

  const baseUrl = assertApiConfigured();
  const response = await fetch(`${baseUrl}/parse-rule`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ rule_text: ruleText }),
    signal: options?.signal,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => response.statusText);
    throw new Error(`NL rule parse failed (${response.status}): ${detail}`);
  }

  return (await response.json()) as NlRuleParseResponse;
}

export function getApiConfigSummary(): { useMock: boolean; apiUrl: string | null } {
  return {
    useMock: USE_MOCK,
    apiUrl: API_BASE_URL || null,
  };
}
