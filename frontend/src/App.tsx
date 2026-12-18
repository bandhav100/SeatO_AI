import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addGuestAndReSolve,
  applyRelaxation,
  fetchState,
  forceImpossibleConstraint,
  getApiConfigSummary,
  reSolveWithRules,
  resetDemo,
  solveInitialPlan,
  triggerRsvpChaos,
} from './api/client';
import { ControlPanel } from './components/ControlPanel';
import { FloorplanSvg } from './components/FloorplanSvg';
import { KpiBar } from './components/KpiBar';
import { RuleDrawer } from './components/RuleDrawer';
import { TablePopover } from './components/TablePopover';
import {
  EVENT_ID_DEFAULT,
  type ManualRuleToggles,
  type NewGuestInput,
  type StateResponse,
  type StepExecutionState,
} from './types/contract';
import { auditPlanSnapshot } from './utils/seating';

const DEFAULT_RULE_TOGGLES: ManualRuleToggles = {
  enforce_keep_apart: true,
  enforce_wheelchair_slots: true,
  enforce_elder_no_draught: true,
  prefer_warm_for_elders: true,
  stability_penalty_enabled: true,
};

const EMPTY_STATE: StateResponse = {
  tables: [],
  guests: [],
  active_plan: null,
  meta: {
    event_id: EVENT_ID_DEFAULT,
    active_plan_id: null,
    state_version: 0,
    relaxed_rules: [],
    active_execution_arn: null,
    updated_at: new Date().toISOString(),
  },
};

