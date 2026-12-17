"""Deterministic winter wedding dataset generator for Shaadi Seating Solver.

Provides:
- 40 base tables (10 seats each = 400 seats) with warm, neutral, and draught zones
- 400 base guests across 50 families with elders, wheelchair needs, rival pairs, and VIP locks
- chaos_rsvp preset: +6 late guests (+2 wheelchair + 1 rival conflict) and Table 41 (10 seats)
- impossible_case preset: locked-table + mutual keep-apart deadlock on Table 41 (Stage 2 MUS)
- impossible_wheelchair preset: wheelchair slot arithmetic overload by 1 (Stage 1 precheck)
"""

from __future__ import annotations

from dataclasses import dataclass

from models import FamilySide, Guest, ScenarioDelta, Table, TableZone

EVENT_ID = "shaadi-2026"

_FAMILY_SPECS: tuple[tuple[str, FamilySide], ...] = (
    # Bride's side (24 families, F01-F24)
    ("Sharma", "bride"),
    ("Verma", "bride"),
    ("Kapoor", "bride"),
    ("Malhotra", "bride"),
    ("Khanna", "bride"),
    ("Bhatia", "bride"),
    ("Chopra", "bride"),
    ("Mehra", "bride"),
    ("Sethi", "bride"),
    ("Tandon", "bride"),
    ("Arora", "bride"),
    ("Bansal", "bride"),
    ("Goyal", "bride"),
    ("Jindal", "bride"),
    ("Mittal", "bride"),
    ("Singhal", "bride"),
    ("Aggarwal", "bride"),
    ("Chawla", "bride"),
    ("Suri", "bride"),
    ("Nanda", "bride"),
    ("Grover", "bride"),
    ("Khosla", "bride"),
    ("Sarin", "bride"),
    ("Bedi", "bride"),
    # Groom's side (24 families, F25-F48)
    ("Reddy", "groom"),
    ("Naidu", "groom"),
    ("Rao", "groom"),
    ("Iyer", "groom"),
    ("Nair", "groom"),
    ("Menon", "groom"),
    ("Pillai", "groom"),
    ("Kulkarni", "groom"),
    ("Deshmukh", "groom"),
    ("Joshi", "groom"),
    ("Patil", "groom"),
    ("Gokhale", "groom"),
    ("Bhat", "groom"),
    ("Shenoy", "groom"),
    ("Kamath", "groom"),
    ("Hegde", "groom"),
    ("Chatterjee", "groom"),
    ("Banerjee", "groom"),
    ("Mukherjee", "groom"),
    ("Sen", "groom"),
    ("Dasgupta", "groom"),
    ("Bose", "groom"),
    ("Patel", "groom"),
    ("Desai", "groom"),
    # Mutual VIPs & college friends (2 groups, F49-F50)
    ("College Crew", "mutual"),
    ("Family Friends", "mutual"),
)

_MEMBER_FIRST_NAMES: tuple[str, ...] = (
    "Rajesh",
    "Sunita",
    "Vikram",
    "Ananya",
    "Rohan",
    "Meera",
    "Aarav",
    "Diya",
)

# 8 realistic keep-apart rival pairs across base guests (symmetric in keep_apart_ids)
_BASE_KEEP_APART_PAIRS: tuple[tuple[str, str], ...] = (
    ("G017", "G025"),  # Kapoor uncle vs Malhotra uncle
    ("G041", "G049"),  # Bhatia cousin vs Chopra cousin
    ("G089", "G097"),  # Bansal elder vs Goyal elder
    ("G145", "G153"),  # Suri brother vs Nanda brother
    ("G201", "G209"),  # Naidu chacha vs Rao chacha
    ("G249", "G257"),  # Kulkarni uncle vs Deshmukh uncle
    ("G313", "G321"),  # Chatterjee aunt vs Banerjee aunt
    ("G369", "G377"),  # Patel cousin vs Desai cousin
)

# 14 base wheelchair guests (elderly or mobility-assisted guests across both sides)
_BASE_WHEELCHAIR_IDS: frozenset[str] = frozenset(
    {
        "G001",
        "G009",
        "G033",
        "G057",
        "G081",
        "G113",
        "G161",
        "G193",
        "G201",
        "G225",
        "G265",
        "G305",
        "G337",
        "G361",
    }
)

