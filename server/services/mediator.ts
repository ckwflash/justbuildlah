/* ==========================================================================
 * JioSync — stage 3: compromises + voice briefing
 * ---------------------------------------------------------------------------
 * Once the solver has named the conflicts, JioSync has to propose something a
 * real Singaporean group would actually accept:
 *
 *   generateCompromises()  grounded proposals with a Telegram poll each.
 *                          Gemini 4 + Google Search grounding when a key is
 *                          present (real flight/hotel/visa prices, real URLs);
 *                          a deterministic grounded engine otherwise so the
 *                          Compromise tab and poll launcher always work.
 *
 *   synthesizeVoiceBriefing()  Gemini Audio TTS -> WAV, or an empty payload so
 *                          the client falls back to the Web Speech API.
 * ========================================================================== */

import { GoogleGenAI } from '@google/genai';

import type {
  ChatMessage,
  CompromiseProposal,
  DestinationOption,
  ExtractedTripState,
  GroundedSource,
  ParticipantProfile,
  SolvedConsensus,
} from '../../shared/types.js';

import { GEMINI_MODEL_CHAIN, resolveApiKey } from './geminiExtractor.js';

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function money(value: number): string {
  return `$${Math.round(value)}`;
}

/** "24–26 Apr (2N3D)" style label for a window. */
function labelRange(start: string, end: string, nights: number): string {
  const startDay = start.slice(8, 10).replace(/^0/, '');
  const endDay = end.slice(8, 10).replace(/^0/, '');
  const fmt = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleString('en-SG', {
      month: 'short',
      timeZone: 'UTC',
    });
  const startMonth = fmt(start);
  const endMonth = fmt(end);
  const range =
    startMonth === endMonth
      ? `${startDay}\u2013${endDay} ${endMonth}`
      : `${startDay} ${startMonth} \u2013 ${endDay} ${endMonth}`;
  return `${range} (${nights}N${nights + 1}D)`;
}

/** All-in per-person estimate for one destination over `nights`. */
function estimateCost(destination: DestinationOption | undefined, nights: number): number {
  if (!destination) return 0;
  return (
    destination.estFlightSgd +
    destination.estNightlyStaySgd * nights +
    destination.estDailySpendSgd * (nights + 1)
  );
}

/** Destination with the best support/cost tradeoff. */
function topDestinationFor(state: ExtractedTripState): DestinationOption | undefined {
  if (state.destinations.length === 0) return undefined;
  return [...state.destinations].sort((a, b) => {
    const supportA = a.supporters.length - a.objectors.length;
    const supportB = b.supporters.length - b.objectors.length;
    if (supportB !== supportA) return supportB - supportA;
    return estimateCost(a, 3) - estimateCost(b, 3);
  })[0];
}

/** Cheapest destination reachable without flying (bus/ferry/car). */
function overlandAlternative(state: ExtractedTripState): DestinationOption | undefined {
  return [...state.destinations]
    .filter((d) => d.estFlightSgd === 0)
    .sort((a, b) => estimateCost(a, 2) - estimateCost(b, 2))[0];
}

function conflictIdsOfKind(solved: SolvedConsensus, kind: string): string[] {
  return solved.conflicts.filter((c) => c.kind === kind).map((c) => c.id);
}

function dietarySummary(state: ExtractedTripState): string {
  const bits: string[] = [];
  for (const person of state.participants) {
    for (const diet of person.dietary) bits.push(`${person.name}: ${diet.requirement}`);
  }
  return bits.length > 0 ? bits.join('; ') : 'no dietary constraints stated';
}

function slug(title: string): string {
  return title.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}

/* -------------------------------------------------------------------------- */
/* Deterministic compromise engine                                            */
/* -------------------------------------------------------------------------- */

