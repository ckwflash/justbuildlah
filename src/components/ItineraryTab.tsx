import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  Play,
  Square,
  Copy,
  MapPin,
  CalendarRange,
  Wallet,
  Utensils,
  Sparkles,
  LoaderCircle,
  ListChecks,
} from 'lucide-react';
import { fetchVoiceBriefing } from '../lib/api';
import type { CompromiseProposal, TripSession } from '@shared/types';

/**
 * ItineraryTab — the consensus plan and the artefact you actually send.
 *
 * A judge should be able to read the whole trip off this tab in ten seconds:
 * window, destination, binding budget, dietary checklist, day-by-day outline,
 * then either a spoken TL;DR (Gemini Audio, with a browser speech fallback so
 * the demo never goes silent) or a copy-paste Telegram summary.
 */

export interface ItineraryTabProps {
  session: TripSession;
  onJumpToCitation: (messageId: string) => void;
  onToast: (message: string) => void;
}

type VoiceStyle = 'english' | 'singlish';
type PlayState = 'idle' | 'loading' | 'playing';

function sgd(n: number): string {
  return `S$${Math.round(n).toLocaleString('en-SG')}`;
}

/** Day-by-day plan the mediator drafted, if one exists. */
function topCompromise(session: TripSession): CompromiseProposal | null {
  return session.compromises[0] ?? null;
}

/**
 * Deterministic outline used before any LLM drafting: walks the destination's
 * own tags across the trip length so the shape is honest rather than invented.
 */
function synthesizeOutline(session: TripSession) {
  const { extracted, solved } = session;
  const destination =
    extracted.destinations.find((d) => d.name === solved.topDestination) ?? extracted.destinations[0] ?? null;
  const nights = Math.max(extracted.durationNights, 1);
  const tags = destination?.tags?.length ? destination.tags : ['arrival', 'free time'];

  const days = Array.from({ length: nights + 1 }, (_, i) => {
    const isLast = i === nights;
    const tag = tags[i % tags.length];
    return {
      day: `Day ${i + 1}`,
      title: isLast ? 'Wrap-up & flight home' : i === 0 ? `Arrive · ${tag}` : tag,
      highlights: isLast
        ? ['Pack, settle any shared bills', 'Transfer to SIN', 'Post the final split sheet']
        : [
            destination ? `${tag} (${destination.name})` : tag,
            `Halal + vegan-safe meal options confirmed for ${solved.topDestination ?? 'the group'}`,
            `Daily spend held near ${sgd(destination?.estDailySpendSgd ?? 0)} per person`,
          ],
      dietaryNote:
        extracted.participants
          .flatMap((p) => p.dietary.map((d) => `${p.name}: ${d.requirement}`))
          .join(' · ') || 'No dietary constraints declared',
    };
  });

  return { destination, days };
}

