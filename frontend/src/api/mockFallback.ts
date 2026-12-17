import type {
  FamilySide,
  Guest,
  MovedGuest,
  PlanSnapshot,
  Table,
  TableZone,
} from '../types/contract';

const SURNAMES = [
  'Sharma',
  'Kapoor',
  'Malhotra',
  'Patel',
  'Mehta',
  'Reddy',
  'Nair',
  'Iyer',
  'Verma',
  'Gupta',
  'Joshi',
  'Singh',
  'Bhatia',
  'Rao',
  'Desai',
  'Chopra',
];

const FIRST_NAMES = [
  'Aarav',
  'Ananya',
  'Vikram',
  'Priya',
  'Rohan',
  'Meera',
  'Kabir',
  'Neha',
  'Arjun',
  'Kavita',
  'Siddharth',
  'Diya',
  'Dev',
  'Pooja',
  'Nikhil',
  'Riya',
  'Karan',
  'Sneha',
  'Aditya',
  'Tara',
];

function zoneForRow(row: number): TableZone {
  if (row === 0) return 'warm';
  if (row === 4) return 'draught';
  return 'neutral';
}

export function buildBaseTables(): Table[] {
  const tables: Table[] = [];
  for (let i = 0; i < 40; i += 1) {
    const row = Math.floor(i / 8);
    const col = i % 8;
    const num = i + 1;
    const zone = zoneForRow(row);
    tables.push({
      id: `T${num}`,
      label: `Table ${num}`,
      number: num,
      capacity: 10,
      zone,
      wheelchair_slots: row === 0 || row === 2 ? 2 : 1,
      is_base: true,
      x: 110 + col * 122,
      y: 118 + row * 122,
    });
  }
  return tables;
}

export function buildTable41(): Table {
  return {
    id: 'T41',
    label: 'Table 41',
    number: 41,
    capacity: 10,
    zone: 'warm',
    wheelchair_slots: 2,
    is_base: false,
    x: 1100,
    y: 240,
  };
}

function buildInitialGuests(tables: Table[]): Guest[] {
  const guests: Guest[] = [];
  let counter = 1;

  for (const table of tables) {
    const tableSide: FamilySide =
      table.number <= 16 ? 'bride' : table.number <= 32 ? 'groom' : 'mutual';

    for (let seat = 0; seat < 10; seat += 1) {
      const id = `G${String(counter).padStart(3, '0')}`;
      const first = FIRST_NAMES[(counter * 3 + seat) % FIRST_NAMES.length];
      const surname = SURNAMES[(table.number + Math.floor(seat / 5)) % SURNAMES.length];
      const isElder = table.zone === 'warm' && seat < 2;
      const wheelchair =
        (table.number === 1 && seat === 0) ||
        (table.number === 3 && seat === 0) ||
        (table.number === 18 && seat === 0);
      const isLocked =
        (table.number === 1 && seat <= 1) ||
        (table.number === 3 && seat === 0) ||
        (table.number === 12 && seat === 2);

      const why: string[] = [];
      why.push(`${tableSide.charAt(0).toUpperCase() + tableSide.slice(1)} family cluster`);
      if (wheelchair) why.push('Accessible wheelchair slot');
      if (isElder && table.zone === 'warm') why.push('Warm zone near Mandap');
      if (isLocked) why.push('VIP seat locked');

      guests.push({
        id,
        name: `${first} ${surname}`,
        side: tableSide,
        family_group: `${surname} (${tableSide})`,
        table_id: table.id,
        locked_table_id: isLocked ? table.id : null,
        keep_apart_ids: [],
        wheelchair,
        is_elder: isElder,
        avoid_draught: isElder,
        prefer_warm: isElder,
        why_seated_here: why,
      });

      counter += 1;
    }
  }

  // Wire clear keep-apart pairs across distinct tables for hover-curve demo
  const g3 = guests.find((g) => g.id === 'G021'); // Table 3
  const g11 = guests.find((g) => g.id === 'G061'); // Table 7
  const g45 = guests.find((g) => g.id === 'G115'); // Table 12
  const g95 = guests.find((g) => g.id === 'G205'); // Table 21
  if (g3 && g11) {
    g3.keep_apart_ids = [g11.id];
    g11.keep_apart_ids = [g3.id];
  }
  if (g45 && g95) {
    g45.keep_apart_ids = [g95.id];
    g95.keep_apart_ids = [g45.id];
  }

  return guests;
}

export function createFallbackInitialPlan(): PlanSnapshot {
  const tables = buildBaseTables();
  const guests = buildInitialGuests(tables);

  return {
    plan_id: 'plan-initial-mock-001',
    scenario: 'initial',
    status: 'OPTIMAL',
    solve_ms: 138,
    hard_violations: 0,
    family_splits: 1,
    total_guests: guests.length,
    moved: [],
    naive_comparison: {
      naive_moved_count: 0,
      stability_moved_count: 0,
      naive_solve_ms: 120,
      stability_solve_ms: 138,
      note: 'Baseline initial plan established (400/400 seated)',
    },
    tables,
    guests,
    conflict: null,
    step_name: 'AuditPlan',
    timestamp: new Date().toISOString(),
  };
}

