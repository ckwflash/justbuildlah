/* ==========================================================================
 * JioSync — deterministic solver + parser eval suite
 * --------------------------------------------------------------------------
 * `runSolverEvals()` is importable by the server (GET /api/eval-summary);
 * running the file directly (npm run eval) prints a colored pass/fail table
 * and exits 0 iff every case passes.
 *
 * Zero network, zero LLM, zero randomness — every assertion runs against
 * hand-built fixtures so failures are fully reproducible.
 * ========================================================================== */

import type {
  Citation,
  DestinationOption,
  EvalCaseResult,
  EvalSummary,
  ExtractedTripState,
  ParticipantProfile,
} from '../shared/types';
import { parseTelegramExport } from '../shared/telegramParser';
import { solveTripConsensus } from '../shared/solver';

/* -------------------------------------------------------------------------- */
/* tiny assert harness                                                        */
/* -------------------------------------------------------------------------- */

type ExpectFn = (label: string, expected: unknown, actual: unknown) => void;

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as Record<string, unknown>);
  const kb = Object.keys(b as Record<string, unknown>);
  if (ka.length !== kb.length) return false;
  return ka.every(
    (k) =>
      Object.prototype.hasOwnProperty.call(b, k) &&
      deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

function runCase(
  id: string,
  fixture: string,
  stage: EvalCaseResult['stage'],
  description: string,
  body: (expect: ExpectFn) => void,
): EvalCaseResult {
  const t0 = performance.now();
  const assertions: { label: string; expected: unknown; actual: unknown; ok: boolean }[] = [];
  const expect: ExpectFn = (label, expected, actual) => {
    assertions.push({ label, expected, actual, ok: deepEqual(expected, actual) });
  };
  try {
    body(expect);
  } catch (err) {
    assertions.push({ label: 'case threw', expected: 'clean run', actual: String(err), ok: false });
  }
  const durationMs = Math.round((performance.now() - t0) * 100) / 100;
  const failed = assertions.filter((a) => !a.ok);
  const first = failed[0] ?? assertions[0];
  return {
    id,
    fixture,
    stage,
    description,
    passed: assertions.length > 0 && failed.length === 0,
    expected: failed.length === 0 ? `all ${assertions.length} assertions hold` : `[${first?.label}] ${JSON.stringify(first?.expected)}`,
    actual: failed.length === 0 ? 'pass' : `[${first?.label}] ${JSON.stringify(first?.actual)}`,
    durationMs,
    message: failed.length > 0 ? `failed: ${failed.map((f) => f.label).join('; ')}` : undefined,
  };
}

/* -------------------------------------------------------------------------- */
/* fixture builders                                                           */
/* -------------------------------------------------------------------------- */

const cit = (messageId: string, sender: string, quote: string): Citation => ({
  messageId,
  sender,
  timestamp: '2026-04-10T21:14:00+08:00',
  quote,
});

function person(name: string, extra: Partial<ParticipantProfile> = {}): ParticipantProfile {
  return {
    name,
    color: '#7c8cf8',
    initials: name.slice(0, 2).toUpperCase(),
    dietary: [],
    dateConstraints: [],
    destinationVotes: [],
    notes: [],
    ...extra,
  };
}

function tripState(over: Partial<ExtractedTripState> = {}): ExtractedTripState {
  return {
    tripTitle: 'April Trip',
    durationNights: 3,
    candidateWindowStart: '2026-04-15',
    candidateWindowEnd: '2026-04-25',
    participants: [],
    destinations: [],
    overrides: [],
    unresolvedQuestions: [],
    engine: 'local-fallback',
    modelUsed: 'eval-fixtures',
    extractedAt: '2026-04-10T21:20:00+08:00',
    ...over,
  };
}

function dest(over: Partial<DestinationOption> & { name: string }): DestinationOption {
  return {
    country: 'Malaysia',
    estFlightSgd: 100,
    estNightlyStaySgd: 100,
    estDailySpendSgd: 80,
    halalFriendly: true,
    veganFriendly: true,
    tags: [],
    supporters: [],
    objectors: [],
    citations: [],
    ...over,
  };
}

/* -------------------------------------------------------------------------- */
/* the six adversarial cases                                                  */
/* -------------------------------------------------------------------------- */

function caseJsonExportParse(): EvalCaseResult {
  const jsonExport = JSON.stringify({
    name: 'SG Trip Planning',
    id: 123456,
    messages: [
      { id: 1, type: 'service', date: '2026-04-01T10:00:00+08:00', actor: 'Admin', text: 'Group created' },
      {
        id: 2,
        type: 'message',
        date: '2026-04-12T21:14:00+08:00',
        from: 'Marcus Tan',
        text: [
          { type: 'plain', text: 'Budget is ' },
          { type: 'bold', text: '$650' },
          { type: 'plain', text: ' max, halal pls' },
        ],
      },
      { id: 3, type: 'message', date: '2026-04-12T21:20:00+08:00', from: 'Wei Ling', media_type: 'voice_message', file: 'voice-message-1.ogg' },
      { id: 4, type: 'message', date: '2026-04-12T21:25:00+08:00', from: 'Aina', media_type: 'photo', file: 'beach.jpg', text: 'found this place!' },
      { id: 5, type: 'message', date: '2026-04-12T21:30:00+08:00', from: 'Dan', text: 'confirm 17-20 Apr works for me' },
    ],
  });

  const pasteLog = [
    'Marcus Tan, [12/04/2026 21:14]',
    'hello everyone, thinking April trip',
    '',
    '[2026-04-13 09:02] Aina: penang or bali?',
    '',
    'Wei Ling: me too, cheap wins',
  ].join('\n');

  return runCase(
    'telegram/json-export-parse',
    'telegram/mixed-export',
    'extract',
    'Parses Telegram Desktop result.json (entity arrays, voice-note media, service skip) and plain-text paste logs.',
    (expect) => {
      const parsed = parseTelegramExport(jsonExport);
      expect('chatName', 'SG Trip Planning', parsed.chatName);
      expect('service message skipped (5 raw -> 4 kept)', 4, parsed.messages.length);
      expect(
        'deterministic ids',
        ['msg-1', 'msg-2', 'msg-3', 'msg-4'],
        parsed.messages.map((m) => m.id),
      );
      expect(
        'entity array flattened',
        'Budget is $650 max, halal pls',
        parsed.messages[0]?.text,
      );
      expect('voice note media kind', 'audio', parsed.messages[1]?.media?.kind);
      expect('voice note mime', 'audio/ogg', parsed.messages[1]?.media?.mimeType);
      expect('voice note filename', 'voice-message-1.ogg', parsed.messages[1]?.media?.filename);
      expect('photo text kept', 'found this place!', parsed.messages[2]?.text);
      expect('photo media kind', 'image', parsed.messages[2]?.media?.kind);
      expect('sender preserved', 'Dan', parsed.messages[3]?.sender);
      expect('ISO timestamp preserved', '2026-04-12T21:14:00+08:00', parsed.messages[0]?.timestamp);

      const plain = parseTelegramExport(pasteLog);
      expect('paste: 3 messages', 3, plain.messages.length);
      expect('paste: sender', 'Marcus Tan', plain.messages[0]?.sender);
      expect('paste: DD/MM/YYYY stamp normalized', '2026-04-12T21:14:00', plain.messages[0]?.timestamp);
      expect('paste: multi-line body folded', 'hello everyone, thinking April trip', plain.messages[0]?.text);
      expect('paste: stamped-colon sender', 'Aina', plain.messages[1]?.sender);
      expect('paste: stamped-colon ts', '2026-04-13T09:02:00', plain.messages[1]?.timestamp);
      expect('paste: bare-colon sender', 'Wei Ling', plain.messages[2]?.sender);
      expect('paste: empty lines skipped', 'me too, cheap wins', plain.messages[2]?.text);
    },
  );
}

function caseSupersededUnlock(): EvalCaseResult {
  const state = tripState({
    participants: [
      person('Alice', {
        dateConstraints: [
          {
            id: 'alice-c1',
            participant: 'Alice',
            startDate: '2026-04-16',
            endDate: '2026-04-19',
            status: 'unavailable',
            reason: 'work camp (old plan)',
            citation: cit('msg-11', 'Alice', 'camp 16-19 Apr cannot make it'),
            supersededBy: 'alice-c2',
          },
          {
            id: 'alice-c2',
            participant: 'Alice',
            startDate: '2026-04-16',
            endDate: '2026-04-19',
            status: 'available',
            reason: 'camp cancelled — free again',
            citation: cit('msg-14', 'Alice', 'camp got cancelled, 16-19 Apr works now'),
          },
        ],
      }),
      person('Bob', {
        dateConstraints: [
          {
            id: 'bob-c1',
            participant: 'Bob',
            startDate: '2026-04-15',
            endDate: '2026-04-25',
            status: 'available',
            citation: cit('msg-12', 'Bob', 'any week works for me'),
          },
        ],
      }),
      person('Cara'),
    ],
    overrides: [
      {
        participant: 'Alice',
        field: 'dates',
        previousValue: 'unavailable 2026-04-16..2026-04-19',
        newValue: 'available 2026-04-16..2026-04-19',
        oldCitation: cit('msg-11', 'Alice', 'camp 16-19 Apr cannot make it'),
        newCitation: cit('msg-14', 'Alice', 'camp got cancelled, 16-19 Apr works now'),
      },
    ],
  });

  return runCase(
    'dates/override-superseded-unlocks-window',
    'dates/mind-change-alice',
    'solve',
    'A superseded unavailable constraint no longer blocks the 16-19 Apr window; grid shows the new availability.',
    (expect) => {
      const solved = solveTripConsensus(state);
      const window16 = solved.topWindows.find((w) => w.startDate === '2026-04-16');
      expect('window 16-19 Apr exists', true, window16 !== undefined);
      expect('window 16-19 Apr full attendance', 3, window16?.attendanceCount);
      expect('Alice counted available in window', true, window16?.availableParticipants.includes('Alice') === true);
      expect('no one blocked in window', 0, window16?.blockedParticipants.length);
      expect('grid: superseded day resolves to available', 'available', solved.dateGrid.byParticipant['Alice']?.['2026-04-17']?.status);
      expect('grid carries new citation', 'msg-14', solved.dateGrid.byParticipant['Alice']?.['2026-04-17']?.citation?.messageId);
      expect('no date clash emitted', 0, solved.conflicts.filter((c) => c.kind === 'DATE_CLASH').length);
    },
  );
}

function caseBindingHardCap(): EvalCaseResult {
  const state = tripState({
    participants: [
      person('Marcus', {
        budget: {
          participant: 'Marcus',
          maxSgd: 650,
          strictness: 'hard',
          includesFlights: true,
          citation: cit('msg-21', 'Marcus', 'my budget is only $650 all-in, flights included'),
        },
      }),
      person('WeiLing', {
        budget: {
          participant: 'WeiLing',
          maxSgd: 900,
          strictness: 'hard',
          includesFlights: false,
          note: 'flights booked separately',
          citation: cit('msg-22', 'WeiLing', 'S$900 max, flights I book myself'),
        },
      }),
      person('Aina', {
        budget: {
          participant: 'Aina',
          maxSgd: 800,
          strictness: 'soft',
          includesFlights: true,
          citation: cit('msg-23', 'Aina', 'ideally under $800 but flexible'),
        },
      }),
    ],
    destinations: [
      dest({ name: 'Bali', country: 'Indonesia', estFlightSgd: 500, estNightlyStaySgd: 250, estDailySpendSgd: 150, supporters: ['WeiLing', 'Aina'], citations: [cit('msg-31', 'WeiLing', 'Bali is cheap and fun')] }),
      dest({ name: 'Tokyo', country: 'Japan', estFlightSgd: 900, estNightlyStaySgd: 400, estDailySpendSgd: 250, supporters: ['Aina'], citations: [cit('msg-32', 'Aina', 'Tokyo dream but pricey')] }),
      dest({ name: 'Penang', estFlightSgd: 50, estNightlyStaySgd: 80, estDailySpendSgd: 60, supporters: ['Marcus'], citations: [cit('msg-33', 'Marcus', 'Penang food tour within budget')] }),
    ],
  });

  return runCase(
    'budget/binding-hard-cap-flags-expensive-dest',
    'budget/hard-cap-marcus-650',
    'solve',
    'Lowest hard cap (S$650) binds the group; Bali & Tokyo flagged BUDGET_EXCEEDED with exact shortfalls, Penang fits.',
    (expect) => {
      const solved = solveTripConsensus(state);
      const ba = solved.budgetAnalysis;
      expect('group hard cap', 650, ba.groupHardCapSgd);
      expect('binding participant', 'Marcus', ba.bindingParticipant);
      expect('group soft cap', 800, ba.groupSoftCapSgd);

      const bali = ba.perDestination.find((p) => p.destination === 'Bali');
      expect('Bali total/person (500+250*3+150*4)', 1850, bali?.totalEstPerPersonSgd);
      expect('Bali fails hard caps', false, bali?.fitsAllHardCaps);
      expect(
        'Marcus priced out of Bali',
        { name: 'Marcus', maxSgd: 650, shortfallSgd: 1200 },
        bali?.pricedOutParticipants.find((p) => p.name === 'Marcus'),
      );
      expect(
        'WeiLing (no flights) priced out of Bali',
        { name: 'WeiLing', maxSgd: 900, shortfallSgd: 450 },
        bali?.pricedOutParticipants.find((p) => p.name === 'WeiLing'),
      );

      const tokyo = ba.perDestination.find((p) => p.destination === 'Tokyo');
      expect('Tokyo total/person (900+400*3+250*4)', 3100, tokyo?.totalEstPerPersonSgd);
      expect('Tokyo fails hard caps', false, tokyo?.fitsAllHardCaps);
      expect(
        'Marcus shortfall on Tokyo',
        2450,
        tokyo?.pricedOutParticipants.find((p) => p.name === 'Marcus')?.shortfallSgd,
      );

      const penang = ba.perDestination.find((p) => p.destination === 'Penang');
      expect('Penang total/person (50+80*3+60*4)', 530, penang?.totalEstPerPersonSgd);
      expect('Penang fits everyone', true, penang?.fitsAllHardCaps);
      expect('Penang prices nobody out', 0, penang?.pricedOutParticipants.length);

      const budgetBlockers = solved.conflicts.filter((c) => c.kind === 'BUDGET_EXCEEDED');
      expect(
        'BUDGET_EXCEEDED for Bali and Tokyo only',
        ['conflict-budget-bali', 'conflict-budget-tokyo'],
        budgetBlockers.map((c) => c.id).sort(),
      );
      expect(
        'blocker cites Marcus budget message verbatim',
        true,
        budgetBlockers.some((c) => c.citations.some((q) => q.quote === 'my budget is only $650 all-in, flights included')),
      );
      expect('Marcus listed as affected', true, budgetBlockers[0]?.affectedParticipants.includes('Marcus') === true);
    },
  );
}

function caseHalalVeto(): EvalCaseResult {
  const state = tripState({
    participants: [
      person('Farah', {
        dietary: [
          {
            participant: 'Farah',
            requirement: 'halal only please',
            strictness: 'hard',
            citation: cit('msg-41', 'Farah', 'halal only please, religious obligation'),
          },
        ],
      }),
      person('Marcus'),
    ],
    destinations: [
      dest({ name: 'Tokyo', country: 'Japan', estFlightSgd: 900, estNightlyStaySgd: 400, estDailySpendSgd: 250, halalFriendly: false, veganFriendly: true, supporters: ['Marcus', 'Farah'], citations: [cit('msg-42', 'Marcus', 'Tokyo food scene is legendary')] }),
      dest({ name: 'Osaka', country: 'Japan', estFlightSgd: 880, estNightlyStaySgd: 380, estDailySpendSgd: 240, halalFriendly: true, veganFriendly: true, supporters: ['Marcus'], citations: [cit('msg-43', 'Marcus', 'Osaka works too, plenty halal spots')] }),
    ],
  });

  return runCase(
    'dietary/halal-veto-flags-non-halal-dest',
    'dietary/hard-halal-farah',
    'solve',
    'A hard halal requirement raises a DIETARY_GAP blocker with verbatim citation against a non-halal destination, and ranking demotes it.',
    (expect) => {
      const solved = solveTripConsensus(state);
      const gap = solved.conflicts.find((c) => c.kind === 'DIETARY_GAP');
      expect('DIETARY_GAP emitted', true, gap !== undefined);
      expect('severity is blocker', 'blocker', gap?.severity);
      expect('Farah is affected', ['Farah'], gap?.affectedParticipants);
      expect(
        'verbatim dietary citation',
        true,
        gap?.citations.some((c) => c.quote === 'halal only please, religious obligation') === true,
      );
      expect(
        'offending destination cited',
        true,
        gap?.citations.some((c) => c.messageId === 'msg-42') === true,
      );
      expect('summary names Tokyo', true, gap?.summary.includes('Tokyo') === true);
      expect('halal-friendly Osaka wins ranking', 'Osaka', solved.topDestination);
    },
  );
}

function caseZeroFullAttendance(): EvalCaseResult {
  const state = tripState({
    durationNights: 2,
    candidateWindowStart: '2026-05-01',
    candidateWindowEnd: '2026-05-08',
    participants: [
      person('JunWei', {
        dateConstraints: [
          { id: 'jw-1', participant: 'JunWei', startDate: '2026-05-01', endDate: '2026-05-04', status: 'unavailable', reason: 'work camp', citation: cit('msg-51', 'JunWei', 'KCAMP work camp 1-4 May, cannot move') },
        ],
      }),
      person('Mei', {
        dateConstraints: [
          { id: 'mei-1', participant: 'Mei', startDate: '2026-05-05', endDate: '2026-05-08', status: 'unavailable', reason: 'overseas wedding', citation: cit('msg-52', 'Mei', 'wedding in Bali 5-8 May, flights booked') },
        ],
      }),
      person('Danish', {
        dateConstraints: [
          { id: 'da-1', participant: 'Danish', startDate: '2026-05-06', endDate: '2026-05-08', status: 'unavailable', reason: 'exam week', citation: cit('msg-53', 'Danish', 'exam week 6-8 May, no choices') },
        ],
      }),
    ],
  });

  return runCase(
    'dates/zero-full-attendance-surfaces-clash',
    'dates/three-way-block-may',
    'solve',
    'When every window has at least one blocked person, the max-attendance window ranks first AND a DATE_CLASH blocker cites the blocking messages.',
    (expect) => {
      const solved = solveTripConsensus(state);
      expect('windows generated', 6, solved.topWindows.length);
      expect('no window fits everyone', false, solved.topWindows.some((w) => w.attendanceCount === w.totalParticipants));
      expect('best window ranked first', '2026-05-01', solved.bestWindow?.startDate);
      expect('best window attendance', 2, solved.bestWindow?.attendanceCount);
      expect('total participants', 3, solved.bestWindow?.totalParticipants);
      expect('best window has a blocked person', 1, solved.bestWindow?.blockedParticipants.length);
      const clash = solved.conflicts.find((c) => c.kind === 'DATE_CLASH');
      expect('DATE_CLASH emitted', true, clash !== undefined);
      expect('DATE_CLASH is a blocker', 'blocker', clash?.severity);
      expect('clash cites blocking messages', true, (clash?.citations.length ?? 0) >= 1);
      expect(
        'clash citation is the blocking constraint',
        true,
        clash?.citations.some((c) => c.quote === 'KCAMP work camp 1-4 May, cannot move') === true,
      );
      expect('clash affects all three', 3, clash?.affectedParticipants.length);
    },
  );
}

function caseMultiConflict(): EvalCaseResult {
  const paceCiteA = cit('msg-61', 'Ada', 'one or two activities a day max, I am chill');
  const paceCiteB = cit('msg-62', 'Ben', 'wake 7am, hit every spot, packed itinerary');
  const state = tripState({
    participants: [
      person('Ada', { pace: { value: 'chill', citation: paceCiteA } }),
      person('Ben', { pace: { value: 'packed', citation: paceCiteB } }),
      person('Cara'),
      person('Dan'),
    ],
    destinations: [
      dest({ name: 'Bangkok', country: 'Thailand', estFlightSgd: 400, estNightlyStaySgd: 180, estDailySpendSgd: 120, supporters: ['Ada', 'Ben'], citations: [cit('msg-63', 'Ada', 'Bangkok street food heaven')] }),
      dest({ name: 'Taipei', country: 'Taiwan', estFlightSgd: 450, estNightlyStaySgd: 200, estDailySpendSgd: 130, supporters: ['Cara', 'Dan'], citations: [cit('msg-64', 'Cara', 'Taipei hot springs and hikes')] }),
    ],
    unresolvedQuestions: ['Who pays for group transport?', 'One long weekend or 4 days?'],
  });

  return runCase(
    'pace-and-split/multi-conflict-detection',
    'pace-split/four-person-deadlock',
    'solve',
    'Simultaneous PACE_MISMATCH + SPLIT_DESTINATION warnings fire, topDestination nulls out, and readiness takes the penalty.',
    (expect) => {
      const solved = solveTripConsensus(state);
      const pace = solved.conflicts.find((c) => c.kind === 'PACE_MISMATCH');
      expect('PACE_MISMATCH emitted', true, pace !== undefined);
      expect('pace is a warning', 'warning', pace?.severity);
      expect('pace cites both speakers', 2, pace?.citations.length);
      expect('pace affects chill + packed', ['Ada', 'Ben'], pace?.affectedParticipants);

      const split = solved.conflicts.find((c) => c.kind === 'SPLIT_DESTINATION');
      expect('SPLIT_DESTINATION emitted', true, split !== undefined);
      expect('split is a warning', 'warning', split?.severity);
      expect('split lists all voters', ['Ada', 'Ben', 'Cara', 'Dan'], split?.affectedParticipants);

      expect('no clear winner while split', null, solved.topDestination);
      expect('readiness penalised below perfect', true, solved.readinessScore < 100);
      expect('destination sub-score penalised', true, solved.breakdown.destination < 100);
      expect('alignment penalised by open questions', 90, solved.breakdown.alignment);
      expect('summary bullets non-empty', true, solved.summaryBullets.length >= 3);
    },
  );
}

/* -------------------------------------------------------------------------- */
/* runner + CLI                                                               */
/* -------------------------------------------------------------------------- */

/** Runs every eval case and rolls them up into an EvalSummary. */
export function runSolverEvals(): EvalSummary {
  const results = [
    caseJsonExportParse(),
    caseSupersededUnlock(),
    caseBindingHardCap(),
    caseHalalVeto(),
    caseZeroFullAttendance(),
    caseMultiConflict(),
  ];

  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const durations = results.map((r) => r.durationMs);
  const slowest = results.reduce((max, r) => (r.durationMs > max.durationMs ? r : max), results[0]);

  return {
    totalCases: results.length,
    passed,
    failed,
    passRate: results.length === 0 ? 1 : passed / results.length,
    meanDurationMs: Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 100) / 100,
    slowestCase: slowest ? { id: slowest.id, durationMs: slowest.durationMs } : null,
    failures: results.filter((r) => !r.passed),
    ok: failed === 0,
    ranAt: new Date().toISOString(),
  };
}