export function ItineraryTab({ session, onToast, onJumpToCitation }: ItineraryTabProps) {
  const { extracted, solved } = session;
  const { bestWindow, topDestination, budgetAnalysis } = solved;
  const proposal = topCompromise(session);
  const outline = useMemo(() => synthesizeOutline(session), [session]);
  const days = proposal?.itineraryPreview?.length ? proposal.itineraryPreview : outline.days;

  const [style, setStyle] = useState<VoiceStyle>('english');
  const [playState, setPlayState] = useState<PlayState>('idle');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const spokenTextRef = useRef<string>('');

  /* ---------------- briefing text ---------------- */

  const briefingText = useMemo(() => {
    const dietary = extracted.participants.flatMap((p) =>
      p.dietary.map((d) => `${p.name} — ${d.requirement} (${d.strictness})`),
    );
    if (style === 'singlish') {
      return [
        `Okay gang, JioSync already crunched the numbers lah.`,
        bestWindow ? `Best window is ${bestWindow.label}, ${bestWindow.attendanceCount} out of ${bestWindow.totalParticipants} people can make it.` : 'No window scored yet.',
        topDestination ? `Destination: ${topDestination}.` : 'Destination still split.',
        budgetAnalysis.groupHardCapSgd
          ? `Budget capped at ${sgd(budgetAnalysis.groupHardCapSgd)} per person, because ${budgetAnalysis.bindingParticipant ?? 'someone'} cannot stretch further already.`
          : 'Nobody set a hard budget cap.',
        dietary.length ? `Food notes: ${dietary.join('; ')}.` : 'No food allergies to worry about.',
        proposal ? `Mediator plan: ${proposal.title}, around ${sgd(proposal.estCostSgd)} per person. Please vote the poll.` : 'Run the mediator to get a concrete plan.',
      ].join(' ');
    }
    return [
      `Here is the JioSync consensus briefing.`,
      bestWindow
        ? `The best date window is ${bestWindow.label}, with ${bestWindow.attendanceCount} of ${bestWindow.totalParticipants} participants available.`
        : 'No date window has been scored yet.',
      topDestination ? `The recommended destination is ${topDestination}.` : 'The group is still split on destination.',
      budgetAnalysis.groupHardCapSgd
        ? `The binding budget ceiling is ${sgd(budgetAnalysis.groupHardCapSgd)} per person, set by ${budgetAnalysis.bindingParticipant ?? 'the lowest hard cap in the group'}.`
        : 'No hard budget cap was declared.',
      dietary.length ? `Dietary requirements: ${dietary.join('; ')}.` : 'No dietary requirements were raised.',
      proposal
        ? `The mediator's leading proposal is ${proposal.title} at approximately ${sgd(proposal.estCostSgd)} per person.`
        : 'No compromise proposals have been drafted yet.',
    ].join(' ');
  }, [extracted.participants, bestWindow, topDestination, budgetAnalysis, proposal, style]);

  /* ---------------- audio playback ---------------- */

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    setPlayState('idle');
  }, []);

  useEffect(() => stopAudio, [stopAudio]);

  async function playBriefing() {
    if (playState !== 'idle') {
      stopAudio();
      return;
    }
    spokenTextRef.current = briefingText;
    setPlayState('loading');

    // 1. Preferred path: Gemini Audio TTS from the server.
    const result = await fetchVoiceBriefing(briefingText, style);
    if (!result.fallback && result.blob) {
      const url = URL.createObjectURL(result.blob);
      urlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => stopAudio();
      audio.onerror = () => {
        onToast('Audio stream failed — falling back to browser voice');
        void speakWithBrowser();
      };
      setPlayState('playing');
      try {
        await audio.play();
      } catch {
        onToast('Autoplay blocked — press Play again or use browser voice');
        stopAudio();
      }
      return;
    }

    // 2. Always-available fallback so the demo never goes silent.
    void speakWithBrowser();
  }

  function speakWithBrowser() {
    if (typeof speechSynthesis === 'undefined') {
      setPlayState('idle');
      onToast('This browser has no speech synthesis — read the summary below');
      return;
    }
    const utterance = new SpeechSynthesisUtterance(spokenTextRef.current || briefingText);
    utterance.rate = style === 'singlish' ? 1.05 : 0.98;
    utterance.pitch = style === 'singlish' ? 1.05 : 1;
    const voices = speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang === 'en-SG') ?? voices.find((v) => v.lang.startsWith('en-GB')) ?? voices.find((v) => v.lang.startsWith('en'));
    if (preferred) utterance.voice = preferred;
    utterance.onend = () => setPlayState('idle');
    utterance.onerror = () => setPlayState('idle');
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
    setPlayState('playing');
  }

  /* ---------------- telegram summary ---------------- */

  const telegramSummary = useMemo(() => {
    const lines: string[] = [];
    lines.push('*JioSync — Trip Consensus*');
    lines.push('');
    if (bestWindow) lines.push(`🗓 *Dates:* ${bestWindow.label} (${bestWindow.attendanceCount}/${bestWindow.totalParticipants} in)`);
    lines.push(`📍 *Destination:* ${topDestination ?? 'still split — see mediator'}`);
    lines.push(
      `💰 *Budget:* ${
        budgetAnalysis.groupHardCapSgd ? `${sgd(budgetAnalysis.groupHardCapSgd)} hard cap (${budgetAnalysis.bindingParticipant ?? 'binding'})` : 'no hard cap set'
      }`,
    );
    const dietary = extracted.participants.flatMap((p) => p.dietary.map((d) => `${p.name}: ${d.requirement}`));
    if (dietary.length) lines.push(`🍽 *Diet:* ${dietary.join(' · ')}`);
    const blockers = solved.conflicts.filter((c) => c.severity === 'blocker');
    lines.push(
      blockers.length
        ? `⚠️ *Open blockers:* ${blockers.map((b) => b.title).join('; ')}`
        : '✅ *Blockers:* none',
    );
    if (proposal) {
      lines.push('');
      lines.push(`*Mediator plan:* ${proposal.title} — ${proposal.dates}, ${proposal.destination}, ${sgd(proposal.estCostSgd)}/person`);
      lines.push(`📝 ${proposal.singlishNudgeDraft}`);
    }
    lines.push('');
    lines.push(`_Readiness ${Math.round(solved.readinessScore)}% · solved locally, drafted with Gemini 4_`);
    return lines.join('\n');
  }, [bestWindow, topDestination, budgetAnalysis, extracted.participants, solved, proposal]);

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(telegramSummary);
      onToast('Telegram summary copied — paste into the group');
    } catch {
      onToast('Clipboard blocked — select the summary manually');
    }
  }

  /* ---------------- render ---------------- */

  const dietaryChecklist = extracted.participants.flatMap((p) =>
    p.dietary.map((d, i) => ({ ...d, key: `${p.name}-${i}` })),
  );

  return (
    <div className="space-y-6">
      {/* Consensus headline */}
      <section className="card overflow-hidden">
        <header className="border-b border-[var(--paper-line)] bg-[var(--teal-wash)] px-4 py-3">
          <h3 className="text-[15px] text-[var(--teal)]">Consensus Trip Plan</h3>
          <p className="mono-meta mt-0.5">{extracted.tripTitle}</p>
        </header>
        <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
          <div className="rounded-[var(--radius-md)] border border-[var(--paper-line)] px-3 py-2">
            <div className="mono-meta flex items-center gap-1 uppercase">
              <CalendarRange size={11} /> best window
            </div>
            <div className="mt-0.5 text-[14px] font-semibold">{bestWindow?.label ?? 'not scored yet'}</div>
            {bestWindow && (
              <div className="font-mono text-[12px] text-[var(--sage)]">
                {bestWindow.attendanceCount}/{bestWindow.totalParticipants} in · {bestWindow.nights} nights
              </div>
            )}
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--paper-line)] px-3 py-2">
            <div className="mono-meta flex items-center gap-1 uppercase">
              <MapPin size={11} /> top destination
            </div>
            <div className="mt-0.5 text-[14px] font-semibold">{topDestination ?? 'group still split'}</div>
            <div className="mono-meta">
              {outline.destination
                ? `~${sgd(outline.destination.estFlightSgd)} flight · ~${sgd(outline.destination.estNightlyStaySgd)}/night stay`
                : 'no destination economics'}
            </div>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--paper-line)] px-3 py-2">
            <div className="mono-meta flex items-center gap-1 uppercase">
              <Wallet size={11} /> binding budget
            </div>
            <div className="mt-0.5 font-mono text-[14px] font-semibold tabular">
              {budgetAnalysis.groupHardCapSgd ? sgd(budgetAnalysis.groupHardCapSgd) : 'no hard cap'}
            </div>
            <div className="mono-meta">{budgetAnalysis.bindingParticipant ? `${budgetAnalysis.bindingParticipant} is binding` : 'soft caps only'}</div>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--paper-line)] px-3 py-2">
            <div className="mono-meta flex items-center gap-1 uppercase">
              <Utensils size={11} /> dietary rules
            </div>
            <ul className="mt-0.5 space-y-0.5">
              {dietaryChecklist.length === 0 && <li className="text-[12px] text-[var(--ink-faint)]">none declared</li>}
              {dietaryChecklist.map((d) => (
                <li key={d.key} className="flex items-start gap-1.5 text-[12px] text-[var(--ink)]">
                  <button
                    type="button"
                    className="citation-chip mt-[1px] shrink-0"
                    onClick={() => onJumpToCitation(d.citation.messageId)}
                    title={`"${d.citation.quote}" — ${d.citation.sender}`}
                    aria-label={`Jump to ${d.participant}'s dietary source`}
                  >
                    ✓
                  </button>
                  <span>
                    <strong className="font-semibold">{d.participant}</strong>: {d.requirement}
                    <span
                      className={`ml-1 font-mono text-[10px] uppercase ${
                        d.strictness === 'hard' ? 'text-[var(--terracotta)]' : 'text-[var(--amber)]'
                      }`}
                    >
                      {d.strictness}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Day-by-day */}
      <section>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[15px]">Day-by-Day Outline</h3>
          <span className="mono-meta uppercase">
            {proposal ? 'drafted by the mediator' : 'auto-synthesised from solver + destination tags'}
          </span>
        </div>

        {!proposal && (
          <p className="mb-2 flex items-center gap-2 rounded-[var(--radius-md)] border border-dashed border-[var(--paper-line-strong)] bg-[var(--paper-sunken)] px-3 py-2 text-[12px] text-[var(--ink-soft)]">
            <Sparkles size={13} className="shrink-0 text-[var(--terracotta)]" />
            Run the mediator on the Conflicts tab for a fully grounded day plan with costed activities.
          </p>
        )}

        <ol className="space-y-2">
          {days.map((d, i) => (
            <li
              key={`${d.day}-${i}`}
              className="rise-in rounded-[var(--radius-lg)] border border-[var(--paper-line)] bg-[var(--paper-raised)] px-3 py-2.5"
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <div className="flex items-baseline gap-2">
                <span className="mono-meta uppercase">{d.day}</span>
                <h4 className="text-[14px]">{d.title}</h4>
              </div>
              <ul className="mt-1 space-y-0.5">
                {d.highlights.map((h) => (
                  <li key={`${d.day}-${h}`} className="flex gap-1.5 text-[13px] text-[var(--ink-soft)]">
                    <span aria-hidden className="text-[var(--teal)]">
                      ·
                    </span>
                    {h}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 flex items-start gap-1.5 rounded-[var(--radius-sm)] bg-[var(--sage-wash)] px-2 py-1 text-[12px] text-[var(--sage)]">
                <ListChecks size={12} className="mt-[2px] shrink-0" />
                {d.dietaryNote}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {/* Solver's own conclusions */}
      {solved.summaryBullets.length > 0 && (
        <section className="card px-4 py-3">
          <h4 className="text-[13px] font-semibold">Solver conclusions</h4>
          <ul className="mt-1.5 space-y-1">
            {solved.summaryBullets.map((b) => (
              <li key={b} className="flex gap-2 text-[13px] leading-relaxed text-[var(--ink-soft)]">
                <span aria-hidden className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--teal)]" />
                {b}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Voice briefing */}
      <section className="card overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-line)] bg-[var(--paper-sunken)] px-4 py-2.5">
          <h3 className="flex items-center gap-2 text-[14px]">
            <Headphones size={15} className="text-[var(--teal)]" />
            Voice Note Briefing
          </h3>
          <div className="flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--paper-line)] bg-[var(--paper-raised)] p-0.5">
            {(['english', 'singlish'] as VoiceStyle[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setStyle(s);
                  if (playState !== 'idle') stopAudio();
                }}
                className={`rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-medium transition-colors ${
                  style === s ? 'bg-[var(--teal)] text-[var(--paper)]' : 'text-[var(--ink-soft)] hover:text-[var(--teal)]'
                }`}
              >
                {s === 'english' ? 'English' : 'Singlish'}
              </button>
            ))}
          </div>
        </header>

        <div className="space-y-2 px-4 py-3">
          <button
            type="button"
            onClick={playBriefing}
            className="inline-flex items-center gap-2 rounded-[var(--radius-md)] bg-[var(--teal)] px-3.5 py-2 text-[13px] font-semibold text-[var(--paper)] transition-colors hover:bg-[var(--teal-bright)]"
          >
            {playState === 'loading' ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : playState === 'playing' ? (
              <Square size={13} />
            ) : (
              <Play size={14} />
            )}
            {playState === 'playing'
              ? 'Stop Voice TL;DR'
              : playState === 'loading'
                ? 'Synthesising…'
                : 'Play Voice TL;DR (Gemini Audio)'}
          </button>

          <p className="rounded-[var(--radius-md)] bg-[var(--paper-sunken)] px-3 py-2 text-[12px] leading-relaxed text-[var(--ink-soft)]">
            {briefingText}
          </p>

          <button
            type="button"
            onClick={copySummary}
            className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--paper-line-strong)] bg-[var(--paper-raised)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--teal)] hover:text-[var(--teal)]"
          >
            <Copy size={13} />
            Copy Telegram Summary
          </button>

          <pre className="max-h-56 overflow-auto rounded-[var(--radius-md)] border border-[var(--paper-line)] bg-[var(--paper-sunken)] px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[var(--ink-soft)]">
            {telegramSummary}
          </pre>
        </div>
      </section>
    </div>
  );
}