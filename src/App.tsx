import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert, LoaderCircle, X, MessagesSquare, LayoutPanelTop } from 'lucide-react';
import { Header } from './components/Header';
import { TelegramChatPane } from './components/TelegramChatPane';
import { TelegramBotModal } from './components/TelegramBotModal';
import { TruthBoard } from './components/TruthBoard';
import {
  ApiError,
  generateCompromises,
  getEvalSummary,
  getHealth,
  getSession,
  getTelegramConfig,
  importTelegramChat,
  listSessions,
  reanalyzeSession,
  sendChatMessage,
  sendTelegramPoll,
  type HealthInfo,
  type ImportTelegramPayload,
  type SendChatPayload,
  type SessionSummary,
  type TelegramConfigInfo,
} from './lib/api';
import type { CompromiseProposal, EvalSummary, TripSession } from '@shared/types';

/**
 * App — JioSync console shell.
 *
 * Left: the raw Telegram stream (source of truth).
 * Right: the Live Trip Truth Board (derived truth).
 *
 * Everything the board claims is traceable back through a citation to a
 * message on the left, so `highlightedMessageId` is the one piece of shared
 * UI state that makes the whole provenance story click for a judge.
 */

/** First session we try to open when nothing is selected yet. */
const DEFAULT_SESSION_ID = 'penang-bali-chaos';

/** How long a jumped-to message keeps flashing. */
const HIGHLIGHT_MS = 2600;

/** Who the "me" messages are attributed to when injecting into the chat. */
const AGENT_SENDER = 'JioSync';

type ModalMode = 'bot' | 'import';
type MobilePane = 'chat' | 'board';

interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'error';
}

