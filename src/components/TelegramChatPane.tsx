/* ==========================================================================
 * JioSync — TelegramChatPane (left pane war room)
 * ---------------------------------------------------------------------------
 * A refined Telegram group-chat panel over warm paper: group header, message
 * cards with provenance-stable identities, Telegram-native poll cards for
 * agent proposals, media pills for voice notes and screenshots, a live
 * simulator composer with mind-change chips, real voice recording
 * (MediaRecorder → Gemini Audio) and screenshot upload (Gemini Vision).
 * ========================================================================== */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  Bot,
  Camera,
  FileUp,
  Loader2,
  Mic,
  Send,
  Square,
} from 'lucide-react';
import type { ChatMessage, TripSession } from '@shared/types';
import type { SendChatPayload } from '../lib/api';

export interface TelegramChatPaneProps {
  session: TripSession;
  highlightedMessageId: string | null;
  onSendMessage: (payload: SendChatPayload) => Promise<void>;
  onOpenImportModal: () => void;
  isBusy: boolean;
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const FALLBACK_COLORS = ['#134e4a', '#c2410c', '#15803d', '#7c3aed', '#b45309', '#0369a1'];

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase();
}

function formatStamp(timestamp: string): string {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return timestamp;
  const time = d.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', hour12: false });
  const today = new Date();
  const sameDay =
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();
  if (sameDay) return time;
  return `${d.getDate()} ${d.toLocaleDateString('en-SG', { month: 'short' })} · ${time}`;
}

/** One-click mind-change prompts for the live demo. */
const MIND_CHANGE_CHIPS = [
  'Actually my budget cap is $500 max',
  'Wait I can\'t do Apr 18 anymore',
  'Count me in for Penang!',
];

const CUSTOM_PERSONA = '__custom__';

/* -------------------------------------------------------------------------- */
/* Message pieces                                                             */
/* -------------------------------------------------------------------------- */