# 4 locked VIP parents pinned to head tables T01 (bride) and T02 (groom)
_BASE_LOCKED_TABLES: dict[str, str] = {
    "G001": "T01",
    "G002": "T01",
    "G193": "T02",
    "G194": "T02",
}


@dataclass(frozen=True, slots=True)
class SeedSummary:
    """Quick arithmetic audit summary for a generated seed scenario."""

    table_count: int
    total_seats: int
    non_draught_seats: int
    warm_seats: int
    total_wheelchair_slots: int
    guest_count: int
    elder_count: int
    wheelchair_guests: int
    avoid_draught_guests: int
    prefer_warm_guests: int
    keep_apart_pairs: int
    locked_guests: int


def build_base_tables(event_id: str = EVENT_ID) -> list[Table]:
    """Generate 40 full base tables (400 seats) on an 8x5 winter banquet hall grid."""
    tables: list[Table] = []
    cols = 8
    x_start = 100.0
    x_step = 120.0
    y_start = 110.0
    y_step = 110.0

    for idx in range(1, 41):
        row = (idx - 1) // cols  # 0..4
        col = (idx - 1) % cols  # 0..7
        table_id = f"T{idx:02d}"

        zone: TableZone
        if idx <= 16:
            zone = "warm"
            zone_tag = "Heater Zone"
        elif idx <= 34:
            zone = "neutral"
            zone_tag = "Center Hall"
        else:
            zone = "draught"
            zone_tag = "Garden Door"

        # 16 total base wheelchair slots: 2 each on T01-T06 (12), 1 each on T17-T20 (4)
        if idx <= 6:
            wc_slots = 2
        elif 17 <= idx <= 20:
            wc_slots = 1
        else:
            wc_slots = 0

        tables.append(
            Table(
                event_id=event_id,
                table_id=table_id,
                label=f"Table {idx} ({zone_tag})",
                capacity=10,
                wheelchair_slots=wc_slots,
                zone=zone,
                x=x_start + col * x_step,
                y=y_start + row * y_step,
                is_base=True,
            )
        )
    return tables


def build_overflow_table_41(event_id: str = EVENT_ID) -> Table:
    """Return Table 41 (10 seats, 1 wheelchair slot, warm zone) used by chaos_rsvp."""
    return Table(
        event_id=event_id,
        table_id="T41",
        label="Table 41 (Overflow Heater)",
        capacity=10,
        wheelchair_slots=1,
        zone="warm",
        x=940.0,
        y=650.0,
        is_base=False,
    )


def build_base_guests(event_id: str = EVENT_ID) -> list[Guest]:
    """Generate 400 deterministic base guests across 50 families (8 guests per family)."""
    keep_apart_map: dict[str, list[str]] = {}
    for u, v in _BASE_KEEP_APART_PAIRS:
        keep_apart_map.setdefault(u, []).append(v)
        keep_apart_map.setdefault(v, []).append(u)

    guests: list[Guest] = []
    guest_num = 1
    for fam_idx, (family_name, side) in enumerate(_FAMILY_SPECS, start=1):
        family_id = f"F{fam_idx:02d}"
        for member_idx, first_name in enumerate(_MEMBER_FIRST_NAMES):
            guest_id = f"G{guest_num:03d}"
            # First member of odd/main families and second member of every 4th family are elders
            is_elder = (member_idx == 0 and fam_idx <= 48) or (
                member_idx == 1 and fam_idx % 4 == 1
            )
            wheelchair = guest_id in _BASE_WHEELCHAIR_IDS
            # All elders & wheelchair guests avoid draught; plus 1 extra sensitive guest per 2 fams
            avoid_draught = is_elder or wheelchair or (member_idx == 2 and fam_idx % 2 == 0)
            prefer_warm = is_elder or wheelchair or (member_idx == 3 and fam_idx % 3 == 0)

            full_name = (
                f"{first_name} ({family_name})"
                if side == "mutual"
                else f"{first_name} {family_name}"
            )
            guests.append(
                Guest(
                    event_id=event_id,
                    guest_id=guest_id,
                    name=full_name,
                    family_id=family_id,
                    family_name=family_name,
                    side=side,
                    is_elder=is_elder,
                    wheelchair=wheelchair,
                    avoid_draught=avoid_draught,
                    prefer_warm=prefer_warm,
                    keep_apart_ids=sorted(keep_apart_map.get(guest_id, [])),
                    locked_table_id=_BASE_LOCKED_TABLES.get(guest_id),
                    rsvp_status="confirmed",
                    cohort="base",
                )
            )
            guest_num += 1

    return guests