/** Day-by-day skeleton honouring the group's pace split and dietary rules. */
function buildItinerary(
  destination: DestinationOption,
  nights: number,
  state: ExtractedTripState,
): CompromiseProposal['itineraryPreview'] {
  const chillers = state.participants
    .filter((p) => p.pace?.value === 'chill')
    .map((p) => p.name);
  const packers = state.participants
    .filter((p) => p.pace?.value === 'packed')
    .map((p) => p.name);
  const halal = state.participants.filter((p) =>
    p.dietary.some((d) => /halal/i.test(d.requirement)),
  );
  const vegan = state.participants.filter((p) =>
    p.dietary.some((d) => /vegan/i.test(d.requirement)),
  );

  const dietNote =
    [
      halal.length > 0 && destination.halalFriendly
        ? `halal-certified spots confirmed for ${halal.map((p) => p.name).join(', ')}`
        : halal.length > 0
          ? `${halal.map((p) => p.name).join(', ')} needs a halal pre-check before booking`
          : '',
      vegan.length > 0 && destination.veganFriendly
        ? `vegan options near the stay for ${vegan.map((p) => p.name).join(', ')}`
        : vegan.length > 0
          ? `vegan options are thin here — ${vegan.map((p) => p.name).join(', ')} should pre-book`
          : '',
    ]
      .filter(Boolean)
      .join('; ') || 'no dietary conflicts flagged';

  const days: CompromiseProposal['itineraryPreview'] = [
    {
      day: 'Day 1',
      title: `Arrive ${destination.name}, low-key start`,
      highlights: destination.tags
        .slice(0, 2)
        .map((tag) => tag.replace(/\b\w/g, (c) => c.toUpperCase())),
      dietaryNote: `Lunch at a spot the whole group can eat. ${dietNote}.`,
    },
  ];

  for (let i = 2; i <= nights + 1; i += 1) {
    const packedDay = i === 2;
    days.push({
      day: `Day ${i}`,
      title: packedDay
        ? `The big ${destination.name} day`
        : `Free-flowing ${destination.name} day`,
      highlights: packedDay
        ? [
            `Morning: one anchor activity for ${packers.join(', ') || 'the group'}`,
            `Afternoon: split — ${chillers.join(', ') || 'the chill crew'} keep it slow`,
            'Evening: one shared dinner, everyone\u2019s dietary rule respected',
          ]
        : [
            'One neighbourhood only, no 2-hour transfers',
            `${chillers.join(', ') || 'Everyone'}: cafe / spa / beach block`,
            `Optional add-on for ${packers.join(', ') || 'the early risers'}`,
          ],
      dietaryNote: dietNote,
    });
  }

  days.push({
    day: `Day ${nights + 2}`,
    title: 'Slow morning, head home early enough to unpack',
    highlights: ['Souvenir run', 'One last breakfast spot', 'Back by evening'],
    dietaryNote: dietNote,
  });
  return days;
}

/** Poll options: this proposal first, then the alternatives, then an escape hatch. */
function pollOptionsFor(
  proposal: CompromiseProposal,
  alternatives: CompromiseProposal[],
): string[] {
  const options = [proposal.title];
  for (const alt of alternatives) options.push(alt.title);
  options.push('Still deciding \u2014 post receipts here');
  return options.slice(0, 4);
}

/**
 * 2–3 grounded proposals built straight from the solver output. No network, so
 * the Compromise tab is populated the instant a chat is loaded.
 */