const GREEN = '\u001b[32m';
const RED = '\u001b[31m';
const YELLOW = '\u001b[33m';
const DIM = '\u001b[2m';
const BOLD = '\u001b[1m';
const RESET = '\u001b[0m';

function main(): void {
  const summary = runSolverEvals();
  const lines: string[] = [];
  lines.push(`${BOLD}JioSync solver evals${RESET}`);
  lines.push(DIM + '─'.repeat(72) + RESET);

  // Re-run for the table so per-case rows render with fresh timings;
  // the summary above remains the authoritative gate.
  const tableResults = [
    caseJsonExportParse(),
    caseSupersededUnlock(),
    caseBindingHardCap(),
    caseHalalVeto(),
    caseZeroFullAttendance(),
    caseMultiConflict(),
  ];
  for (const r of tableResults) {
    const mark = r.passed ? `${GREEN}✔ PASS${RESET}` : `${RED}✘ FAIL${RESET}`;
    const dur = `${DIM}${r.durationMs.toFixed(1)}ms${RESET}`;
    lines.push(`${mark}  ${r.id.padEnd(44)} ${dur}`);
    if (!r.passed) {
      lines.push(`      ${RED}${r.expected}${RESET}`);
      lines.push(`      ${GREEN}${r.actual}${RESET}`);
      if (r.message) lines.push(`      ${YELLOW}${r.message}${RESET}`);
    }
  }

  lines.push(DIM + '─'.repeat(72) + RESET);
  const headline = summary.ok ? `${GREEN}ALL GREEN${RESET}` : `${RED}FAILURES${RESET}`;
  lines.push(
    `${headline}  ${summary.passed}/${summary.totalCases} passed · pass rate ${(summary.passRate * 100).toFixed(1)}% · mean ${summary.meanDurationMs}ms` +
      (summary.slowestCase ? ` · slowest ${summary.slowestCase.id} (${summary.slowestCase.durationMs}ms)` : ''),
  );
  // eslint-disable-next-line no-console
  console.log(lines.join('\n'));
  process.exitCode = summary.ok ? 0 : 1;
}

const argv1 = process.argv[1] ?? '';
if (argv1.endsWith('eval-solver.ts') || argv1.endsWith('eval-solver.mjs') || argv1.endsWith('eval-solver.js')) {
  main();
}