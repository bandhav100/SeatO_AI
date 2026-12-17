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
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSolving, setIsSolving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [ruleToggles, setRuleToggles] = useState<ManualRuleToggles>(DEFAULT_RULE_TOGGLES);
  const [execution, setExecution] = useState<StepExecutionState>({
    status: 'IDLE',
    current_state: 'Ready',
  });

  const abortRef = useRef<AbortController | null>(null);

  const executeWorkflow = useCallback(
    async (
      runner: (opts: {
        onStepUpdate: (currentState: string, arn: string) => void;
        signal: AbortSignal;
      }) => Promise<StateResponse>,
      options?: { selectTableId?: string | null }
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsSolving(true);
      setErrorMessage(null);
      setExecution({
        status: 'RUNNING',
        current_state: 'Starting…',
      });

      try {
        const nextState = await runner({
          signal: controller.signal,
          onStepUpdate: (currentState, arn) => {
            setExecution({
              status: 'RUNNING',
              execution_arn: arn,
              current_state: currentState,
            });
          },
        });

        setState(nextState);

        const plan = nextState.active_plan;
        const isConflict = plan?.status === 'INFEASIBLE' || plan?.status === 'UNKNOWN';
        setExecution({
          status: isConflict ? 'FAILED' : 'SUCCEEDED',
          execution_arn: plan?.execution_arn,
          current_state: isConflict
            ? 'DiagnoseAndRelax'
            : plan?.mode === 'relax'
              ? 'RelaxationApplied'
              : 'AuditAndPersist',
        });

        if (options?.selectTableId !== undefined) {
          setSelectedTableId(options.selectTableId);
        } else if (plan?.conflicts?.[0]?.table_ids?.[0]) {
          setSelectedTableId(plan.conflicts[0].table_ids[0]);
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
        if (initialState.active_plan) {
          setExecution({
            status: 'SUCCEEDED',
            execution_arn: initialState.active_plan.execution_arn,
            current_state: 'InitialPlanReady',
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
    };
  }, []);

  const handleSolveInitial = () => {
    void executeWorkflow((opts) => solveInitialPlan(opts), { selectTableId: null });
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
    setIsDrawerOpen(false);
    setRuleToggles(DEFAULT_RULE_TOGGLES);
    void executeWorkflow((opts) => resetDemo(opts), { selectTableId: null });
  };

  const handleAddGuest = (guestInput: NewGuestInput) => {
    void executeWorkflow((opts) =>
      addGuestAndReSolve(state, guestInput, ruleToggles, opts)
    );
  };

  const handleToggleRule = (key: keyof ManualRuleToggles) => {
    setRuleToggles((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleReSolveWithRules = () => {
    void executeWorkflow((opts) => reSolveWithRules(state, ruleToggles, opts));
  };

  const handleToggleLock = (guestId: string, tableId: string) => {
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

  const plan = state.active_plan;
  const assignments = plan?.assignments ?? {};
  const moved = plan?.moved ?? [];
  const conflicts = plan?.conflicts ?? [];

  const activePopoverTableId = selectedTableId;
  const activePopoverTable = useMemo(
    () => state.tables.find((t) => t.table_id === activePopoverTableId) ?? null,
    [state.tables, activePopoverTableId]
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
        tableCount={state.tables.length}
        guests={state.guests}
        useMock={apiConfig.useMock}
        apiUrl={apiConfig.apiUrl}
        isSolving={isSolving}
      />

      <ControlPanel
        activeMode={plan?.mode ?? null}
        planStatus={plan?.status ?? 'UNKNOWN'}
        isSolving={isSolving}
        isDrawerOpen={isDrawerOpen}
        execution={execution}
        conflicts={conflicts}
        suggestedRelaxation={plan?.suggested_relaxation ?? null}
        errorMessage={errorMessage}
        onSolveInitial={handleSolveInitial}
        onRsvpChaos={handleRsvpChaos}
        onForceImpossible={handleForceImpossible}
        onApplyRelaxation={handleApplyRelaxation}
        onToggleDrawer={() => setIsDrawerOpen((prev) => !prev)}
        onResetDemo={handleResetDemo}
      />

      <main className="main-stage">
        <FloorplanSvg
          tables={state.tables}
          guests={state.guests}
          assignments={assignments}
          moved={moved}
          conflicts={conflicts}
          selectedTableId={selectedTableId}
          hoveredTableId={hoveredTableId}
          onSelectTable={setSelectedTableId}
          onHoverTable={setHoveredTableId}
        />

        <TablePopover
          table={activePopoverTable}
          guests={activePopoverGuests}
          moved={moved}
          relaxedRules={state.meta.relaxed_rules}
          isPinned={Boolean(
            selectedTableId && activePopoverTable?.table_id === selectedTableId
          )}
          onClose={() => setSelectedTableId(null)}
          onToggleLock={handleToggleLock}
        />

        <RuleDrawer
          isOpen={isDrawerOpen}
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