export default function App() {
  const apiConfig = useMemo(() => getApiConfigSummary(), []);
  const [state, setState] = useState<StateResponse>(EMPTY_STATE);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [hoveredTableId, setHoveredTableId] = useState<string | null>(null);
  const [highlightedGuestId, setHighlightedGuestId] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSolving, setIsSolving] = useState(false);
  const [diagnoseRan, setDiagnoseRan] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [ruleToggles, setRuleToggles] = useState<ManualRuleToggles>(DEFAULT_RULE_TOGGLES);
  const [demoMode, setDemoMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('seato_demo_mode');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [execution, setExecution] = useState<StepExecutionState>({
    status: 'IDLE',
    current_state: 'Ready',
  });

  const abortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('seato_demo_mode', String(demoMode));
    } catch {
      // Ignore storage write errors in restricted browsing contexts
    }
  }, [demoMode]);

  const handleToggleDemoMode = useCallback(() => {
    setDemoMode((prev) => !prev);
  }, []);

  const showStatusToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setStatusToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      setStatusToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  const executeWorkflow = useCallback(
    async (
      runner: (opts: {
        onStepUpdate: (currentState: string, arn: string) => void;
        signal: AbortSignal;
      }) => Promise<StateResponse>,
      options?: { selectTableId?: string | null; isReset?: boolean }
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      // Clear stale errors, diagnosis state, and conflict banners immediately at job start
      setIsSolving(true);
      setErrorMessage(null);
      setDiagnoseRan(false);
      if (options?.isReset) {
        setState((prev) => ({ ...prev, active_plan: null }));
      }
      setExecution({
        status: 'RUNNING',
        current_state: options?.isReset ? 'ResetState' : 'Starting...',
      });

      let sawDiagnoseStep = false;

      try {
        const nextState = await runner({
          signal: controller.signal,
          onStepUpdate: (currentState, arn) => {
            if (currentState.toLowerCase().includes('diagnose')) {
              sawDiagnoseStep = true;
              setDiagnoseRan(true);
            }
            setExecution({
              status: 'RUNNING',
              execution_arn: arn,
              current_state: currentState,
            });
          },
        });

        const normalizedState: StateResponse =
          options?.isReset &&
          nextState.active_plan?.status === 'UNKNOWN' &&
          nextState.active_plan.conflicts.length === 0
            ? { ...nextState, active_plan: null }
            : nextState;

        setState(normalizedState);

        const plan = normalizedState.active_plan;
        if (!plan) {
          setDiagnoseRan(false);
          setExecution({
            status: 'IDLE',
            current_state: 'Ready',
          });
        } else {
          const isConflict = plan.status === 'INFEASIBLE' || plan.status === 'UNKNOWN';
          const didDiagnose =
            sawDiagnoseStep || isConflict || plan.mode === 'impossible';
          setDiagnoseRan(didDiagnose);
          setExecution({
            status: isConflict ? 'FAILED' : 'SUCCEEDED',
            execution_arn: plan.execution_arn,
            current_state: isConflict ? 'DiagnoseAndRelax' : 'ComputeDiffAndSave',
          });
        }

        if (options?.selectTableId !== undefined) {
          const allowAutoSelect = Boolean(plan) || options.selectTableId === null;
          const targetId =
            allowAutoSelect &&
            options.selectTableId &&
            normalizedState.tables.some((t) => t.table_id === options.selectTableId)
              ? options.selectTableId
              : options.selectTableId === null || !plan
                ? null
                : (normalizedState.tables[0]?.table_id ?? null);
          setSelectedTableId(targetId);
          setHighlightedGuestId(null);
          if (targetId !== null) {
            setIsDrawerOpen(false);
          }
        } else if (plan?.conflicts?.[0]?.table_ids?.[0]) {
          setSelectedTableId(plan.conflicts[0].table_ids[0]);
          setHighlightedGuestId(null);
          setIsDrawerOpen(false);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        const message = err instanceof Error ? err.message : 'Unexpected solver error';
        setErrorMessage(message);
        setExecution({
          status: 'FAILED',
          current_state: 'Error',
          error: message,
        });
      } finally {
        setIsSolving(false);
      }
    },
    []
  );

  // Hydrate initial state on mount
  useEffect(() => {
    const controller = new AbortController();
    fetchState({ signal: controller.signal })
      .then((initialState) => {
        setState(initialState);
        const defaultTableId =
          initialState.active_plan === null
            ? null
            : (initialState.active_plan.conflicts?.[0]?.table_ids?.[0] ??
              (initialState.tables.some((t) => t.table_id === 'T03')
                ? 'T03'
                : (initialState.tables[0]?.table_id ?? null)));
        setSelectedTableId(defaultTableId);
        if (initialState.active_plan) {
          const isConflict =
            initialState.active_plan.status === 'INFEASIBLE' ||
            initialState.active_plan.status === 'UNKNOWN';
          setDiagnoseRan(isConflict || initialState.active_plan.mode === 'impossible');
          setExecution({
            status: isConflict ? 'FAILED' : 'SUCCEEDED',
            execution_arn: initialState.active_plan.execution_arn,
            current_state: isConflict ? 'DiagnoseAndRelax' : 'ComputeDiffAndSave',
          });
        } else {
          setDiagnoseRan(false);
          setExecution({
            status: 'IDLE',
            current_state: 'Ready',
          });
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMessage(err instanceof Error ? err.message : 'Failed to load state');
      });

    return () => {
      controller.abort();
      abortRef.current?.abort();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest('.inspector-search')) {
        (e.target as HTMLElement).blur();
        return;
      }
      setIsDrawerOpen(false);
      setSelectedTableId(null);
      setHighlightedGuestId(null);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, []);

  const handleSolveInitial = () => {
    void executeWorkflow((opts) => solveInitialPlan(opts), { selectTableId: 'T03' });
  };

  const handleRsvpChaos = () => {
    void executeWorkflow((opts) => triggerRsvpChaos(opts), { selectTableId: 'T41' });
  };

  const handleForceImpossible = () => {
    void executeWorkflow((opts) => forceImpossibleConstraint(opts));
  };

  const handleApplyRelaxation = (ruleKey: string) => {
    void executeWorkflow((opts) => applyRelaxation(ruleKey, state, opts), {
      selectTableId: 'T41',
    });
  };

  const handleResetDemo = () => {
    setHoveredTableId(null);
    setHighlightedGuestId(null);
    setIsDrawerOpen(false);
    setErrorMessage(null);
    setDiagnoseRan(false);
    setRuleToggles(DEFAULT_RULE_TOGGLES);
    void executeWorkflow((opts) => resetDemo(opts), {
      selectTableId: 'T03',
      isReset: true,
    });
  };

  const handleAddGuest = (guestInput: NewGuestInput) => {
    void executeWorkflow((opts) =>
      addGuestAndReSolve(state, guestInput, ruleToggles, opts)
    );
  };

  const handleToggleRule = (key: keyof ManualRuleToggles) => {
    if (!apiConfig.useMock) return;
    setRuleToggles((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleSelectTable = useCallback((tableId: string | null) => {
    setSelectedTableId(tableId);
    setHighlightedGuestId(null);
    if (tableId !== null) {
      setIsDrawerOpen(false);
      if (typeof window !== 'undefined' && window.innerWidth <= 1023) {
        window.requestAnimationFrame(() => {
          document
            .querySelector('.inspector-panel')
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
    }
  }, []);

  const handleSelectSearchResult = useCallback(
    (guestId: string, tableId: string) => {
      setIsDrawerOpen(false);
      handleSelectTable(tableId);
      setHighlightedGuestId(guestId);
    },
    [handleSelectTable]
  );

  const handleToggleDrawer = useCallback(() => {
    setSelectedTableId(null);
    setHighlightedGuestId(null);
    setIsDrawerOpen((prev) => !prev);
  }, []);

  const handleReSolveWithRules = () => {
    if (!apiConfig.useMock) return;
    void executeWorkflow((opts) => reSolveWithRules(state, ruleToggles, opts));
  };

  const handleToggleLock = (guestId: string, tableId: string) => {
    if (!apiConfig.useMock) return;
    setState((prev) => {
      const nextGuests = prev.guests.map((g) => {
        if (g.guest_id !== guestId) return g;
        return {
          ...g,
          locked_table_id: g.locked_table_id === tableId ? null : tableId,
        };
      });

      if (!prev.active_plan) {
        return { ...prev, guests: nextGuests };
      }

      const audit = auditPlanSnapshot(
        prev.tables,
        nextGuests,
        prev.active_plan.assignments,
        ruleToggles,
        prev.meta.relaxed_rules
      );

      return {
        ...prev,
        guests: nextGuests,
        active_plan: {
          ...prev.active_plan,
          hard_violations: audit.hard_violations,
          conflicts: audit.conflicts,
          suggested_relaxation: audit.suggested_relaxation,
        },
      };
    });
  };

  const handleFreeSeat = useCallback(
    (guestId: string, tableId: string) => {
      if (!apiConfig.useMock) return;
      setHighlightedGuestId((prev) => (prev === guestId ? null : prev));
      setState((prev) => {
        const nextGuests = prev.guests.map((g) =>
          g.guest_id === guestId
            ? { ...g, rsvp_status: 'cancelled' as const, locked_table_id: null }
            : g
        );

        if (!prev.active_plan) {
          return { ...prev, guests: nextGuests };
        }

        const nextAssignments = { ...prev.active_plan.assignments };
        delete nextAssignments[guestId];

        const audit = auditPlanSnapshot(
          prev.tables,
          nextGuests,
          nextAssignments,
          ruleToggles,
          prev.meta.relaxed_rules
        );

        return {
          ...prev,
          guests: nextGuests,
          active_plan: {
            ...prev.active_plan,
            status:
              prev.active_plan.status === 'INFEASIBLE' && audit.hard_violations === 0
                ? 'FEASIBLE'
                : prev.active_plan.status,
            assignments: nextAssignments,
            hard_violations: audit.hard_violations,
            family_splits: audit.family_splits,
            warm_seat_pct: audit.warm_seat_pct,
            conflicts: audit.conflicts,
            suggested_relaxation: audit.suggested_relaxation,
          },
        };
      });

      showStatusToast(`Seat freed at ${tableId} — 0 other guests moved`);
    },
    [apiConfig.useMock, ruleToggles, showStatusToast]
  );

  const plan = state.active_plan;
  const planStatus = plan?.status ?? 'UNKNOWN';
  const assignments = plan?.assignments ?? {};
  const moved = plan?.moved ?? [];
  const conflicts = plan?.conflicts ?? [];
  const suggestedRelaxation = plan?.suggested_relaxation ?? null;

  // Never show a stale conflict banner while a job is running or when plan is null
  const showConflictBanner =
    !isSolving &&
    plan !== null &&
    (planStatus === 'INFEASIBLE' || planStatus === 'UNKNOWN' || conflicts.length > 0);

  const confirmedGuestsCount = useMemo(
    () => state.guests.filter((g) => g.rsvp_status === 'confirmed').length,
    [state.guests]
  );

  const activePopoverTable = useMemo(
    () => state.tables.find((t) => t.table_id === selectedTableId) ?? null,
    [state.tables, selectedTableId]
  );

  const activePopoverGuests = useMemo(() => {
    if (!activePopoverTable) return [];
    return state.guests.filter(
      (g) =>
        g.rsvp_status === 'confirmed' &&
        assignments[g.guest_id] === activePopoverTable.table_id
    );
  }, [state.guests, assignments, activePopoverTable]);

  return (
    <div className="app-shell">
      <KpiBar
        plan={plan}
        guests={state.guests}
        useMock={apiConfig.useMock}
        apiUrl={apiConfig.apiUrl}
        isSolving={isSolving}
        execution={execution}
        demoMode={demoMode}
        onToggleDemoMode={handleToggleDemoMode}
        onResetDemo={handleResetDemo}
      />

      <ControlPanel
        plan={plan}
        tableCount={state.tables.length}
        confirmedGuests={confirmedGuestsCount}
        activeMode={plan?.mode ?? null}
        isSolving={isSolving}
        execution={execution}
        diagnoseRan={diagnoseRan}
        relaxedRules={state.meta.relaxed_rules}
        errorMessage={errorMessage}
        demoMode={demoMode}
        onSolveInitial={handleSolveInitial}
        onRsvpChaos={handleRsvpChaos}
        onForceImpossible={handleForceImpossible}
      />

      <main className="main-stage">
        <div className="floorplan-container">
          {/* MUS Conflict Diagnosis Panel + 1-Click Relax Rule CTA */}
          {showConflictBanner && (
            <div className="mus-conflict-panel" role="alert">
              <div className="mus-conflict-panel__main">
                <div className="mus-conflict-panel__head">
                  <span className="mus-conflict-panel__badge">
                    {planStatus} · MUS CONFLICT
                  </span>
                  <span className="mus-conflict-panel__summary">
                    Minimal Unsatisfiable Subset diagnosed by OR-Tools
                  </span>
                </div>

                {conflicts.length > 0 ? (
                  <ul className="conflict-list">
                    {conflicts.map((item, idx) => (
                      <li key={`${item.code}-${idx}`} className="conflict-list__item">
                        <span className="conflict-code">{item.code}</span>
                        <span>{item.label}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="conflict-banner__message">
                    Solver returned {planStatus} with no feasible seating assignment.
                  </p>
                )}

                {suggestedRelaxation && (
                  <p className="conflict-banner__suggestion">
                    Recommended Fix: <strong>{suggestedRelaxation.label}</strong> —{' '}
                    {suggestedRelaxation.impact_summary}
                  </p>
                )}
              </div>

              {suggestedRelaxation && (
                <button
                  type="button"
                  className="btn btn--emerald btn--relax"
                  onClick={() => handleApplyRelaxation(suggestedRelaxation.rule_key)}
                  disabled={isSolving}
                >
                  Relax Rule
                </button>
              )}
            </div>
          )}

          <FloorplanSvg
            tables={state.tables}
            guests={state.guests}
            assignments={assignments}
            moved={moved}
            conflicts={conflicts}
            selectedTableId={selectedTableId}
            hoveredTableId={hoveredTableId}
            onSelectTable={handleSelectTable}
            onHoverTable={setHoveredTableId}
          />

          {statusToast && (
            <div className="status-toast" role="status" aria-live="polite">
              <span className="status-toast__dot" aria-hidden="true" />
              <span>{statusToast}</span>
            </div>
          )}
        </div>

        <TablePopover
          table={activePopoverTable}
          tables={state.tables}
          allGuests={state.guests}
          assignments={assignments}
          useMock={apiConfig.useMock}
          guests={activePopoverGuests}
          moved={moved}
          relaxedRules={state.meta.relaxed_rules}
          highlightedGuestId={highlightedGuestId}
          naiveComparison={plan?.naive_comparison ?? null}
          movedCount={plan?.moved_count ?? moved.length}
          solveMs={plan?.solve_ms ?? 0}
          isDrawerOpen={isDrawerOpen}
          demoMode={demoMode}
          onClose={() => handleSelectTable(null)}
          onSelectGuest={handleSelectSearchResult}
          onSelectTable={(tid) => handleSelectTable(tid)}
          onToggleDrawer={handleToggleDrawer}
          onToggleLock={handleToggleLock}
          onFreeSeat={handleFreeSeat}
        />

        <RuleDrawer
          isOpen={isDrawerOpen}
          useMock={apiConfig.useMock}
          demoMode={demoMode}
          tables={state.tables}
          guests={state.guests}
          assignments={assignments}
          ruleToggles={ruleToggles}
          relaxedRules={state.meta.relaxed_rules}
          isSolving={isSolving}
          onClose={() => setIsDrawerOpen(false)}
          onAddGuest={handleAddGuest}
          onToggleRule={handleToggleRule}
          onReSolveWithRules={handleReSolveWithRules}
        />
      </main>
    </div>
  );
}