export function createFallbackDiffPlan(): PlanSnapshot {
  const baseTables = buildBaseTables();
  const table41 = buildTable41();
  const tables = [...baseTables, table41];
  const guests = buildInitialGuests(baseTables);

  // Move 4 non-locked guests to Table 41 to accommodate +6 RSVP chaos with minimal churn
  const moves: Array<{ id: string; to: string; reason: string }> = [
    {
      id: 'G045', // Table 5
      to: 'T41',
      reason: 'Freed wheelchair-adjacent seat at T5 for late RSVP elder',
    },
    {
      id: 'G046', // Table 5
      to: 'T41',
      reason: 'Kept Sharma cousins paired together at Table 41',
    },
    {
      id: 'G134', // Table 14
      to: 'T41',
      reason: 'Accommodated Kapoor +2 RSVP without splitting T14',
    },
    {
      id: 'G218', // Table 22
      to: 'T41',
      reason: 'Balanced Groom-side overflow onto Added Capacity T41',
    },
  ];

  const moved: MovedGuest[] = [];
  for (const m of moves) {
    const g = guests.find((item) => item.id === m.id);
    if (g && g.table_id) {
      const fromTable = g.table_id;
      g.table_id = m.to;
      g.why_seated_here = [m.reason, 'Stability-aware minimal move'];
      moved.push({
        guest_id: g.id,
        guest_name: g.name,
        from_table_id: fromTable,
        to_table_id: m.to,
        reason: m.reason,
      });
    }
  }

  // Add +6 last-minute RSVP guests
  const newRsvps: Guest[] = [
    {
      id: 'G401',
      name: 'Dadi Sushila Verma',
      side: 'bride',
      family_group: 'Verma (bride)',
      table_id: 'T5',
      locked_table_id: null,
      keep_apart_ids: [],
      wheelchair: true,
      is_elder: true,
      avoid_draught: true,
      prefer_warm: true,
      why_seated_here: ['Late RSVP (+6)', 'Warm zone & wheelchair access'],
      is_new_rsvp: true,
    },
    {
      id: 'G402',
      name: 'Harish Verma',
      side: 'bride',
      family_group: 'Verma (bride)',
      table_id: 'T5',
      locked_table_id: null,
      keep_apart_ids: [],
      wheelchair: false,
      is_elder: true,
      avoid_draught: true,
      prefer_warm: true,
      why_seated_here: ['Late RSVP (+6)', 'Seated alongside Dadi Sushila'],
      is_new_rsvp: true,
    },
    {
      id: 'G403',
      name: 'Rhea Kapoor',
      side: 'groom',
      family_group: 'Kapoor (groom)',
      table_id: 'T14',
      locked_table_id: null,
      keep_apart_ids: [],
      wheelchair: false,
      is_elder: false,
      avoid_draught: false,
      prefer_warm: false,
      why_seated_here: ['Late RSVP (+6)', 'Joined Kapoor table'],
      is_new_rsvp: true,
    },
    {
      id: 'G404',
      name: 'Sameer Malhotra',
      side: 'mutual',
      family_group: 'Malhotra (mutual)',
      table_id: 'T22',
      locked_table_id: null,
      keep_apart_ids: [],
      wheelchair: false,
      is_elder: false,
      avoid_draught: false,
      prefer_warm: false,
      why_seated_here: ['Late RSVP (+6)', 'College friends cluster'],
      is_new_rsvp: true,
    },
    {
      id: 'G405',
      name: 'Zoya Bhatia',
      side: 'bride',
      family_group: 'Bhatia (bride)',
      table_id: 'T41',
      locked_table_id: null,
      keep_apart_ids: [],
      wheelchair: false,
      is_elder: false,
      avoid_draught: false,
      prefer_warm: true,
      why_seated_here: ['Late RSVP (+6)', 'Added Capacity Table 41'],
      is_new_rsvp: true,
    },
    {
      id: 'G406',
      name: 'Vivaan Bhatia',
      side: 'bride',
      family_group: 'Bhatia (bride)',
      table_id: 'T41',
      locked_table_id: null,
      keep_apart_ids: [],
      wheelchair: false,
      is_elder: false,
      avoid_draught: false,
      prefer_warm: true,
      why_seated_here: ['Late RSVP (+6)', 'Added Capacity Table 41'],
      is_new_rsvp: true,
    },
  ];

  const allGuests = [...guests, ...newRsvps];

  return {
    plan_id: 'plan-diff-mock-002',
    scenario: 'rsvp_chaos',
    status: 'OPTIMAL',
    solve_ms: 194,
    hard_violations: 0,
    family_splits: 1,
    total_guests: allGuests.length,
    moved,
    naive_comparison: {
      naive_moved_count: 174,
      stability_moved_count: moved.length,
      naive_solve_ms: 165,
      stability_solve_ms: 194,
      note: 'Stability-aware solver preserved 99.0% of original seats',
    },
    tables,
    guests: allGuests,
    conflict: null,
    step_name: 'ComputePlanDiff',
    timestamp: new Date().toISOString(),
  };
}

export function createFallbackConflictPlan(): PlanSnapshot {
  const base = createFallbackDiffPlan();
  return {
    ...base,
    plan_id: 'plan-conflict-mock-003',
    scenario: 'impossible',
    status: 'INFEASIBLE',
    solve_ms: 82,
    hard_violations: 2,
    conflict: {
      message:
        'Impossible constraint set: Guest G021 is locked to Table 3 while keep-apart target G061 was also pinned to Table 3, exceeding Table 3 wheelchair capacity.',
      conflicting_guest_ids: ['G021', 'G061'],
      conflicting_table_id: 'T3',
      suggested_relaxation: {
        id: 'unlock_G061_T3',
        label: 'Unlock G061 from Table 3 (move to Table 7)',
        description:
          'Releases the manual table lock on G061 so keep-apart and wheelchair constraints resolve with 0 hard violations.',
        target_guest_id: 'G061',
        target_table_id: 'T7',
      },
    },
    step_name: 'DetectConflict',
    timestamp: new Date().toISOString(),
  };
}