export default function App() {
  /* ---------------- data ---------------- */
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [session, setSession] = useState<TripSession | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [evalSummary, setEvalSummary] = useState<EvalSummary | null>(null);
  const [telegramConfig, setTelegramConfig] = useState<TelegramConfigInfo | null>(null);

  /* ---------------- ui ---------------- */
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalMode | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [mobilePane, setMobilePane] = useState<MobilePane>('board');

  const highlightTimer = useRef<number | null>(null);
  const toastSeq = useRef(0);

  /* ---------------- toasts ---------------- */

  const pushToast = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3600);
  }, []);

  /* ---------------- boot ---------------- */

  const loadBoot = useCallback(async () => {
    setLoading(true);
    setBootError(null);
    try {
      const [sessionList, healthInfo] = await Promise.all([listSessions(), getHealth().catch(() => null)]);
      setSessions(sessionList);
      setHealth(healthInfo);

      const preferred =
        sessionList.find((s) => s.id === DEFAULT_SESSION_ID)?.id ?? sessionList[0]?.id ?? '';
      setActiveSessionId((current) => current || preferred);
      if (preferred && !healthInfo?.ok) {
        pushToast('Server is up, but Gemini is not configured — running local fallback');
      }
    } catch (err) {
      setBootError(err instanceof ApiError ? err.message : 'Could not reach the JioSync server');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadBoot();
  }, [loadBoot]);

  // Secondary metadata: never blocks the first paint, degrades quietly.
  useEffect(() => {
    void getEvalSummary()
      .then(setEvalSummary)
      .catch(() => setEvalSummary(null));
    void getTelegramConfig()
      .then(setTelegramConfig)
      .catch(() => setTelegramConfig(null));
  }, []);

  /* ---------------- active session ---------------- */

  const loadSession = useCallback(async (id: string) => {
    if (!id) return;
    setBusyAction(`load:${id}`);
    try {
      setSession(await getSession(id));
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : 'Could not load that session', 'error');
    } finally {
      setBusyAction(null);
    }
  }, [pushToast]);

  useEffect(() => {
    if (!activeSessionId) return;
    void loadSession(activeSessionId);
  }, [activeSessionId, loadSession]);

  const isBusy = busyAction !== null;

  /* ---------------- citation jump ---------------- */

  const jumpToCitation = useCallback((messageId: string) => {
    setMobilePane('chat');
    setHighlightedMessageId(messageId);
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlightedMessageId(null), HIGHLIGHT_MS);
  }, []);

  useEffect(
    () => () => {
      if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    },
    [],
  );

  /* ---------------- actions ---------------- */

  const handleSelectSession = useCallback((id: string) => {
    setActiveSessionId(id);
  }, []);

  const handleSendMessage = useCallback(
    async (payload: SendChatPayload) => {
      if (!activeSessionId) return;
      setBusyAction('send');
      try {
        setSession(await sendChatMessage(activeSessionId, payload));
      } catch (err) {
        pushToast(err instanceof ApiError ? err.message : 'Message failed to send', 'error');
      } finally {
        setBusyAction(null);
      }
    },
    [activeSessionId, pushToast],
  );

  /** Inject an agent-authored message (mediator nudges, poll announcements). */
  const injectIntoChat = useCallback(
    async (text: string) => {
      await handleSendMessage({ sender: AGENT_SENDER, text });
    },
    [handleSendMessage],
  );

  const handleReanalyze = useCallback(async () => {
    if (!activeSessionId) return;
    setBusyAction('reanalyze');
    try {
      const updated = await reanalyzeSession(activeSessionId);
      setSession(updated);
      pushToast(`Re-solved · readiness ${Math.round(updated.solved.readinessScore)}%`);
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : 'Re-analysis failed', 'error');
    } finally {
      setBusyAction(null);
    }
  }, [activeSessionId, pushToast]);

  const handleGenerateCompromises = useCallback(async () => {
    if (!activeSessionId) return;
    setBusyAction('compromises');
    try {
      const result = await generateCompromises(activeSessionId);
      setSession(result.session);
      pushToast(
        result.compromises.length
          ? `${result.compromises.length} grounded compromise${result.compromises.length > 1 ? 's' : ''} drafted`
          : 'Mediator found nothing new to draft',
      );
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : 'Compromise drafting failed', 'error');
    } finally {
      setBusyAction(null);
    }
  }, [activeSessionId, pushToast]);

  const handleSendTelegramPoll = useCallback(
    async (proposal: CompromiseProposal) => {
      if (!activeSessionId) return;
      setBusyAction('poll');
      try {
        const result = await sendTelegramPoll(activeSessionId, {
          question: proposal.telegramPollDraft,
          options: proposal.telegramPollOptions,
          chatId: session?.telegramChatId,
          injectIntoChat: true,
        });
        setSession(result.session);
        pushToast(result.message || (result.simulated ? 'Poll simulated (bot not configured)' : 'Telegram poll sent'));
      } catch (err) {
        pushToast(err instanceof ApiError ? err.message : 'Could not send the poll', 'error');
      } finally {
        setBusyAction(null);
      }
    },
    [activeSessionId, session?.telegramChatId, pushToast],
  );

  const handleImport = useCallback(
    async (payload: ImportTelegramPayload) => {
      setBusyAction('import');
      try {
        const created = await importTelegramChat(payload);
        setSession(created);
        setActiveSessionId(created.id);
        setSessions((prev) => [
          {
            id: created.id,
            name: created.name,
            description: created.description,
            messageCount: created.messages.length,
            readinessScore: created.solved.readinessScore,
            conflictCount: created.solved.conflicts.length,
            telegramChatId: created.telegramChatId,
            updatedAt: created.updatedAt,
          },
          ...prev.filter((s) => s.id !== created.id),
        ]);
        setModal(null);
        pushToast(`Imported "${created.name}" · readiness ${Math.round(created.solved.readinessScore)}%`);
      } catch (err) {
        pushToast(err instanceof ApiError ? err.message : 'Import failed', 'error');
      } finally {
        setBusyAction(null);
      }
    },
    [pushToast],
  );

  /* ---------------- derived ---------------- */

  const telegramConfigured = telegramConfig?.configured ?? health?.telegramConfigured ?? false;

  /* ---------------- render ---------------- */

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--paper)]">
        <div className="flex items-center gap-2 text-[13px] text-[var(--ink-soft)]">
          <LoaderCircle size={16} className="animate-spin text-[var(--teal)]" />
          Loading trip sessions…
        </div>
      </div>
    );
  }

  if (bootError || !session) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[var(--paper)] px-6 text-center">
        <CircleAlert size={22} className="text-[var(--terracotta)]" />
        <h1 className="text-[18px]">Cannot load trip sessions</h1>
        <p className="max-w-[46ch] text-[13px] text-[var(--ink-soft)]">
          {bootError ?? 'No session available. Import a Telegram chat to get started.'}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void loadBoot()}
            className="rounded-[var(--radius-md)] bg-[var(--teal)] px-3 py-1.5 text-[13px] font-semibold text-[var(--paper)]"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => setModal('import')}
            className="rounded-[var(--radius-md)] border border-[var(--paper-line-strong)] px-3 py-1.5 text-[13px] font-semibold"
          >
            Import chat
          </button>
        </div>
        <TelegramBotModal
          open={modal === 'import'}
          mode="import"
          onClose={() => setModal(null)}
          telegramConfig={telegramConfig}
          onImportTelegram={handleImport}
          isBusy={isBusy}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--paper)]">
      <Header
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        engine={session.extracted.engine}
        modelUsed={session.extracted.modelUsed}
        evalSummary={evalSummary}
        telegramConfigured={telegramConfigured}
        onOpenBotModal={() => setModal('bot')}
        onOpenImportModal={() => setModal('import')}
        onReanalyze={handleReanalyze}
        isBusy={isBusy}
      />

      {/* Mobile pane switcher */}
      <div className="flex shrink-0 gap-1.5 border-b border-[var(--paper-line)] bg-[var(--paper-sunken)] px-3 py-2 lg:hidden">
        {(
          [
            ['chat', 'Telegram chat', `${session.messages.length}`, MessagesSquare],
            ['board', 'Truth Board', `${Math.round(session.solved.readinessScore)}%`, LayoutPanelTop],
          ] as const
        ).map(([id, label, meta, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setMobilePane(id)}
            aria-pressed={mobilePane === id}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-md)] border px-2.5 py-1.5 text-[13px] font-semibold transition-colors ${
              mobilePane === id
                ? 'border-[var(--paper-line-strong)] bg-[var(--paper-raised)] text-[var(--teal)]'
                : 'border-transparent text-[var(--ink-soft)] hover:text-[var(--ink)]'
            }`}
          >
            <Icon size={14} />
            <span>{label}</span>
            <span className="rounded-full bg-[var(--paper-sunken)] px-1.5 py-0.5 font-mono text-[11px] font-medium tabular text-[var(--ink-faint)]">
              {meta}
            </span>
          </button>
        ))}
      </div>

      <main className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[440px_1fr] xl:grid-cols-[460px_1fr]">
        {/* Left: source chat */}
        <section
          aria-label="Telegram source chat"
          className={`min-h-0 min-w-0 overflow-hidden lg:block lg:border-r lg:border-[var(--paper-line)] ${
            mobilePane === 'chat' ? 'block' : 'hidden'
          }`}
        >
          <TelegramChatPane
            session={session}
            highlightedMessageId={highlightedMessageId}
            onSendMessage={handleSendMessage}
            onOpenImportModal={() => setModal('import')}
            isBusy={isBusy}
          />
        </section>

        {/* Right: derived truth */}
        <section
          aria-label="Live trip truth board"
          className={`min-h-0 min-w-0 overflow-hidden lg:block ${mobilePane === 'board' ? 'block' : 'hidden'}`}
        >
          <TruthBoard
            session={session}
            onJumpToCitation={jumpToCitation}
            onGenerateCompromises={handleGenerateCompromises}
            onSendTelegramPoll={handleSendTelegramPoll}
            onInjectIntoChat={(text) => void injectIntoChat(text)}
            onToast={(m) => pushToast(m)}
            isBusy={isBusy}
          />
        </section>
      </main>

      {/* Toasts */}
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(92vw,340px)] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`rise-in pointer-events-auto flex items-start gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 text-[13px] shadow-[0_10px_28px_-14px_rgba(28,25,23,0.45)] ${
              t.tone === 'error'
                ? 'border-[#f5c2a8] bg-[var(--terracotta-wash)] text-[var(--terracotta-ink)]'
                : 'border-[var(--paper-line-strong)] bg-[var(--paper-raised)] text-[var(--ink)]'
            }`}
          >
            <span className="flex-1">{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              aria-label="Dismiss"
              className="text-[var(--ink-faint)] transition-colors hover:text-[var(--ink)]"
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>

      <TelegramBotModal
        open={modal !== null}
        mode={modal ?? 'bot'}
        onClose={() => setModal(null)}
        telegramConfig={telegramConfig}
        onImportTelegram={handleImport}
        isBusy={isBusy}
      />
    </div>
  );
}