/** Telegram native poll card rendered for agent proposals. */
function PollCard({
  question,
  options,
}: {
  question: string;
  options: string[];
}) {
  // Deterministic mock vote split so the card reads like a real live poll.
  const votes = useMemo(
    () => options.map((_, i) => 2 + ((hashString(question) + i * 7) % 5)),
    [question, options],
  );
  const total = votes.reduce((a, b) => a + b, 0);

  return (
    <div className="mt-2 rounded-lg border border-teal/25 bg-paper-raised p-3">
      <p className="flex items-center gap-1.5 font-display text-sm font-semibold text-ink">
        <span aria-hidden="true">📊</span> Telegram Poll · {question}
      </p>
      <ul className="mt-2 space-y-1.5">
        {options.map((opt, i) => {
          const pct = total > 0 ? Math.round((votes[i] / total) * 100) : 0;
          return (
            <li key={opt}>
              <div className="relative overflow-hidden rounded-md border border-paper-line">
                <div
                  className="absolute inset-y-0 left-0 bg-teal-wash"
                  style={{ width: `${pct}%` }}
                  aria-hidden="true"
                />
                <div className="relative flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
                  <span className="font-medium text-ink">{opt}</span>
                  <span className="mono-meta tabular">
                    {pct}% · {votes[i]}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mono-meta mt-2">{total} votes · poll open to the group</p>
    </div>
  );
}

/** Attachment pill: voice-note waveform + transcript, or screenshot + caption. */
function MediaPill({ msg }: { msg: ChatMessage }) {
  if (!msg.media) return null;
  if (msg.media.kind === 'audio') {
    return (
      <div className="mt-2 flex items-center gap-2.5 rounded-lg border border-teal/25 bg-teal-wash/60 px-3 py-2">
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal text-paper"
          aria-hidden="true"
        >
          <Mic size={14} />
        </span>
        {/* waveform badge */}
        <span className="flex items-end gap-[2px]" aria-hidden="true">
          {[5, 10, 14, 8, 16, 11, 6, 13, 9, 15, 7, 10].map((h, i) => (
            <span
              key={i}
              className="w-[3px] rounded-full bg-teal/60"
              style={{ height: `${h}px` }}
            />
          ))}
        </span>
        <div className="min-w-0">
          <p className="mono-meta">Voice note · transcribed</p>
          {msg.media.transcript && (
            <p className="truncate text-xs text-ink">“{msg.media.transcript}”</p>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="mt-2 flex items-center gap-2.5 rounded-lg border border-paper-line bg-paper-sunken px-3 py-2">
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-ink/80 text-paper"
        aria-hidden="true"
      >
        <Camera size={14} />
      </span>
      <div className="min-w-0">
        <p className="mono-meta">Screenshot{msg.media.filename ? ` · ${msg.media.filename}` : ''}</p>
        {msg.media.caption && <p className="truncate text-xs text-ink">{msg.media.caption}</p>}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Main pane                                                                  */
/* -------------------------------------------------------------------------- */

export function TelegramChatPane({
  session,
  highlightedMessageId,
  onSendMessage,
  onOpenImportModal,
  isBusy,
}: TelegramChatPaneProps) {
  const participants = session.extracted.participants;
  const memberCount = participants.length + 1; // + @JioSyncBot

  const colorFor = useCallback(
    (sender: string): string => {
      const p = participants.find((x) => x.name.toLowerCase() === sender.toLowerCase());
      if (p) return p.color;
      return FALLBACK_COLORS[hashString(sender) % FALLBACK_COLORS.length];
    },
    [participants],
  );

  /** Compromise drafts whose poll text appears in a message → poll card. */
  const pollByMessageId = useMemo(() => {
    const map = new Map<string, { question: string; options: string[] }>();
    for (const msg of session.messages) {
      if (!msg.isAgent) continue;
      for (const c of session.compromises) {
        const draft = c.telegramPollDraft?.trim();
        if (draft && msg.text.includes(draft.slice(0, 40))) {
          map.set(msg.id, {
            question: c.telegramPollDraft,
            options: c.telegramPollOptions,
          });
          break;
        }
      }
    }
    return map;
  }, [session.messages, session.compromises]);

  /* --- citation jump: scroll + flash ------------------------------------ */
  const scrollRef = useRef<HTMLDivElement>(null);
  const [flashId, setFlashId] = useState<string | null>(null);

  useEffect(() => {
    if (!highlightedMessageId) return;
    const el = scrollRef.current?.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(highlightedMessageId)}"]`,
    );
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlashId(null);
    // restart the CSS animation even when re-highlighting the same message
    const raf = requestAnimationFrame(() => setFlashId(highlightedMessageId));
    const timer = window.setTimeout(() => setFlashId(null), 1500);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [highlightedMessageId]);

  /* --- auto-scroll to newest message ------------------------------------ */
  const messageCount = session.messages.length;
  const prevCountRef = useRef(messageCount);
  useEffect(() => {
    if (highlightedMessageId) return;
    const grew = messageCount > prevCountRef.current;
    prevCountRef.current = messageCount;
    if (!grew) return;
    const scroller = scrollRef.current;
    if (scroller) scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
  }, [messageCount, highlightedMessageId]);

  /* --- composer state ---------------------------------------------------- */
  const [persona, setPersona] = useState<string>(
    participants[0]?.name ?? CUSTOM_PERSONA,
  );
  const [customName, setCustomName] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [composerError, setComposerError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const senderName =
    persona === CUSTOM_PERSONA ? customName.trim() || 'Kai' : persona;

  const submit = useCallback(
    async (payload: SendChatPayload) => {
      setSending(true);
      setComposerError(null);
      try {
        await onSendMessage(payload);
      } catch (err) {
        setComposerError(err instanceof Error ? err.message : 'Send failed');
      } finally {
        setSending(false);
      }
    },
    [onSendMessage],
  );

  const sendText = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed || sending || isBusy) return;
    setText('');
    void submit({ sender: senderName, text: trimmed });
  }, [text, senderName, sending, isBusy, submit]);

  /* --- voice note recorder ---------------------------------------------- */
  const stopRecording = useCallback(() => {
    mediaRecorderRef.current?.stop();
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  }, []);

  const startRecording = useCallback(async () => {
    setComposerError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setComposerError('Voice recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        setRecordSeconds(0);
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size === 0) return;
        const ext = (recorder.mimeType || 'audio/webm').includes('ogg') ? 'ogg' : 'webm';
        const file = new File([blob], `voice-note.${ext}`, { type: blob.type });
        void submit({
          sender: senderName,
          text: '(voice note)',
          file,
          mediaKind: 'audio',
        });
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(
        () => setRecordSeconds((s) => s + 1),
        1000,
      );
    } catch {
      setComposerError('Microphone access was denied.');
    }
  }, [senderName, submit]);

  /* --- attachments -------------------------------------------------------- */
  const sendImage = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      void submit({
        sender: senderName,
        text: '(screenshot)',
        file,
        mediaKind: 'image',
      });
    },
    [senderName, submit],
  );

  return (
    <section
      aria-label="Telegram group chat"
      className="flex h-full min-h-0 flex-col border-r border-paper-line bg-paper-sunken"
    >
      {/* --- Telegram group header --------------------------------------- */}
      <div className="flex items-center gap-3 border-b border-paper-line bg-paper-raised px-4 py-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal font-display text-sm font-bold text-paper"
          aria-hidden="true"
        >
          {initialsFor(session.name)}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <h2 className="truncate font-display text-sm font-semibold text-ink">
            {session.name}
          </h2>
          <p className="mono-meta">
            {memberCount} members
            {session.telegramChatId ? ` · chat ${session.telegramChatId}` : ''}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-clay/10 px-2 py-0.5 text-[11px] font-semibold text-clay">
          <Bot size={11} /> @JioSyncBot
          <span className="h-1.5 w-1.5 rounded-full bg-sage" aria-label="active" />
        </span>
        <button
          type="button"
          onClick={onOpenImportModal}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-paper-line px-2 py-1 text-[11px] font-semibold text-ink-soft transition-colors hover:border-teal hover:text-teal"
        >
          <FileUp size={12} />
          <span className="hidden lg:inline">Import Telegram Export</span>
          <span className="lg:hidden">Import</span>
        </button>
      </div>

      {/* --- message stream ------------------------------------------------ */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-3 sm:px-4"
        role="log"
        aria-live="polite"
        aria-label="Chat messages"
      >
        {session.messages.length === 0 && (
          <p className="py-10 text-center text-sm text-ink-faint">
            No messages yet. Import a Telegram export or send the first message.
          </p>
        )}
        {session.messages.map((msg) => {
          const color = msg.isAgent ? undefined : colorFor(msg.sender);
          const poll = pollByMessageId.get(msg.id);
          const isFlash = flashId === msg.id;
          return (
            <article
              key={msg.id}
              data-message-id={msg.id}
              className={
                'rounded-lg px-3 py-2 transition-colors ' +
                (msg.isAgent
                  ? 'border border-teal/20 bg-teal-wash/50'
                  : 'bg-paper-raised') +
                (isFlash ? ' highlight-flash' : '')
              }
            >
              <div className="flex items-start gap-2.5">
                {!msg.isAgent ? (
                  <span
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-paper"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  >
                    {initialsFor(msg.sender)}
                  </span>
                ) : (
                  <span
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-clay text-paper"
                    aria-hidden="true"
                  >
                    <Bot size={14} />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span
                      className="truncate text-xs font-bold"
                      style={color ? { color } : { color: 'var(--clay)' }}
                    >
                      {msg.isAgent ? 'JioSync' : msg.sender}
                    </span>
                    <time className="mono-meta ml-auto shrink-0" dateTime={msg.timestamp}>
                      {formatStamp(msg.timestamp)}
                    </time>
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
                    {msg.text}
                  </p>
                  {poll && <PollCard question={poll.question} options={poll.options} />}
                  <MediaPill msg={msg} />
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* --- live simulator composer --------------------------------------- */}
      <div className="border-t border-paper-line bg-paper-raised px-3 py-2.5 sm:px-4">
        {/* mind-change chips */}
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="mono-meta mr-1">Test mind-change:</span>
          {MIND_CHANGE_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={sending || isBusy}
              onClick={() => void submit({ sender: senderName, text: chip })}
              className="rounded-full border border-dashed border-terracotta/40 bg-terracotta-wash/50 px-2.5 py-1 text-[11px] font-medium text-terracotta transition-colors hover:bg-terracotta-wash disabled:opacity-50"
            >
              {chip}
            </button>
          ))}
        </div>

        {composerError && (
          <p role="alert" className="mb-2 text-xs font-medium text-terracotta">
            {composerError}
          </p>
        )}

        <div className="flex items-end gap-2">
          {/* persona selector */}
          <div className="flex shrink-0 flex-col gap-1">
            <label htmlFor="jiosync-persona" className="mono-meta">
              Speaking as
            </label>
            <select
              id="jiosync-persona"
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              disabled={sending || isBusy}
              className="w-28 cursor-pointer appearance-none rounded-md border border-paper-line bg-paper px-2 py-1.5 text-xs font-semibold text-ink disabled:opacity-60 sm:w-32"
            >
              {participants.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
              <option value={CUSTOM_PERSONA}>Custom name…</option>
            </select>
            {persona === CUSTOM_PERSONA && (
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="e.g. Kai"
                aria-label="Custom sender name"
                className="w-28 rounded-md border border-teal/40 bg-paper px-2 py-1.5 text-xs text-ink placeholder:text-ink-faint sm:w-32"
              />
            )}
          </div>

          {/* message input */}
          <textarea
            value={text}
            rows={1}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendText();
              }
            }}
            placeholder={`Message the group as ${senderName}…`}
            aria-label={`Message as ${senderName}`}
            disabled={isBusy}
            className="max-h-24 min-h-[38px] flex-1 resize-none rounded-md border border-paper-line bg-paper px-3 py-2 text-[13px] text-ink placeholder:text-ink-faint focus:border-teal disabled:opacity-60"
          />

          {/* actions */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={sending || isBusy}
              title="Attach screenshot (Gemini Vision)"
              aria-label="Attach screenshot"
              className="rounded-md border border-paper-line p-2 text-ink-soft transition-colors hover:border-teal hover:text-teal disabled:opacity-50"
            >
              <Camera size={15} />
            </button>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              onChange={sendImage}
              className="hidden"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={recording ? stopRecording : () => void startRecording()}
              disabled={isBusy}
              title={recording ? 'Stop recording' : 'Record voice note (Gemini Audio)'}
              aria-label={recording ? 'Stop voice recording' : 'Start voice recording'}
              className={
                'rounded-md border p-2 transition-colors disabled:opacity-50 ' +
                (recording
                  ? 'border-terracotta bg-terracotta text-paper animate-pulse'
                  : 'border-paper-line text-ink-soft hover:border-terracotta hover:text-terracotta')
              }
            >
              {recording ? <Square size={15} /> : <Mic size={15} />}
            </button>

            <button
              type="button"
              onClick={sendText}
              disabled={!text.trim() || sending || isBusy}
              title="Send message"
              aria-label="Send message"
              className="inline-flex items-center gap-1.5 rounded-md bg-teal px-3 py-2 text-xs font-semibold text-paper transition-colors hover:bg-teal-bright disabled:opacity-40"
            >
              {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            </button>
          </div>
        </div>

        {recording && (
          <p className="mono-meta mt-1.5 flex items-center gap-1.5 text-terracotta">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-terracotta" />
            Recording voice note · {recordSeconds}s — tap stop to send
          </p>
        )}
      </div>
    </section>
  );
}