def build_chaos_rsvp_delta(event_id: str = EVENT_ID) -> ScenarioDelta:
    """Generate chaos_rsvp: +6 late guests (+2 wheelchair + 1 rival conflict) & Table 41."""
    table_41 = build_overflow_table_41(event_id)
    late_guests = [
        Guest(
            event_id=event_id,
            guest_id="G401",
            name="Harish Malhotra (NRI)",
            family_id="F51",
            family_name="Malhotra-UK",
            side="bride",
            is_elder=True,
            wheelchair=True,
            avoid_draught=True,
            prefer_warm=True,
            keep_apart_ids=[],
            locked_table_id=None,
            rsvp_status="confirmed",
            cohort="chaos_rsvp",
        ),
        Guest(
            event_id=event_id,
            guest_id="G402",
            name="Kamla Malhotra (NRI)",
            family_id="F51",
            family_name="Malhotra-UK",
            side="bride",
            is_elder=True,
            wheelchair=True,
            avoid_draught=True,
            prefer_warm=True,
            keep_apart_ids=[],
            locked_table_id=None,
            rsvp_status="confirmed",
            cohort="chaos_rsvp",
        ),
        Guest(
            event_id=event_id,
            guest_id="G403",
            name="Siddharth Malhotra (NRI)",
            family_id="F51",
            family_name="Malhotra-UK",
            side="bride",
            is_elder=False,
            wheelchair=False,
            avoid_draught=False,
            prefer_warm=True,
            keep_apart_ids=["G009"],  # Rival conflict with base Verma family elder
            locked_table_id=None,
            rsvp_status="confirmed",
            cohort="chaos_rsvp",
        ),
        Guest(
            event_id=event_id,
            guest_id="G404",
            name="Neha Malhotra (NRI)",
            family_id="F51",
            family_name="Malhotra-UK",
            side="bride",
            is_elder=False,
            wheelchair=False,
            avoid_draught=True,
            prefer_warm=True,
            keep_apart_ids=[],
            locked_table_id=None,
            rsvp_status="confirmed",
            cohort="chaos_rsvp",
        ),
        Guest(
            event_id=event_id,
            guest_id="G405",
            name="Kabir Malhotra (NRI)",
            family_id="F51",
            family_name="Malhotra-UK",
            side="bride",
            is_elder=False,
            wheelchair=False,
            avoid_draught=False,
            prefer_warm=False,
            keep_apart_ids=[],
            locked_table_id=None,
            rsvp_status="confirmed",
            cohort="chaos_rsvp",
        ),
        Guest(
            event_id=event_id,
            guest_id="G406",
            name="Tara Malhotra (NRI)",
            family_id="F51",
            family_name="Malhotra-UK",
            side="bride",
            is_elder=False,
            wheelchair=False,
            avoid_draught=False,
            prefer_warm=False,
            keep_apart_ids=[],
            locked_table_id=None,
            rsvp_status="confirmed",
            cohort="chaos_rsvp",
        ),
    ]
    return ScenarioDelta(
        preset_name="chaos_rsvp",
        description="6 late NRI guests (+2 wheelchair, +1 rival conflict) and Table 41 (10 seats)",
        tables=[table_41],
        guests=late_guests,
    )


