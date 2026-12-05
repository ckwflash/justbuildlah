/* ==========================================================================
 * JioSync — deterministic consensus & constraint solver
 * --------------------------------------------------------------------------
 * ZERO LLM calls, ZERO randomness: the same ExtractedTripState always
 * produces byte-identical SolvedConsensus output. Pure TypeScript over the
 * shared domain contract in ./types.
 *
 * Stages computed here:
 *   dateGrid          every candidate date x participant availability cell
 *   topWindows        sliding (durationNights + 1) windows, scored + ranked
 *   budgetAnalysis    group caps, per-destination cost, priced-out list
 *   conflicts         DATE_CLASH / BUDGET_EXCEEDED / DIETARY_GAP /
 *                     PACE_MISMATCH / SPLIT_DESTINATION with citations
 *   topDestination    best support/feasibility tradeoff (null when split)
 *   readinessScore    weighted 0–100 roll-up + summary bullets
 * ========================================================================== */

import type {
  BudgetAnalysis,
  Citation,
  ConflictItem,
  DateAvailabilityStatus,
  DateConstraint,
  DateGrid,
  DateWindowScore,
  DestinationOption,
  ExtractedTripState,
  ISODate,
  ParticipantProfile,
  SolvedConsensus,
} from './types';

/** Hard safety cap on the candidate grid length (days). */
const MAX_GRID_DAYS = 45;
/** How many ranked windows we surface. */
const TOP_WINDOW_COUNT = 6;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* -------------------------------------------------------------------------- */
/* date helpers                                                               */
/* -------------------------------------------------------------------------- */