export function generateCompromisesLocal(
  state: ExtractedTripState,
  solved: SolvedConsensus,
): CompromiseProposal[] {
  const proposals: CompromiseProposal[] = [];
  const windows = solved.topWindows?.length
    ? solved.topWindows
    : solved.bestWindow
      ? [solved.bestWindow]
      : [];
  const best = solved.bestWindow ?? windows[0] ?? null;
  const lead = topDestinationFor(state);
  const everyoneIn =
    best?.availableParticipants.length === best?.totalParticipants;
  const budgetConflicts = conflictIdsOfKind(solved, 'BUDGET_EXCEEDED');
  const dateConflicts = conflictIdsOfKind(solved, 'DATE_CLASH');
  const hardCap = solved.budgetAnalysis.groupHardCapSgd;
  const halalPerson = state.participants.find((p) =>
    p.dietary.some((d) => /halal/i.test(d.requirement)),
  );
  const veganPerson = state.participants.find((p) =>
    p.dietary.some((d) => /vegan/i.test(d.requirement)),
  );

  /** Dietary line for the Singlish nudge. */
  const dietNudge = (destination: DestinationOption): string => {
    if (halalPerson && destination.halalFriendly) return `halal food sorted for ${halalPerson.name}`;
    if (veganPerson && destination.veganFriendly) return `vegan options for ${veganPerson.name}`;
    return 'dietary needs covered';
  };

  if (best && lead) {
    const cost = estimateCost(lead, best.nights);
    const fitsHardCap = hardCap === null || cost <= hardCap;

    proposals.push({
      id: `${slug(state.tripTitle)}-lead`,
      title: `${lead.name} · ${labelRange(best.startDate, best.endDate, best.nights)}`,
      destination: lead.name,
      dates: labelRange(best.startDate, best.endDate, best.nights),
      estCostSgd: cost,
      solvesConflicts: [
        ...dateConflicts,
        ...conflictIdsOfKind(solved, 'SPLIT_DESTINATION'),
        ...(fitsHardCap ? budgetConflicts : []),
      ],
      rationale: everyoneIn
        ? `${best.label} is the only window where all ${best.totalParticipants} people are in, and ${lead.name} has the strongest support at about ${money(cost)} per person${hardCap ? ` — ${fitsHardCap ? 'inside' : 'outside'} the ${money(hardCap)} hard cap` : ''}.`
        : `${best.label} gets ${best.attendanceCount}/${best.totalParticipants} people in. Blocked: ${best.blockedParticipants.map((b) => b.name).join(', ') || 'nobody'} — worth one more nudge before booking.`,
      tradeoffs: hardCap
        ? `The tightest wallet (${money(hardCap)} hard cap from ${solved.budgetAnalysis.bindingParticipant ?? 'the group'}) decides how many paid attractions survive. ${everyoneIn ? 'Nobody loses their dates.' : 'Someone will miss one day.'}`
        : 'Nobody has declared a hard cap yet, so the group should name one before booking.',
      itineraryPreview: buildItinerary(lead, best.nights, state),
      telegramPollDraft: `📱 ${state.tripTitle} — confirm ${lead.name} ${labelRange(best.startDate, best.endDate, best.nights)}? About ${money(cost)} pax. Vote and I book tonight.`,
      telegramPollOptions: [],
      singlishNudgeDraft: `Eh guys, ${best.label} got everyone in one lah. ${lead.name} is about ${money(cost)} pax, ${dietNudge(lead)}, and chill spots for the slow walkers. If nobody scream no, I book tonight — one vote each, no more 3 days of discussion sia.`,
      sources: [],
    });

    /* Cheaper overland version when airfare is what breaks the budget. */
    const overland = overlandAlternative(state);
    if (overland && overland.name !== lead.name) {
      const overlandCost = estimateCost(overland, best.nights);
      const savings = Math.max(0, cost - overlandCost);
      proposals.push({
        id: `${slug(state.tripTitle)}-budget`,
        title: `${overland.name} budget rescue · ${labelRange(best.startDate, best.endDate, best.nights)}`,
        destination: overland.name,
        dates: labelRange(best.startDate, best.endDate, best.nights),
        estCostSgd: overlandCost,
        solvesConflicts: budgetConflicts,
        rationale: `Same dates, no airfare: ${overland.name} lands around ${money(overlandCost)} per person against ${money(cost)} for ${lead.name}${savings > 0 ? ` — about ${money(savings)} back in everyone's pocket` : ''}, which keeps the trip inside the ${money(hardCap ?? overlandCost)} hard cap.`,
        tradeoffs: 'Give up the "proper holiday" flight feeling and accept longer land transfers. Dates stay identical so nobody loses leave.',
        itineraryPreview: buildItinerary(overland, best.nights, state),
        telegramPollDraft: `💰 Budget version: ${overland.name} instead of ${lead.name}, same ${labelRange(best.startDate, best.endDate, best.nights)}. About ${money(overlandCost)} pax.`,
        telegramPollOptions: [],
        singlishNudgeDraft: `Ok ok I know some want ${lead.name}. But ${overland.name} same dates, about ${money(overlandCost)} pax${savings > 0 ? `, save like ${money(savings)} per pax` : ''}, and nobody has to complain about budget later. Who insist on ${lead.name} must top up the difference one, otherwise ${overland.name} lah.`,
        sources: [],
      });
    } else if (budgetConflicts.length > 0) {
      /* No cheaper destination — trim the stay and the paid attractions. */
      const trimmed = Math.round(cost * 0.85);
      proposals.push({
        id: `${slug(state.tripTitle)}-trim`,
        title: `${lead.name} trimmed · ${labelRange(best.startDate, best.endDate, best.nights)}`,
        destination: lead.name,
        dates: labelRange(best.startDate, best.endDate, best.nights),
        estCostSgd: trimmed,
        solvesConflicts: budgetConflicts,
        rationale: `Keep ${lead.name} but move to capsule/hostel and drop one paid attraction: about ${money(trimmed)} per person instead of ${money(cost)}, which pulls the trip back under the ${money(hardCap ?? trimmed)} hard cap.`,
        tradeoffs: `${solved.budgetAnalysis.bindingParticipant ?? 'The group'} gets a smaller room; everyone gives up one ticketed attraction. Dates and destination stay.`,
        itineraryPreview: buildItinerary(lead, best.nights, state),
        telegramPollDraft: `💸 ${lead.name} but cheaper: capsule stay + one less paid attraction, about ${money(trimmed)} pax${hardCap ? `, under the ${money(hardCap)} cap` : ''}.`,
        telegramPollOptions: [],
        singlishNudgeDraft: `Simple solution: same ${lead.name}, same dates, but capsule hotel and drop one expensive attraction. About ${money(trimmed)} pax instead of ${money(cost)}. ${solved.budgetAnalysis.bindingParticipant ?? 'The budget setter'} can sleep well then.`,
        sources: [],
      });
    }

    /* Pace compromise for a chill vs packed clash. */
    const chillers = state.participants.filter((p) => p.pace?.value === 'chill');
    const packers = state.participants.filter((p) => p.pace?.value === 'packed');
    if (chillers.length > 0 && packers.length > 0) {
      proposals.push({
        id: `${slug(state.tripTitle)}-split-pace`,
        title: `Split-day plan · ${lead.name} ${labelRange(best.startDate, best.endDate, best.nights)}`,
        destination: lead.name,
        dates: labelRange(best.startDate, best.endDate, best.nights),
        estCostSgd: cost + 40,
        solvesConflicts: conflictIdsOfKind(solved, 'PACE_MISMATCH'),
        rationale: `${packers.map((p) => p.name).join(', ')} want a packed schedule, ${chillers.map((p) => p.name).join(', ')} want chill. Same trip, two tracks in the morning, regroup for lunch and dinner — nobody resigns from the group.`,
        tradeoffs: `${packers.join(', ')} lose the "everyone does everything" fantasy; ${chillers.join(', ')} accept one mandatory walking day. Roughly ${money(40)} extra for split transport.`,
        itineraryPreview: buildItinerary(lead, best.nights, state),
        telegramPollDraft: `⏰ Pace compromise: mornings split (${packers.map((p) => p.name).join('/')} packed vs ${chillers.map((p) => p.name).join('/')} chill), lunch + dinner together. OK or not?`,
        telegramPollOptions: [],
        singlishNudgeDraft: `Solution lah — morning split, lunch and dinner we all meet. ${packers[0]?.name} can run his food crawl, ${chillers[0]?.name} can keep his cafe hopping. Nobody need to fake enjoy 6 places a day one.`,
        sources: [],
      });
    }

    /* Head-to-head vote when the destination is genuinely split. */
    const contenders = state.destinations
      .filter((d) => d.supporters.length > 0)
      .sort((a, b) => b.supporters.length - a.supporters.length)
      .slice(0, 2);
    const neckAndNeck =
      contenders.length === 2 &&
      Math.abs(contenders[0].supporters.length - contenders[1].supporters.length) <= 1;
    if (
      contenders.length === 2 &&
      contenders[0].name !== contenders[1].name &&
      (solved.topDestination === null || neckAndNeck)
    ) {
      const averaged = Math.round(
        (estimateCost(contenders[0], best.nights) + estimateCost(contenders[1], best.nights)) / 2,
      );
      proposals.push({
        id: `${slug(state.tripTitle)}-vote`,
        title: `Poll it: ${contenders[0].name} vs ${contenders[1].name}`,
        destination: contenders[0].name,
        dates: labelRange(best.startDate, best.endDate, best.nights),
        estCostSgd: averaged,
        solvesConflicts: conflictIdsOfKind(solved, 'SPLIT_DESTINATION'),
        rationale: `Nobody has a majority: ${contenders[0].name} (~${money(estimateCost(contenders[0], best.nights))}) and ${contenders[1].name} (~${money(estimateCost(contenders[1], best.nights))}) each have backers. One Telegram poll on ${best.label} settles it in ten minutes.`,
        tradeoffs: 'The loser of the poll has to commit once the vote closes. No reopening the thread afterwards.',
        itineraryPreview: buildItinerary(contenders[0], best.nights, state),
        telegramPollDraft: `🗳 Final call — ${labelRange(best.startDate, best.endDate, best.nights)}: which destination?`,
        telegramPollOptions: [],
        singlishNudgeDraft: `Ok enough argument. One poll, majority wins, I book immediately after. ${contenders[0].name} or ${contenders[1].name}, pick one — no more "hmm let me think about it" for 3 days one.`,
        sources: [],
      });
    }
  }

  /* Always produce at least one proposal, even for a very short chat. */
  if (proposals.length === 0) {
    const nights = Math.max(1, state.durationNights);
    const fallbackDates = labelRange(
      state.candidateWindowStart,
      state.candidateWindowEnd,
      nights,
    );
    proposals.push({
      id: `${slug(state.tripTitle)}-fallback`,
      title: `Group decision needed · ${fallbackDates}`,
      destination: lead?.name ?? 'TBD',
      dates: fallbackDates,
      estCostSgd: lead ? estimateCost(lead, nights) : 0,
      solvesConflicts: solved.conflicts.map((c) => c.id),
      rationale:
        'The chat has not settled on a destination yet, so this is the skeleton plan: lock the window, decide the destination by poll, then book.',
      tradeoffs: 'Someone has to lose the destination argument. Poll decides, no more reopening the thread.',
      itineraryPreview: lead ? buildItinerary(lead, nights, state) : [],
      telegramPollDraft: `📱 Which destination for ${fallbackDates}?`,
      telegramPollOptions: [],
      singlishNudgeDraft: `Guys I got ${solved.conflicts.length} conflicts still. One vote each here, majority wins, I book immediately after.`,
      sources: [],
    });
  }

  return proposals.slice(0, 3).map((proposal) => {
    if (proposal.telegramPollOptions.length > 0) return proposal;
    const options = pollOptionsFor(
      proposal,
      proposals.filter((p) => p.id !== proposal.id),
    );
    while (options.length < 3) options.push('Something else — tell me here');
    return { ...proposal, telegramPollOptions: options.slice(0, 4) };
  });
}

