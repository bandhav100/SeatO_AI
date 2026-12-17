import type {
  ConflictItem,
  Guest,
  ManualRuleToggles,
  MovedGuest,
  MovedReason,
  PlanSnapshot,
  RelaxationSuggestion,
  Table,
} from '../types/contract';

export const MOVED_REASON_LABELS: Record<MovedReason, string> = {
  new_guest: 'New Guest',
  wheelchair_rebalance: 'Wheelchair Rebalance',
  draught_protection: 'Draught Protection',
  keep_apart_resolution: 'Keep-Apart Resolution',
  family_grouping: 'Family Grouping',
  capacity_rebalance: 'Capacity Rebalance',
  locked_table: 'Locked Table',
};

/**
 * Maps raw contract table coordinates (100..940, 110..650) into spacious
 * SVG floorplan coordinates with generous vertical padding under zone headers.
 */
export function getTableDisplayCoords(table: Pick<Table, 'x' | 'y'>): { x: number; y: number } {
  const x = 128 + ((table.x - 100) / 120) * 152;
  const rawY = table.y;
  let y: number;

  if (rawY <= 165) {
    y = 190 + (rawY - 110) * 1.29;
  } else if (rawY <= 275) {
    y = 332 + (rawY - 220) * 1.29;
  } else if (rawY <= 385) {
    y = 550 + (rawY - 330) * 1.29;
  } else if (rawY <= 495) {
    y = 692 + (rawY - 440) * 1.29;
  } else if (rawY <= 600) {
    y = 904 + (rawY - 550) * 1.29;
  } else {
    y = 1122 + (rawY - 650) * 1.29;
  }

  return { x, y };
}

export function formatMovedReason(reason: MovedReason): string {
  return MOVED_REASON_LABELS[reason] ?? reason;
}