function parseISODate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatISODate(d: Date): ISODate {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

/** Every ISO date from start..end inclusive, capped at MAX_GRID_DAYS. */
function listDates(start: ISODate, end: ISODate): ISODate[] {
  const s = parseISODate(start);
  const e = parseISODate(end);
  if (!s || !e || s > e) return [];
  const dates: ISODate[] = [];
  let cursor = s;
  while (cursor <= e && dates.length < MAX_GRID_DAYS) {
    dates.push(formatISODate(cursor));
    cursor = addDays(cursor, 1);
  }
  return dates;
}

/** "17–20 Apr", "28 Apr–02 May", "20 Dec 2026–03 Jan 2027". */
function rangeLabel(startDate: ISODate, endDate: ISODate): string {
  const s = parseISODate(startDate);
  const e = parseISODate(endDate);
  if (!s || !e) return `${startDate}–${endDate}`;
  const sd = s.getUTCDate();
  const ed = e.getUTCDate();
  const sm = MONTHS_SHORT[s.getUTCMonth()];
  const em = MONTHS_SHORT[e.getUTCMonth()];
  const sameMonthYear = s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear();
  if (sameMonthYear) return `${sd}–${ed} ${sm}`;
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  if (sameYear) return `${sd} ${sm}–${ed} ${em}`;
  return `${sd} ${sm} ${s.getUTCFullYear()}–${ed} ${em} ${e.getUTCFullYear()}`;
}

/* -------------------------------------------------------------------------- */
/* availability resolution                                                    */
/* -------------------------------------------------------------------------- */

const STATUS_RANK: Record<DateAvailabilityStatus, number> = {
  available: 0,
  prefer_avoid: 1,
  unavailable: 2,
};

interface ResolvedDay {
  status: DateAvailabilityStatus;
  constraint: DateConstraint;
}

/**
 * Resolve one participant's status for one date across all ACTIVE
 * (`!supersededBy`) constraints. Priority: unavailable > prefer_avoid >
 * available; among equal priorities the later array entry wins (mind-change
 * overrides recorded without a `supersededBy` chain still apply).
 */
function resolveDay(participant: ParticipantProfile, date: ISODate): ResolvedDay | null {
  let best: ResolvedDay | null = null;
  for (const c of participant.dateConstraints) {
    if (c.supersededBy) continue; // overridden by a later message — ignore
    if (date < c.startDate || date > c.endDate) continue;
    if (!best || STATUS_RANK[c.status] >= STATUS_RANK[best.constraint.status]) {
      best = { status: c.status, constraint: c };
    }
  }
  return best;
}

/* -------------------------------------------------------------------------- */
/* 1. Date grid                                                               */
/* -------------------------------------------------------------------------- */

function buildDateGrid(state: ExtractedTripState, dates: ISODate[]): DateGrid {
  const byParticipant: DateGrid['byParticipant'] = {};
  for (const p of state.participants) {
    const row: Record<string, { status: DateAvailabilityStatus | 'unknown'; citation?: Citation }> = {};
    for (const date of dates) {
      const resolved = resolveDay(p, date);
      if (resolved) row[date] = { status: resolved.status, citation: resolved.constraint.citation };
      // Omitted cells default to 'unknown' (participant never spoke about it).
    }
    byParticipant[p.name] = row;
  }
  return { dates, byParticipant };
}

/* -------------------------------------------------------------------------- */
/* 2. Candidate date windows                                                  */
/* -------------------------------------------------------------------------- */

interface WindowFacts {
  window: DateWindowScore;
  /** Citations behind each prefer_avoid participant in this window. */
  avoidCitations: Citation[];
}

function buildWindows(state: ExtractedTripState, dates: ISODate[]): { all: DateWindowScore[]; facts: WindowFacts[] } {
  const all: DateWindowScore[] = [];
  const facts: WindowFacts[] = [];
  if (dates.length === 0 || state.participants.length === 0) return { all, facts };

  const nights = Math.max(0, Math.floor(state.durationNights));
  const winLen = Math.max(1, Math.min(nights + 1, dates.length));
  const total = state.participants.length;

  for (let startIdx = 0; startIdx + winLen <= dates.length; startIdx += 1) {
    const windowDates = dates.slice(startIdx, startIdx + winLen);
    const startDate = windowDates[0];
    const endDate = windowDates[windowDates.length - 1];

    const availableParticipants: string[] = [];
    const preferAvoidParticipants: string[] = [];
    const avoidCitations: Citation[] = [];
    const blockedParticipants: { name: string; reason: string; citation: Citation }[] = [];

    for (const p of state.participants) {
      let worst: ResolvedDay | null = null; // highest-rank status across window
      let firstAvoid: ResolvedDay | null = null;
      for (const date of windowDates) {
        const resolved = resolveDay(p, date);
        if (!resolved) continue; // unknown day — no signal
        if (!worst || STATUS_RANK[resolved.status] > STATUS_RANK[worst.status]) worst = resolved;
        if (resolved.status === 'prefer_avoid' && !firstAvoid) firstAvoid = resolved;
      }
      if (!worst) continue; // fully unknown: neither in nor out
      if (worst.status === 'unavailable') {
        blockedParticipants.push({
          name: p.name,
          reason: worst.constraint.reason ?? `Unavailable ${worst.constraint.startDate} to ${worst.constraint.endDate}`,
          citation: worst.constraint.citation,
        });
      } else if (worst.status === 'prefer_avoid') {
        preferAvoidParticipants.push(p.name);
        if (firstAvoid) avoidCitations.push(firstAvoid.constraint.citation);
      } else {
        availableParticipants.push(p.name);
      }
    }

    const attendanceCount = total - blockedParticipants.length;
    const attFrac = attendanceCount / total;
    const avoidFrac = preferAvoidParticipants.length / total;
    const availFrac = availableParticipants.length / total;
    const raw = attFrac - 0.15 * avoidFrac + 0.05 * availFrac;
    const score = Math.round(Math.min(1, Math.max(0, raw)) * 10_000) / 10_000;

    const blockedNames = blockedParticipants.map((b) => b.name);
    const suffix =
      blockedNames.length === 0
        ? ' in'
        : ` (${blockedNames.slice(0, 3).join(', ')}${blockedNames.length > 3 ? ` +${blockedNames.length - 3}` : ''} blocked)`;

    const window: DateWindowScore = {
      startDate,
      endDate,
      nights,
      availableParticipants,
      preferAvoidParticipants,
      blockedParticipants,
      attendanceCount,
      totalParticipants: total,
      score,
      label: `${rangeLabel(startDate, endDate)} · ${attendanceCount}/${total}${suffix}`,
    };
    all.push(window);
    facts.push({ window, avoidCitations });
  }

  // Sort: attendance first, then score, then earliest start date wins ties.
  const sorted = [...all].sort(
    (a, b) => b.attendanceCount - a.attendanceCount || b.score - a.score || a.startDate.localeCompare(b.startDate),
  );
  return { all, facts: sorted.map((w) => facts.find((f) => f.window === w) as WindowFacts) };
}

/* -------------------------------------------------------------------------- */
/* 3. Budget analysis                                                         */
/* -------------------------------------------------------------------------- */

function destinationCostSgd(dest: DestinationOption, durationNights: number): number {
  const nights = Math.max(0, Math.floor(durationNights));
  return Math.round(dest.estFlightSgd + dest.estNightlyStaySgd * nights + dest.estDailySpendSgd * (nights + 1));
}

/** Effective cost compared against a participant's cap (flight-inclusive?). */
function compareCostSgd(totalCost: number, flightCost: number, includesFlights: boolean): number {
  return includesFlights ? totalCost : totalCost - flightCost;
}

function buildBudgetAnalysis(state: ExtractedTripState): BudgetAnalysis {
  const withBudget = state.participants.filter((p): p is ParticipantProfile & { budget: NonNullable<ParticipantProfile['budget']> } => p.budget !== undefined);
  const hardHolders = withBudget.filter((p) => p.budget.strictness === 'hard');
  const softHolders = withBudget.filter((p) => p.budget.strictness === 'soft');

  const pickLowest = (holders: typeof withBudget): typeof withBudget[number] | null => {
    if (holders.length === 0) return null;
    return holders.reduce((min, p) => (p.budget.maxSgd < min.budget.maxSgd ? p : min));
  };

  const binding = pickLowest(hardHolders) ?? pickLowest(withBudget);
  const lowestHard = pickLowest(hardHolders);
  const lowestSoft = pickLowest(softHolders);

  const perDestination = state.destinations.map((dest) => {
    const total = destinationCostSgd(dest, state.durationNights);
    const pricedOutParticipants: { name: string; maxSgd: number; shortfallSgd: number }[] = [];
    let hardCapBroken = false;
    for (const p of withBudget) {
      const cost = compareCostSgd(total, dest.estFlightSgd, p.budget.includesFlights);
      if (cost > p.budget.maxSgd) {
        pricedOutParticipants.push({ name: p.name, maxSgd: p.budget.maxSgd, shortfallSgd: cost - p.budget.maxSgd });
        if (p.budget.strictness === 'hard') hardCapBroken = true;
      }
    }
    return { destination: dest.name, totalEstPerPersonSgd: total, fitsAllHardCaps: !hardCapBroken, pricedOutParticipants };
  });

  return {
    groupHardCapSgd: lowestHard ? lowestHard.budget.maxSgd : null,
    groupSoftCapSgd: lowestSoft ? lowestSoft.budget.maxSgd : null,
    bindingParticipant: binding ? binding.name : null,
    perDestination,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. Dietary compatibility                                                   */
/* -------------------------------------------------------------------------- */

function dietaryConflictFor(participant: ParticipantProfile, dest: DestinationOption): string | null {
  for (const d of participant.dietary) {
    if (d.strictness !== 'hard') continue;
    const req = d.requirement.toLowerCase();
    if (/halal|muslim|pork/.test(req) && !dest.halalFriendly) return 'halal';
    if (/vegan|vegetarian/.test(req) && !dest.veganFriendly) return 'vegan';
  }
  return null;
}

function destinationIsDietaryCompatible(state: ExtractedTripState, dest: DestinationOption): boolean {
  return !state.participants.some((p) => dietaryConflictFor(p, dest) !== null);
}

/* -------------------------------------------------------------------------- */
/* 5. Conflicts                                                               */
/* -------------------------------------------------------------------------- */

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}

function buildConflicts(
  state: ExtractedTripState,
  windows: { all: DateWindowScore[]; facts: WindowFacts[] },
  split: boolean,
): ConflictItem[] {
  const conflicts: ConflictItem[] = [];
  const total = state.participants.length;
  const bestFacts = windows.facts[0] ?? null;

  /* ---- DATE_CLASH ------------------------------------------------------ */
  const anyFullAttendance = windows.all.some((w) => w.attendanceCount === w.totalParticipants);
  if (!anyFullAttendance && bestFacts) {
    const best = bestFacts.window;
    const blocked = best.blockedParticipants;
    conflicts.push({
      id: 'conflict-date-clash',
      kind: 'DATE_CLASH',
      severity: 'blocker',
      title: 'No date works for everyone',
      summary:
        `Nobody in the candidate window gets all ${total} participants in — the best option ` +
        `(${best.label}) still blocks ${blocked.map((b) => b.name).join(', ') || 'someone'}.`,
      affectedParticipants: [...new Set(windows.all.flatMap((w) => w.blockedParticipants.map((b) => b.name)))],
      citations: blocked.map((b) => b.citation),
    });
  } else if (bestFacts && bestFacts.window.preferAvoidParticipants.length > 0) {
    const best = bestFacts.window;
    conflicts.push({
      id: 'conflict-date-clash',
      kind: 'DATE_CLASH',
      severity: 'warning',
      title: 'Best dates have reluctant participants',
      summary:
        `${best.label} fits everyone, but ${best.preferAvoidParticipants.join(', ')} would rather travel a ` +
        `different week — expect friction, not a veto.`,
      affectedParticipants: [...best.preferAvoidParticipants],
      citations: bestFacts.avoidCitations,
    });
  }

  /* ---- BUDGET_EXCEEDED ------------------------------------------------- */
  const supportedDests = state.destinations.filter((d) => d.supporters.length > 0);
  for (const dest of supportedDests) {
    const totalCost = destinationCostSgd(dest, state.durationNights);
    const violators = state.participants.filter((p) => {
      if (!p.budget || p.budget.strictness !== 'hard') return false;
      return compareCostSgd(totalCost, dest.estFlightSgd, p.budget.includesFlights) > p.budget.maxSgd;
    });
    if (violators.length === 0) continue;
    conflicts.push({
      id: `conflict-budget-${slug(dest.name)}`,
      kind: 'BUDGET_EXCEEDED',
      severity: 'blocker',
      title: `${dest.name} breaks ${violators.map((v) => v.name).join(', ')}'s hard cap`,
      summary:
        `${dest.name} costs ~S$${totalCost}/person but ${violators
          .map((v) => `${v.name}'s cap is S$${v.budget?.maxSgd}`)
          .join(' and ')} — they will not join at this price.`,
      affectedParticipants: violators.map((v) => v.name),
      citations: [
        ...violators.map((v) => v.budget?.citation).filter((c): c is Citation => c !== undefined),
        ...(dest.citations[0] ? [dest.citations[0]] : []),
      ],
    });
  }

  /* ---- DIETARY_GAP ------------------------------------------------------ */
  const relevantDests = [...new Map([...supportedDests, ...state.destinations].map((d) => [d.name, d])).values()];
  for (const p of state.participants) {
    const gaps = relevantDests
      .map((dest) => ({ dest, kind: dietaryConflictFor(p, dest) }))
      .filter((x): x is { dest: DestinationOption; kind: string } => x.kind !== null);
    if (gaps.length === 0) continue;
    const hardDietary = p.dietary.filter((d) => d.strictness === 'hard');
    conflicts.push({
      id: `conflict-dietary-${slug(p.name)}`,
      kind: 'DIETARY_GAP',
      severity: 'blocker',
      title: `${p.name}'s ${gaps.map((g) => g.kind).join('/')} requirement rules out ${gaps.length} destination${gaps.length > 1 ? 's' : ''}`,
      summary:
        `${p.name} has a hard "${hardDietary.map((d) => d.requirement).join('; ')}" requirement, but ` +
        `${gaps.map((g) => g.dest.name).join(', ')} is not a fit.`,
      affectedParticipants: [p.name],
      citations: [
        ...hardDietary.map((d) => d.citation),
        ...gaps.map((g) => g.dest.citations[0]).filter((c): c is Citation => c !== undefined),
      ],
    });
  }

  /* ---- PACE_MISMATCH ------------------------------------------------------ */
  const chillers = state.participants.filter((p) => p.pace?.value === 'chill');
  const packers = state.participants.filter((p) => p.pace?.value === 'packed');
  if (chillers.length > 0 && packers.length > 0) {
    conflicts.push({
      id: 'conflict-pace-mismatch',
      kind: 'PACE_MISMATCH',
      severity: 'warning',
      title: 'Chillers vs packers in the same group',
      summary:
        `${chillers.map((p) => p.name).join(', ')} want a chill itinerary while ` +
        `${packers.map((p) => p.name).join(', ')} want it packed — cap daily stops or split days.`,
      affectedParticipants: [...chillers, ...packers].map((p) => p.name),
      citations: [...chillers, ...packers]
        .map((p) => p.pace?.citation)
        .filter((c): c is Citation => c !== undefined),
    });
  }

  /* ---- SPLIT_DESTINATION -------------------------------------------------- */
  if (split) {
    const voters = new Set<string>();
    for (const d of supportedDests) for (const s of d.supporters) voters.add(s);
    conflicts.push({
      id: 'conflict-split-destination',
      kind: 'SPLIT_DESTINATION',
      severity: 'warning',
      title: 'Destination vote is split',
      summary:
        `${supportedDests.length} destinations each have backers (${[...voters].join(', ')}) but nobody holds ` +
        `a >50% majority — the group needs a poll or a compromise shortlist.`,
      affectedParticipants: [...voters],
      citations: supportedDests.flatMap((d) => d.citations).slice(0, 6),
    });
  }

  return conflicts;
}

/* -------------------------------------------------------------------------- */
/* 6. Readiness score                                                          */
/* -------------------------------------------------------------------------- */

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

/* -------------------------------------------------------------------------- */
/* public API                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Deterministic consensus solver. Same input state -> identical output, every
 * run, no I/O, no randomness, no LLM calls.
 */
export function solveTripConsensus(state: ExtractedTripState): SolvedConsensus {
  /* ---- dates ---------------------------------------------------------- */
  const dates = listDates(state.candidateWindowStart, state.candidateWindowEnd);
  const dateGrid = buildDateGrid(state, dates);
  const { all: allWindows, facts } = buildWindows(state, dates);
  const topWindows = facts.slice(0, TOP_WINDOW_COUNT).map((f) => f.window);
  const bestWindow = topWindows[0] ?? null;

  /* ---- budget ---------------------------------------------------------- */
  const budgetAnalysis = buildBudgetAnalysis(state);

  /* ---- destination split detection -------------------------------------- */
  const supportedDests = state.destinations.filter((d) => d.supporters.length > 0);
  const voterSet = new Set<string>();
  for (const d of supportedDests) for (const s of d.supporters) voterSet.add(s);
  const hasMajority = supportedDests.some((d) => d.supporters.length > voterSet.size / 2);
  const split = supportedDests.length >= 2 && !hasMajority;

  /* ---- top destination ranking ------------------------------------------ */
  const ranked = [...state.destinations].sort((a, b) => {
    const aEntry = budgetAnalysis.perDestination.find((p) => p.destination === a.name);
    const bEntry = budgetAnalysis.perDestination.find((p) => p.destination === b.name);
    const aFits = aEntry ? aEntry.fitsAllHardCaps : false;
    const bFits = bEntry ? bEntry.fitsAllHardCaps : false;
    if (aFits !== bFits) return aFits ? -1 : 1;
    const aDiet = destinationIsDietaryCompatible(state, a);
    const bDiet = destinationIsDietaryCompatible(state, b);
    if (aDiet !== bDiet) return aDiet ? -1 : 1;
    const aNet = a.supporters.length - a.objectors.length;
    const bNet = b.supporters.length - b.objectors.length;
    if (aNet !== bNet) return bNet - aNet;
    return (
      destinationCostSgd(a, state.durationNights) - destinationCostSgd(b, state.durationNights) ||
      a.name.localeCompare(b.name)
    );
  });
  const topDest = ranked[0] ?? null;
  const topEntry = topDest ? budgetAnalysis.perDestination.find((p) => p.destination === topDest.name) : undefined;
  const topDestination = split ? null : topDest ? topDest.name : null;

  /* ---- conflicts --------------------------------------------------------- */
  const conflicts = buildConflicts(state, { all: allWindows, facts }, split);

  /* ---- readiness breakdown ------------------------------------------------ */
  const totalParticipants = state.participants.length || 1;

  let datesScore = 0;
  if (bestWindow) {
    datesScore = (100 * bestWindow.attendanceCount) / totalParticipants;
    if (bestWindow.preferAvoidParticipants.length > 0) datesScore -= 8;
  }
  datesScore = clamp100(datesScore);

  let budgetScore: number;
  if (state.destinations.length === 0) {
    budgetScore = 50; // nothing priced yet
  } else if (topEntry && topEntry.fitsAllHardCaps) {
    budgetScore = 100;
  } else {
    const hardViolators = topEntry ? topEntry.pricedOutParticipants.length : 0;
    budgetScore = clamp100(100 - 20 * hardViolators);
  }

  let destinationScore = 0;
  if (state.destinations.length > 0) {
    destinationScore += 30; // options exist
    if (supportedDests.length > 0) destinationScore += 20; // people have opinions
    if (!split) destinationScore += 25; // no deadlock
    if (topEntry && topEntry.fitsAllHardCaps) destinationScore += 25; // affordable for all
  }
  destinationScore = clamp100(destinationScore);

  const dietaryBlockers = conflicts.filter((c) => c.kind === 'DIETARY_GAP' && c.severity === 'blocker').length;
  const dietaryScore = clamp100(100 - 20 * dietaryBlockers);

  const alignmentScore = clamp100(100 - 8 * state.overrides.length - 5 * state.unresolvedQuestions.length);

  const readinessScore = clamp100(
    0.3 * datesScore + 0.25 * budgetScore + 0.2 * destinationScore + 0.15 * dietaryScore + 0.1 * alignmentScore,
  );

  /* ---- summary bullets ------------------------------------------------------ */
  const summaryBullets: string[] = [];
  if (bestWindow) {
    summaryBullets.push(
      bestWindow.blockedParticipants.length === 0
        ? `Best dates: ${bestWindow.label} — everyone can make it.`
        : `Best dates: ${bestWindow.label} — needs a workaround for ${bestWindow.blockedParticipants
            .map((b) => b.name)
            .join(', ')}.`,
    );
  } else {
    summaryBullets.push('No date windows could be generated — the candidate window looks malformed.');
  }
  if (budgetAnalysis.groupHardCapSgd !== null && budgetAnalysis.bindingParticipant) {
    summaryBullets.push(
      `Budget is set by ${budgetAnalysis.bindingParticipant}'s S$${budgetAnalysis.groupHardCapSgd} hard cap.`,
    );
  }
  if (topDestination && topEntry) {
    summaryBullets.push(`${topDestination} leads at ~S$${topEntry.totalEstPerPersonSgd}/person.`);
  } else if (split) {
    summaryBullets.push('Destination vote is split — run a Telegram poll to break the tie.');
  }
  const blockerCount = conflicts.filter((c) => c.severity === 'blocker').length;
  const warningCount = conflicts.length - blockerCount;
  summaryBullets.push(`${blockerCount} blocker${blockerCount === 1 ? '' : 's'}, ${warningCount} warning${warningCount === 1 ? '' : 's'} to resolve.`);
  if (state.unresolvedQuestions.length > 0) {
    summaryBullets.push(`${state.unresolvedQuestions.length} open question${state.unresolvedQuestions.length === 1 ? '' : 's'} the group still has to answer.`);
  }

  return {
    readinessScore,
    breakdown: {
      dates: datesScore,
      budget: budgetScore,
      destination: destinationScore,
      dietary: dietaryScore,
      alignment: alignmentScore,
    },
    dateGrid,
    topWindows,
    bestWindow,
    budgetAnalysis,
    topDestination,
    conflicts,
    summaryBullets,
  };
}