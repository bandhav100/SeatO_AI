import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getApiConfigSummary, solvePlan } from './api/client';
import { createFallbackInitialPlan } from './api/mockFallback';
import { ControlPanel } from './components/ControlPanel';
import { FloorplanSvg } from './components/FloorplanSvg';
import { KpiBar } from './components/KpiBar';
import { RuleDrawer } from './components/RuleDrawer';
import { TablePopover } from './components/TablePopover';
import type {
  DemoScenario,
  Guest,
  ManualRuleToggles,
  PlanSnapshot,
  StepExecutionState,
} from './types/contract';

const DEFAULT_RULE_TOGGLES: ManualRuleToggles = {
  enforce_keep_apart: true,
  enforce_wheelchair_slots: true,
  enforce_elder_no_draught: true,
  prefer_warm_for_elders: true,
  stability_penalty_enabled: true,
};

export default function App() {
  const apiConfig = useMemo(() => getApiConfigSummary(), []);
  const [plan, setPlan] = useState<PlanSnapshot>(() => createFallbackInitialPlan());
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [hoveredTableId, setHoveredTableId] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSolving, setIsSolving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [ruleToggles, setRuleToggles] = useState<ManualRuleToggles>(DEFAULT_RULE_TOGGLES);
  const [execution, setExecution] = useState<StepExecutionState>({
    status: 'IDLE',
    current_step: 'Ready',
  });

  const abortRef = useRef<AbortController | null>(null);

  const runSolve = useCallback(
    async (
      scenario: DemoScenario,
      extra?: {
        guests?: Guest[];
        relaxConstraintId?: string;
      }
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsSolving(true);
      setErrorMessage(null);
      setExecution({
        status: 'RUNNING',
        current_step: 'Starting…',
      });

      try {
        const nextPlan = await solvePlan(
          {
            scenario,
            baseline_plan_id: plan.plan_id,
            guests: extra?.guests,
            tables: extra?.guests ? plan.tables : undefined,
            relax_constraint_id: extra?.relaxConstraintId,
            rule_toggles: ruleToggles,
          },
          {
            signal: controller.signal,
            onStepUpdate: (stepName, arn) => {
              setExecution({
                status: 'RUNNING',
                execution_arn: arn,
                current_step: stepName,
              });
            },
          }
        );

        setPlan(nextPlan);
        setExecution((prev) => ({
          status: nextPlan.status === 'INFEASIBLE' ? 'FAILED' : 'SUCCEEDED',
          execution_arn: prev.execution_arn,
          current_step: nextPlan.step_name || 'Done',
        }));

        if (nextPlan.conflict?.conflicting_table_id) {
          setSelectedTableId(nextPlan.conflict.conflicting_table_id);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        const message = err instanceof Error ? err.message : 'Unexpected solve error';
        setErrorMessage(message);
        setExecution({
          status: 'FAILED',
          current_step: 'Error',
          error: message,
        });
      } finally {
        setIsSolving(false);
      }
    },
    [plan.plan_id, plan.tables, ruleToggles]
  );

  // Load initial plan through client on mount (uses shared/mock_initial_plan.json if populated)
  useEffect(() => {
    void runSolve('initial');
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResetDemo = () => {
    setSelectedTableId(null);
    setHoveredTableId(null);
    setIsDrawerOpen(false);
    setRuleToggles(DEFAULT_RULE_TOGGLES);
    void runSolve('initial');
  };

  const handleToggleLock = (guestId: string, tableId: string) => {
    setPlan((prev) => ({
      ...prev,
      guests: prev.guests.map((g) => {
        if (g.id !== guestId) return g;
        const nextLocked = g.locked_table_id === tableId ? null : tableId;
        return {
          ...g,
          locked_table_id: nextLocked,
          why_seated_here: nextLocked
            ? Array.from(new Set([...g.why_seated_here, 'Seat pinned manually']))
            : g.why_seated_here.filter((tag) => tag !== 'Seat pinned manually'),
        };
      }),
    }));
  };

  const handleAddGuest = (newGuestInput: Omit<Guest, 'id' | 'table_id' | 'why_seated_here'>) => {
    const targetTable =
      (newGuestInput.locked_table_id &&
        plan.tables.find((t) => t.id === newGuestInput.locked_table_id)) ||
      plan.tables.find((t) => !t.is_base) ||
      plan.tables[0];

    const newGuest: Guest = {
      ...newGuestInput,
      id: `G${String(plan.guests.length + 1).padStart(3, '0')}`,
      table_id: targetTable ? targetTable.id : 'T1',
      why_seated_here: ['Added via Rule Drawer', targetTable ? `${targetTable.zone} zone` : 'Auto'],
    };

    const updatedGuests = [...plan.guests, newGuest];
    setSelectedTableId(newGuest.table_id);
    void runSolve('custom', { guests: updatedGuests });
  };

  const handleToggleRule = (key: keyof ManualRuleToggles) => {
    setRuleToggles((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const activePopoverTableId = selectedTableId ?? hoveredTableId;
  const activePopoverTable = useMemo(
    () => plan.tables.find((t) => t.id === activePopoverTableId) ?? null,
    [plan.tables, activePopoverTableId]
  );
  const activePopoverGuests = useMemo(
    () =>
      activePopoverTable
        ? plan.guests.filter((g) => g.table_id === activePopoverTable.id)
        : [],
    [plan.guests, activePopoverTable]
  );

  return (
    <div className="app-shell">
      <KpiBar
        plan={plan}
        useMock={apiConfig.useMock}
        apiUrl={apiConfig.apiUrl}
        isSolving={isSolving}
      />

      <ControlPanel
        activeScenario={plan.scenario}
        isSolving={isSolving}
        isDrawerOpen={isDrawerOpen}
        execution={execution}
        conflict={plan.conflict}
        errorMessage={errorMessage}
        onSolveInitial={() => {
          setSelectedTableId(null);
          void runSolve('initial');
        }}
        onRsvpChaos={() => {
          setSelectedTableId('T41');
          void runSolve('rsvp_chaos');
        }}
        onForceImpossible={() => {
          void runSolve('impossible');
        }}
        onApplyRelaxation={(relaxId) => {
          setSelectedTableId('T41');
          void runSolve('rsvp_chaos', { relaxConstraintId: relaxId });
        }}
        onToggleDrawer={() => setIsDrawerOpen((prev) => !prev)}
        onResetDemo={handleResetDemo}
      />

      <main className="main-stage">
        <FloorplanSvg
          tables={plan.tables}
          guests={plan.guests}
          moved={plan.moved}
          selectedTableId={selectedTableId}
          hoveredTableId={hoveredTableId}
          conflictTableId={plan.conflict?.conflicting_table_id}
          onSelectTable={setSelectedTableId}
          onHoverTable={setHoveredTableId}
        />

        <TablePopover
          table={activePopoverTable}
          guests={activePopoverGuests}
          isPinned={Boolean(selectedTableId && activePopoverTable?.id === selectedTableId)}
          onClose={() => setSelectedTableId(null)}
          onToggleLock={handleToggleLock}
        />

        <RuleDrawer
          isOpen={isDrawerOpen}
          tables={plan.tables}
          guests={plan.guests}
          ruleToggles={ruleToggles}
          isSolving={isSolving}
          onClose={() => setIsDrawerOpen(false)}
          onAddGuest={handleAddGuest}
          onToggleRule={handleToggleRule}
          onReSolveWithRules={() => {
            void runSolve('custom', { guests: plan.guests });
          }}
        />
      </main>
    </div>
  );
}