def build_impossible_case_delta(event_id: str = EVENT_ID) -> ScenarioDelta:
    """Generate impossible_case: locked-table + mutual keep-apart deadlock on Table 41.

    Passes Stage 1 arithmetic precheck and fails in CP-SAT Stage 2 MUS diagnosis,
    producing a verified single-rule relaxation (relax_keep_apart:G407_G408).
    """
    table_41 = build_overflow_table_41(event_id)
    deadlock_guests = [
        Guest(
            event_id=event_id,
            guest_id="G407",
            name="Prakash Luthra (VIP)",
            family_id="F52",
            family_name="Luthra",
            side="groom",
            is_elder=True,
            wheelchair=False,
            avoid_draught=True,
            prefer_warm=True,
            keep_apart_ids=["G408"],
            locked_table_id="T41",
            rsvp_status="confirmed",
            cohort="impossible_case",
        ),
        Guest(
            event_id=event_id,
            guest_id="G408",
            name="Devendra Luthra (VIP)",
            family_id="F52",
            family_name="Luthra",
            side="groom",
            is_elder=True,
            wheelchair=False,
            avoid_draught=True,
            prefer_warm=True,
            keep_apart_ids=["G407"],
            locked_table_id="T41",
            rsvp_status="confirmed",
            cohort="impossible_case",
        ),
    ]
    return ScenarioDelta(
        preset_name="impossible_case",
        description="Two VIP rivals both locked to Table 41 (triggers Stage 2 MUS diagnosis)",
        tables=[table_41],
        guests=deadlock_guests,
    )


def build_impossible_wheelchair_delta(event_id: str = EVENT_ID) -> ScenarioDelta:
    """Generate impossible_wheelchair: wheelchair demand exceeds slots by 1 (Stage 1 precheck).

    When applied after chaos_rsvp (406 guests / 410 seats, 16 WC / 17 WC slots),
    adding 2 wheelchair elders brings total guests to 408 (seats OK) and wheelchair
    demand to 18 > 17 slots, routing straight to DiagnoseAndRelax and suggesting
    expand_wheelchair_slot:T41.
    """
    table_41 = build_overflow_table_41(event_id)
    names = [
        "Gopal Krishnan",
        "Lakshmi Krishnan",
    ]
    guests: list[Guest] = []
    for offset, name in enumerate(names):
        guest_id = f"G{409 + offset}"
        guests.append(
            Guest(
                event_id=event_id,
                guest_id=guest_id,
                name=name,
                family_id="F53",
                family_name="Krishnan",
                side="groom",
                is_elder=True,
                wheelchair=True,
                avoid_draught=True,
                prefer_warm=True,
                keep_apart_ids=[],
                locked_table_id=None,
                rsvp_status="confirmed",
                cohort="impossible_case",
            )
        )
    return ScenarioDelta(
        preset_name="impossible_wheelchair",
        description="2 additional wheelchair elders causing arithmetic wheelchair overload by 1",
        tables=[table_41],
        guests=guests,
    )


def summarize_scenario(tables: list[Table], guests: list[Guest]) -> SeedSummary:
    """Compute basic arithmetic and constraint totals for a wedding scenario."""
    active_guests = [g for g in guests if g.rsvp_status == "confirmed"]
    pairs: set[tuple[str, str]] = set()
    for guest in active_guests:
        for rival_id in guest.keep_apart_ids:
            u, v = sorted((guest.guest_id, rival_id))
            pairs.add((u, v))

    return SeedSummary(
        table_count=len(tables),
        total_seats=sum(t.capacity for t in tables),
        non_draught_seats=sum(t.capacity for t in tables if t.zone != "draught"),
        warm_seats=sum(t.capacity for t in tables if t.zone == "warm"),
        total_wheelchair_slots=sum(t.wheelchair_slots for t in tables),
        guest_count=len(active_guests),
        elder_count=sum(1 for g in active_guests if g.is_elder),
        wheelchair_guests=sum(1 for g in active_guests if g.wheelchair),
        avoid_draught_guests=sum(1 for g in active_guests if g.avoid_draught),
        prefer_warm_guests=sum(1 for g in active_guests if g.prefer_warm),
        keep_apart_pairs=len(pairs),
        locked_guests=sum(1 for g in active_guests if g.locked_table_id is not None),
    )


if __name__ == "__main__":
    base_tables = build_base_tables()
    base_guests = build_base_guests()
    chaos = build_chaos_rsvp_delta()
    impossible = build_impossible_case_delta()

    base_summary = summarize_scenario(base_tables, base_guests)
    chaos_summary = summarize_scenario(base_tables + chaos.tables, base_guests + chaos.guests)
    impossible_summary = summarize_scenario(
        base_tables + impossible.tables,
        base_guests + impossible.guests,
    )

    print("Base:", base_summary)
    print("Chaos RSVP:", chaos_summary)
    print("Impossible Case:", impossible_summary)