/* -------------------------------------------------------------------------- */
/* Gemini + Google Search grounding                                           */
/* -------------------------------------------------------------------------- */

const COMPROMISE_SYSTEM_PROMPT = `You are JioSync's group-trip mediator for Singaporeans.
You resolve real conflicts (dates, budget, diet, pace, destination) using live Google Search facts:
current airfare levels from SIN, hotel/hostel nightly rates, halal/vegan availability, ferry/bus options.

Return ONE JSON object:
{
  "proposals": [
    {
      "title": string,                  // punchy, under 60 chars
      "destination": string,
      "dates": string,                  // e.g. "24-26 Apr (2N3D)"
      "estCostSgd": number,             // per person, all-in
      "solvesConflicts": [string],      // conflict ids this resolves
      "rationale": string,              // 1-2 sentences, cite the numbers
      "tradeoffs": string,              // who gives up what
      "itineraryPreview": [{ "day": string, "title": string, "highlights": [string], "dietaryNote": string }],
      "telegramPollDraft": string,      // ready to paste into the group
      "telegramPollOptions": [string],  // 3-4 punchy options, max 40 chars each
      "singlishNudgeDraft": string      // colloquial but not cringe; 1-3 sentences
    }
  ]
}
Give 2-3 proposals. They must be genuinely different tradeoffs, not rewordings.
Costs must be realistic 2026 SGD. Never promise a price you did not verify.`;