export function normalizeKeepApartPair(a: string, b: string): string {
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

export function deriveWhySeatedHere(
  guest: Guest,
  table: Table,
  movedEntry: MovedGuest | undefined,
  relaxedRules: string[]
): string[] {
  const tags: string[] = [];

  tags.push(`${guest.family_name} (${guest.family_id})`);

  if (guest.locked_table_id === table.table_id) {
    tags.push('Locked pin');
  }
  if (movedEntry) {
    tags.push(
      `Moved ${movedEntry.from_table ?? 'New'} → ${movedEntry.to_table} · ${formatMovedReason(movedEntry.reason)}`
    );
  }
  if (guest.cohort === 'chaos_rsvp') {
    tags.push('Late RSVP (+6)');
  } else if (guest.cohort === 'manual') {
    tags.push('Added via Drawer');
  } else if (guest.cohort === 'impossible_case') {
    tags.push('VIP Conflict');
  }

  if (guest.wheelchair) {
    tags.push(
      table.wheelchair_slots > 0
        ? `WC slot (${table.wheelchair_slots} avail)`
        : 'WC slot mismatch'
    );
  }
  if (guest.is_elder && table.zone === 'warm') {
    tags.push('Elder · Warm zone');
  } else if (guest.prefer_warm && table.zone === 'warm') {
    tags.push('Warm preference');
  }

  if (guest.avoid_draught && table.zone !== 'draught') {
    tags.push('Draught-safe');
  } else if (
    guest.avoid_draught &&
    !guest.is_elder &&
    table.zone === 'draught' &&
    relaxedRules.includes('allow_draught_for_non_elders')
  ) {
    tags.push('Relaxed draught');
  }

  if (guest.keep_apart_ids.length > 0) {
    tags.push(`Keep apart: ${guest.keep_apart_ids.join(', ')}`);
  }

  return tags;
}

export function auditPlanSnapshot(
  tables: Table[],
  guests: Guest[],
  assignments: Record<string, string>,
  ruleToggles: ManualRuleToggles,
  relaxedRules: string[]
): {
  hard_violations: number;
  family_splits: number;
  warm_seat_pct: number;
  conflicts: ConflictItem[];
  suggested_relaxation: RelaxationSuggestion | null;
} {
  const tableById = new Map(tables.map((t) => [t.table_id, t]));
  const guestById = new Map(guests.map((g) => [g.guest_id, g]));
  const seatedByTable = new Map<string, Guest[]>();
  for (const t of tables) seatedByTable.set(t.table_id, []);

  for (const g of guests) {
    if (g.rsvp_status !== 'confirmed') continue;
    const tid = assignments[g.guest_id];
    if (tid && seatedByTable.has(tid)) {
      seatedByTable.get(tid)!.push(g);
    }
  }

  const conflicts: ConflictItem[] = [];
  let hardViolations = 0;

  // Capacity & Wheelchair checks
  for (const t of tables) {
    const seated = seatedByTable.get(t.table_id) ?? [];
    if (seated.length > t.capacity) {
      hardViolations += seated.length - t.capacity;
      conflicts.push({
        code: 'CAPACITY_OVERFLOW',
        label: `${t.label} has ${seated.length}/${t.capacity} guests seated.`,
        guest_ids: seated.map((g) => g.guest_id),
        table_ids: [t.table_id],
        rule_key: null,
      });
    }

    if (ruleToggles.enforce_wheelchair_slots) {
      const wcGuests = seated.filter((g) => g.wheelchair);
      const extraSlot = relaxedRules.includes(`expand_wheelchair_slot:${t.table_id}`) ? 1 : 0;
      const maxWc = t.wheelchair_slots + extraSlot;
      if (wcGuests.length > maxWc) {
        hardViolations += wcGuests.length - maxWc;
        conflicts.push({
          code: 'WHEELCHAIR_OVERLOAD',
          label: `${t.label} has ${wcGuests.length} wheelchair guests for ${maxWc} slot(s).`,
          guest_ids: wcGuests.map((g) => g.guest_id),
          table_ids: [t.table_id],
          rule_key: `expand_wheelchair_slot:${t.table_id}`,
        });
      }
    }
  }

  // Draught & Lock & Keep-Apart checks
  const seenKeepApart = new Set<string>();
  for (const g of guests) {
    if (g.rsvp_status !== 'confirmed') continue;
    const tid = assignments[g.guest_id];
    if (!tid) continue;
    const t = tableById.get(tid);
    if (!t) continue;

    if (g.locked_table_id && g.locked_table_id !== tid) {
      hardViolations += 1;
      conflicts.push({
        code: 'LOCKED_TABLE_MISMATCH',
        label: `${g.name} (${g.guest_id}) is locked to ${g.locked_table_id} but assigned to ${tid}.`,
        guest_ids: [g.guest_id],
        table_ids: [g.locked_table_id, tid],
        rule_key: null,
      });
    }

    if (ruleToggles.enforce_elder_no_draught && t.zone === 'draught') {
      const allowNonElder = relaxedRules.includes('allow_draught_for_non_elders');
      if (g.is_elder || (g.avoid_draught && !allowNonElder)) {
        hardViolations += 1;
        conflicts.push({
          code: 'DRAUGHT_VIOLATION',
          label: `${g.name} (${g.guest_id}) is in Draught zone at ${t.label}.`,
          guest_ids: [g.guest_id],
          table_ids: [t.table_id],
          rule_key: g.is_elder ? null : 'allow_draught_for_non_elders',
        });
      }
    }

    if (ruleToggles.enforce_keep_apart) {
      for (const otherId of g.keep_apart_ids) {
        const pairKey = normalizeKeepApartPair(g.guest_id, otherId);
        if (seenKeepApart.has(pairKey)) continue;
        seenKeepApart.add(pairKey);

        if (relaxedRules.includes(`relax_keep_apart:${pairKey}`)) continue;
        if (assignments[otherId] === tid) {
          const other = guestById.get(otherId);
          hardViolations += 1;
          conflicts.push({
            code: 'KEEP_APART_CONFLICT',
            label: `Keep-apart rule between ${g.name} (${g.guest_id}) and ${other?.name ?? otherId} (${otherId}) at ${t.label}.`,
            guest_ids: [g.guest_id, otherId],
            table_ids: [t.table_id],
            rule_key: `relax_keep_apart:${pairKey}`,
          });
        }
      }
    }
  }

  // Family splits: count distinct tables beyond 1 per family
  const familyTables = new Map<string, Set<string>>();
  let preferWarmTotal = 0;
  let preferWarmSatisfied = 0;
  for (const g of guests) {
    if (g.rsvp_status !== 'confirmed') continue;
    const tid = assignments[g.guest_id];
    if (!tid) continue;
    if (!familyTables.has(g.family_id)) {
      familyTables.set(g.family_id, new Set());
    }
    familyTables.get(g.family_id)!.add(tid);

    if (g.prefer_warm) {
      preferWarmTotal += 1;
      const t = tableById.get(tid);
      if (t?.zone === 'warm') preferWarmSatisfied += 1;
    }
  }

  let familySplits = 0;
  for (const tSet of familyTables.values()) {
    if (tSet.size > 1) familySplits += tSet.size - 1;
  }

  const warmSeatPct =
    preferWarmTotal > 0 ? Math.round((preferWarmSatisfied / preferWarmTotal) * 1000) / 10 : 100;

  const firstRelaxable = conflicts.find((c) => c.rule_key);
  const suggested_relaxation: RelaxationSuggestion | null = firstRelaxable?.rule_key
    ? {
        rule_key: firstRelaxable.rule_key,
        label: `Apply ${firstRelaxable.rule_key}`,
        impact_summary: firstRelaxable.label,
      }
    : null;

  return {
    hard_violations: hardViolations,
    family_splits: familySplits,
    warm_seat_pct: warmSeatPct,
    conflicts,
    suggested_relaxation,
  };
}

export function seatManualGuestInMock(
  tables: Table[],
  guests: Guest[],
  currentPlan: PlanSnapshot,
  newGuest: Guest,
  ruleToggles: ManualRuleToggles,
  relaxedRules: string[]
): { guests: Guest[]; plan: PlanSnapshot } {
  const nextGuests = [...guests, newGuest];
  const nextAssignments = { ...currentPlan.assignments };
  const occupiedCount = new Map<string, number>();
  const wcUsed = new Map<string, number>();

  for (const t of tables) {
    occupiedCount.set(t.table_id, 0);
    wcUsed.set(t.table_id, 0);
  }
  for (const g of guests) {
    if (g.rsvp_status !== 'confirmed') continue;
    const tid = nextAssignments[g.guest_id];
    if (!tid) continue;
    occupiedCount.set(tid, (occupiedCount.get(tid) ?? 0) + 1);
    if (g.wheelchair) wcUsed.set(tid, (wcUsed.get(tid) ?? 0) + 1);
  }

  let chosenTableId = newGuest.locked_table_id;

  if (!chosenTableId) {
    // Score candidate tables with capacity
    const candidates = tables
      .filter((t) => (occupiedCount.get(t.table_id) ?? 0) < t.capacity)
      .map((t) => {
        let score = 0;
        const wcAvail =
          t.wheelchair_slots +
          (relaxedRules.includes(`expand_wheelchair_slot:${t.table_id}`) ? 1 : 0) -
          (wcUsed.get(t.table_id) ?? 0);

        if (newGuest.wheelchair && ruleToggles.enforce_wheelchair_slots && wcAvail <= 0) {
          score -= 1000;
        }
        if (
          (newGuest.is_elder || newGuest.avoid_draught) &&
          ruleToggles.enforce_elder_no_draught &&
          t.zone === 'draught'
        ) {
          score -= 800;
        }
        const hasKeepApartAtTable = guests.some(
          (g) =>
            nextAssignments[g.guest_id] === t.table_id &&
            (newGuest.keep_apart_ids.includes(g.guest_id) ||
              g.keep_apart_ids.includes(newGuest.guest_id))
        );
        if (hasKeepApartAtTable && ruleToggles.enforce_keep_apart) {
          score -= 1500;
        }
        if ((newGuest.prefer_warm || (newGuest.is_elder && ruleToggles.prefer_warm_for_elders)) && t.zone === 'warm') {
          score += 50;
        }
        const sameFamilyAtTable = guests.filter(
          (g) => nextAssignments[g.guest_id] === t.table_id && g.family_id === newGuest.family_id
        ).length;
        score += sameFamilyAtTable * 25;
        if (!t.is_base) score += 10;
        return { table: t, score };
      })
      .sort((a, b) => b.score - a.score);

    chosenTableId = candidates[0]?.table.table_id ?? tables[0]?.table_id ?? 'T01';
  }

  nextAssignments[newGuest.guest_id] = chosenTableId;
  const audit = auditPlanSnapshot(tables, nextGuests, nextAssignments, ruleToggles, relaxedRules);

  const nextPlan: PlanSnapshot = {
    ...currentPlan,
    plan_id: `PLAN#MANUAL#${Date.now()}`,
    parent_plan_id: currentPlan.plan_id,
    status: audit.hard_violations > 0 ? 'INFEASIBLE' : 'OPTIMAL',
    mode: 'rsvp',
    solve_ms: 142,
    hard_violations: audit.hard_violations,
    family_splits: audit.family_splits,
    warm_seat_pct: audit.warm_seat_pct,
    conflicts: audit.conflicts,
    suggested_relaxation: audit.suggested_relaxation,
    assignments: nextAssignments,
    created_at: new Date().toISOString(),
  };

  return { guests: nextGuests, plan: nextPlan };
}