/** Pull grounding URLs out of a Gemini response. */
function extractSources(response: unknown): GroundedSource[] {
  const candidates = (response as { candidates?: unknown[] })?.candidates;
  if (!Array.isArray(candidates)) return [];
  const first = candidates[0] as
    | { groundingMetadata?: { groundingChunks?: unknown[] } }
    | undefined;
  const chunks = first?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const out: GroundedSource[] = [];
  for (const chunk of chunks) {
    const web = (chunk as { web?: { uri?: string; title?: string } })?.web;
    const uri = web?.uri;
    if (!uri) continue;
    if (out.some((source) => source.url === uri)) continue;
    let title = web?.title || uri;
    try {
      title = web?.title || new URL(uri).hostname;
    } catch {
      /* keep the raw uri as the title */
    }
    out.push({ title, url: uri });
  }
  return out.slice(0, 6);
}

async function generateWithGemini(
  state: ExtractedTripState,
  solved: SolvedConsensus,
  messages: ChatMessage[],
  apiKey: string,
): Promise<CompromiseProposal[]> {
  const client = new GoogleGenAI({ apiKey });

  const digest = [
    `Trip: ${state.tripTitle} (${state.durationNights} nights, window ${state.candidateWindowStart} to ${state.candidateWindowEnd})`,
    `Participants: ${state.participants
      .map((p) => {
        const bits: string[] = [];
        if (p.budget) {
          bits.push(
            `${p.budget.strictness} cap SGD ${p.budget.maxSgd}${p.budget.includesFlights ? ' incl flights' : ' excl flights'}`,
          );
        }
        if (p.pace) bits.push(`pace ${p.pace.value}`);
        p.dietary.forEach((d) => bits.push(d.requirement));
        return `${p.name} (${bits.join('; ') || 'no constraints'})`;
      })
      .join(' | ')}`,
    `Best window: ${solved.bestWindow?.label ?? 'none yet'} (${solved.bestWindow?.attendanceCount ?? 0}/${solved.bestWindow?.totalParticipants} in)`,
    `Other windows: ${solved.topWindows.map((w) => `${w.label} score ${w.score.toFixed(2)}`).join(', ') || 'none'}`,
    `Budget: hard cap ${solved.budgetAnalysis.groupHardCapSgd ?? 'none'}, soft cap ${solved.budgetAnalysis.groupSoftCapSgd ?? 'none'}, binding participant ${solved.budgetAnalysis.bindingParticipant ?? 'nobody'}`,
    `Per-destination pricing: ${solved.budgetAnalysis.perDestination
      .map(
        (d) =>
          `${d.destination} ~SGD ${d.totalEstPerPersonSgd} (${d.pricedOutParticipants.map((p) => `${p.name} short SGD ${Math.round(p.shortfallSgd)}`).join(', ') || 'fits all caps'})`,
      )
      .join(' | ')}`,
    `Conflicts to resolve: ${solved.conflicts
      .map((c) => `[${c.id}] ${c.kind} (${c.severity}): ${c.title} — ${c.summary}`)
      .join(' || ')}`,
    `Destinations on the table: ${state.destinations
      .map(
        (d) =>
          `${d.name}/${d.country} flight ${d.estFlightSgd} nightly ${d.estNightlyStaySgd} daily ${d.estDailySpendSgd} halal=${d.halalFriendly} vegan=${d.veganFriendly} supporters=${d.supporters.join(',') || 'none'} objectors=${d.objectors.join(',') || 'none'}`,
      )
      .join(' || ')}`,
    `Dietary rules: ${dietarySummary(state)}`,
    '',
    'Recent chat (so your wording matches the group):',
    messages
      .slice(-25)
      .map((m) => `${m.sender}: ${m.text}`)
      .join('\n'),
  ].join('\n');

  let lastError: unknown = null;
  for (const model of GEMINI_MODEL_CHAIN) {
    try {
      const response = await client.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: digest }] }],
        config: {
          responseMimeType: 'application/json',
          temperature: 0.6,
          systemInstruction: COMPROMISE_SYSTEM_PROMPT,
          tools: [{ googleSearch: {} }],
        },
      });
      const text = response.text ?? '';
      if (!text.trim()) throw new Error(`${model} returned no compromise text`);
      const parsed = JSON.parse(text) as { proposals?: unknown[] };
      const sources = extractSources(response);
      const list = Array.isArray(parsed.proposals) ? parsed.proposals : [];
      const proposals: CompromiseProposal[] = [];
      list.forEach((raw, index) => {
        const obj = (raw ?? {}) as Record<string, unknown>;
        const str = (key: string, fallback = ''): string =>
          typeof obj[key] === 'string' ? (obj[key] as string) : fallback;
        const title = str('title');
        if (!title) return;
        const options = Array.isArray(obj.telegramPollOptions)
          ? (obj.telegramPollOptions as unknown[]).map((o) => String(o)).filter(Boolean).slice(0, 4)
          : [];
        const itinerary = Array.isArray(obj.itineraryPreview)
          ? (obj.itineraryPreview as Record<string, unknown>[]).map((day) => ({
              day: typeof day.day === 'string' ? day.day : 'Day',
              title: typeof day.title === 'string' ? day.title : '',
              highlights: Array.isArray(day.highlights)
                ? (day.highlights as unknown[]).map((h) => String(h))
                : [],
              dietaryNote:
                typeof day.dietaryNote === 'string' ? day.dietaryNote : dietarySummary(state),
            }))
          : [];
        proposals.push({
          id: `gemini-${index + 1}-${Date.now().toString(36)}`,
          title,
          destination: str('destination', state.destinations[0]?.name ?? 'TBD'),
          dates: str('dates', solved.bestWindow?.label ?? ''),
          estCostSgd: Number.isFinite(Number(obj.estCostSgd)) ? Number(obj.estCostSgd) : 0,
          solvesConflicts: Array.isArray(obj.solvesConflicts)
            ? (obj.solvesConflicts as unknown[]).map((s) => String(s))
            : solved.conflicts.map((c) => c.id),
          rationale: str('rationale', 'Grounded by live search results.'),
          tradeoffs: str('tradeoffs', 'Someone has to flex a little.'),
          itineraryPreview: itinerary,
          telegramPollDraft: str('telegramPollDraft', title),
          telegramPollOptions:
            options.length > 0 ? options : [title, 'Something else', 'Still deciding'],
          singlishNudgeDraft: str(
            'singlishNudgeDraft',
            'Eh guys, one vote each lah, then book.',
          ),
          sources,
        });
      });
      if (proposals.length === 0) throw new Error('Gemini returned no usable proposals');
      return proposals.slice(0, 3);
    } catch (error) {
      lastError = error;
      console.warn(
        '[jiosync] Gemini compromise drafting failed on',
        model,
        error instanceof Error ? error.message : error,
      );
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini compromise failed');
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Stage 3. Grounded compromise proposals. Falls back to the deterministic
 * engine on any Gemini problem so the UI is never empty.
 */
export async function generateCompromises(
  state: ExtractedTripState,
  solved: SolvedConsensus,
  messages: ChatMessage[],
  apiKey?: string,
): Promise<CompromiseProposal[]> {
  const key = resolveApiKey(apiKey);
  if (key) {
    try {
      return await generateWithGemini(state, solved, messages, key);
    } catch (error) {
      console.warn(
        '[jiosync] falling back to local compromises:',
        error instanceof Error ? error.message : error,
      );
    }
  }
  return generateCompromisesLocal(state, solved);
}

/* -------------------------------------------------------------------------- */
/* Voice briefing (Gemini Audio TTS)                                          */
/* -------------------------------------------------------------------------- */

/** Result of `synthesizeVoiceBriefing`. */
export interface VoiceBriefing {
  /** Raw base64 WAV payload, empty when TTS is unavailable. */
  audioBase64: string;
  mimeType: string;
  engine: 'gemini-audio' | 'fallback';
}

/**
 * Voice models, tried in order. The retired `gemini-2.5-flash-preview-tts`
 * endpoint is gone (the 2.5 tier shut down on 1 Dec 2026), so the chain follows
 * `GEMINI_MODEL_CHAIN`'s audio tiers instead.
 */
const TTS_MODELS = [
  'gemini-4-hydrogen-tts',
  'gemini-4-neon-tts',
  'gemini-3.5-flash-lite-tts',
];

/** Wrap raw PCM16 (24 kHz mono, little-endian) in a valid RIFF/WAVE header. */
export function pcmToWav(pcm: Buffer, sampleRate = 24_000, channels = 1): Buffer {
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Preface the script so the read-aloud sounds like a briefing, not a snippet. */
function spokenScript(text: string, style: 'english' | 'singlish'): string {
  const trimmed = text.trim();
  return style === 'singlish'
    ? `Eh, quick briefing. ${trimmed}`
    : `Here is your trip briefing. ${trimmed}`;
}

/**
 * Turn the consensus summary into speech. Gemini Audio when a key exists,
 * otherwise an empty payload so the client uses the Web Speech API instead.
 */
export async function synthesizeVoiceBriefing(
  text: string,
  style: 'english' | 'singlish',
  apiKey?: string,
): Promise<VoiceBriefing> {
  const key = resolveApiKey(apiKey);
  if (!key || !text.trim()) {
    return { audioBase64: '', mimeType: 'audio/wav', engine: 'fallback' };
  }

  const client = new GoogleGenAI({ apiKey });
  const voiceName = style === 'singlish' ? 'Kore' : 'Charon';
  const script = spokenScript(text, style);

  for (const model of TTS_MODELS) {
    try {
      const response = await client.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Read this aloud naturally, warm and conversational, Singapore-neutral accent:\n\n${script}`,
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          // Speech wants warmth and variation; the *decisions* being read out
          // were made by shared/solver.ts, which has no model calls at all.
          temperature: 0.9,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const inline = parts.find(
        (part) => (part as { inlineData?: { data?: string } }).inlineData?.data,
      ) as { inlineData?: { data?: string; mimeType?: string } } | undefined;
      const base64 = inline?.inlineData?.data;
      if (!base64) continue;
      const wav = pcmToWav(Buffer.from(base64, 'base64'));
      return { audioBase64: wav.toString('base64'), mimeType: 'audio/wav', engine: 'gemini-audio' };
    } catch (error) {
      console.warn(
        '[jiosync] TTS failed on',
        model,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return { audioBase64: '', mimeType: 'audio/wav', engine: 'fallback' };
}

/* -------------------------------------------------------------------------- */
/* Telegram reply helpers                                                     */
/* -------------------------------------------------------------------------- */

/** One-line readiness readout used by the bot commands. */
export function readinessLine(solved: SolvedConsensus): string {
  const b = solved.breakdown;
  return `Readiness ${Math.round(solved.readinessScore)}/100 — dates ${Math.round(b.dates)}, budget ${Math.round(b.budget)}, destination ${Math.round(b.destination)}, dietary ${Math.round(b.dietary)}, alignment ${Math.round(b.alignment)}.`;
}

/** Per-person constraint digest used in Telegram replies. */
export function participantDigestLine(person: ParticipantProfile): string {
  const bits: string[] = [];
  if (person.budget) bits.push(`${person.budget.strictness} SGD ${person.budget.maxSgd}`);
  if (person.pace) bits.push(person.pace.value);
  person.dietary.forEach((d) => bits.push(d.requirement));
  return `${person.name}: ${bits.join(' · ') || 'no constraints'}`;
}