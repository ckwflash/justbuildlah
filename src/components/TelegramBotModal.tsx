/* ==========================================================================
 * JioSync — TelegramBotModal
 * ---------------------------------------------------------------------------
 * One modal, two clean views:
 *   mode 'bot'    — live webhook setup, slash commands, BotFather guide,
 *                   BYOK Gemini key, Cloud Run curl snippet.
 *   mode 'import' — upload a Telegram Desktop result.json or paste raw chat
 *                   text, plus a one-click sample export loader.
 * ========================================================================== */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import {
  Bot,
  Check,
  Copy,
  FileJson,
  FileText,
  KeyRound,
  Loader2,
  Terminal,
  Upload,
  Webhook,
  X,
} from 'lucide-react';
import type { ImportTelegramPayload, TelegramConfigInfo } from '../lib/api';
import {
  downloadSampleTelegramJson,
  getStoredGeminiKey,
  setStoredGeminiKey,
} from '../lib/api';

export interface TelegramBotModalProps {
  open: boolean;
  mode: 'bot' | 'import';
  onClose: () => void;
  telegramConfig: TelegramConfigInfo | null;
  onImportTelegram: (payload: ImportTelegramPayload) => Promise<void>;
  isBusy: boolean;
}

/* -------------------------------------------------------------------------- */
/* Small shared pieces                                                        */
/* -------------------------------------------------------------------------- */

function SectionLabel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <h3 className="flex items-center gap-1.5 font-display text-xs font-semibold uppercase tracking-wide text-ink-soft">
      {icon}
      {children}
    </h3>
  );
}

function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard
          .writeText(value)
          .then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          })
          .catch(() => undefined);
      }}
      className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-paper-line-strong bg-paper px-2.5 py-1 text-xs font-semibold text-ink-soft transition-colors hover:border-teal hover:text-teal"
    >
      {copied ? <Check size={12} className="text-sage-ink" /> : <Copy size={12} />}
      {copied ? 'Copied' : (label ?? 'Copy')}
    </button>
  );
}

function CodeBlock({ children }: { children: ReactNode }) {
  return (
    <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-[var(--radius-md)] border border-paper-line bg-paper-sunken p-3 font-mono text-xs leading-relaxed text-ink">
      {children}
    </pre>
  );
}

interface ParsedStep {
  text: string;
  command?: string;
}

/**
 * Normalises setup instructions from the server: strips redundant leading
 * numbers ("1. ", "2. ") and folds shell command lines ("curl ...") onto the
 * preceding step as a copyable code block instead of a bogus numbered step.
 */
function parseSetupSteps(raw: string[] | undefined): ParsedStep[] {
  const source =
    raw && raw.length > 0
      ? raw
      : [
          'Message @BotFather in Telegram, send /newbot and follow the prompts to create your JioSync bot.',
          'Send /setcommands to BotFather and paste the supported commands list above.',
          'Expose this service publicly (Cloud Run) and register the webhook via setWebhook with your bot token.',
        ];

  const steps: ParsedStep[] = [];
  for (const line of source) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^curl\s+/i.test(trimmed) && steps.length > 0) {
      steps[steps.length - 1].command = trimmed;
    } else {
      steps.push({ text: trimmed.replace(/^\d+\.\s*/, '') });
    }
  }
  return steps;
}

/* -------------------------------------------------------------------------- */
/* Bot mode                                                                   */
/* -------------------------------------------------------------------------- */

function BotSetupView({ config }: { config: TelegramConfigInfo | null }) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const webhookPath = config?.webhookPath ?? '/api/telegram/webhook';
  const webhookUrl = `${origin}${webhookPath}`;
  const commands = config?.supportedCommands ?? [
    '/jiosync',
    '/status',
    '/conflicts',
    '/poll',
    '/compromise',
  ];
  const steps = useMemo(() => parseSetupSteps(config?.setupInstructions), [config?.setupInstructions]);
  const curl = [
    `curl -X POST "${webhookUrl}" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"message":{"chat":{"id":"-100XXXXXXX"},"text":"/status","from":{"first_name":"Kai"}}}'`,
  ].join('\n');

  return (
    <div className="space-y-5">
      {/* webhook */}
      <div>
        <SectionLabel icon={<Webhook size={13} />}>Webhook endpoint</SectionLabel>
        <div className="mt-2 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-[var(--radius-md)] border border-[#b9d9d4] bg-teal-wash px-3 py-2 font-mono text-xs font-medium text-teal">
            POST {webhookUrl}
          </code>
          <CopyButton value={`POST ${webhookUrl}`} />
        </div>
        <p className="mt-1.5 text-xs text-ink-soft">
          {config
            ? config.configured
              ? 'Telegram webhook is registered. Live messages flow straight into the solver.'
              : 'Webhook not registered yet. Follow the BotFather steps below.'
            : 'Fetching live config…'}
        </p>
      </div>

      {/* slash commands */}
      <div>
        <SectionLabel icon={<Terminal size={13} />}>Supported commands</SectionLabel>
        <ul className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {commands.map((cmd) => (
            <li
              key={cmd}
              className="rounded-[var(--radius-sm)] border border-paper-line bg-paper px-2.5 py-1.5 font-mono text-xs font-medium text-teal"
            >
              {cmd}
            </li>
          ))}
        </ul>
      </div>

      {/* BotFather guide */}
      <div>
        <SectionLabel icon={<Bot size={13} />}>
          BotFather setup ({steps.length} steps)
        </SectionLabel>
        <ol className="mt-2.5 space-y-2.5">
          {steps.map((step, i) => (
            <li key={i} className="flex gap-2.5 text-[13.5px] leading-relaxed text-ink">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal font-mono text-[11px] font-bold text-paper tabular">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p>{step.text}</p>
                {step.command && (
                  <div className="space-y-1">
                    <CodeBlock>{step.command}</CodeBlock>
                    <CopyButton value={step.command} label="Copy command" />
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* curl snippet */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <SectionLabel icon={<Terminal size={13} />}>
            Cloud Run test snippet
          </SectionLabel>
          <CopyButton value={curl} label="Copy curl" />
        </div>
        <div className="mt-2">
          <CodeBlock>{curl}</CodeBlock>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* BYOK Gemini key                                                            */
/* -------------------------------------------------------------------------- */

function GeminiKeyField() {
  const [stored, setStored] = useState<string | null>(() => getStoredGeminiKey());
  const [draft, setDraft] = useState('');

  const save = () => {
    setStoredGeminiKey(draft || null);
    setStored(getStoredGeminiKey());
    setDraft('');
  };

  return (
    <div className="rounded-[var(--radius-md)] border border-paper-line bg-paper-sunken p-3.5">
      <label
        htmlFor="jiosync-gemini-key"
        className="flex items-center gap-1.5 font-display text-xs font-semibold uppercase tracking-wide text-ink-soft"
      >
        <KeyRound size={13} />
        BYOK Gemini API key (optional)
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="jiosync-gemini-key"
          type="password"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder={stored ? 'Key saved. Paste to replace' : 'AIza…'}
          autoComplete="off"
          className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-paper-line-strong bg-paper-raised px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-faint focus:border-teal"
        />
        <button
          type="button"
          onClick={save}
          className="rounded-[var(--radius-sm)] bg-teal px-3 py-1.5 text-xs font-semibold text-paper transition-colors hover:bg-teal-bright"
        >
          Save
        </button>
        {stored && (
          <button
            type="button"
            onClick={() => {
              setStoredGeminiKey(null);
              setStored(null);
            }}
            className="rounded-[var(--radius-sm)] border border-paper-line-strong px-2.5 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:border-terracotta hover:text-terracotta-ink"
          >
            Clear
          </button>
        )}
      </div>
      <p className="mt-1.5 text-xs text-ink-soft">
        {stored
          ? 'Saved in this browser and sent as X-Gemini-Api-Key for live Gemini calls.'
          : 'Without a key, the deterministic local engine runs so the demo never dead-ends.'}
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Import mode                                                                */
/* -------------------------------------------------------------------------- */

function ImportView({
  onClose,
  onImportTelegram,
  isBusy,
}: {
  onClose: () => void;
  onImportTelegram: (payload: ImportTelegramPayload) => Promise<void>;
  isBusy: boolean;
}) {
  const [name, setName] = useState('');
  const [rawText, setRawText] = useState('');
  const [chatId, setChatId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const readFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      try {
        const parsed = JSON.parse(content) as {
          messages?: { text?: string; name?: string; date?: string }[];
        };
        if (Array.isArray(parsed.messages)) {
          const lines = parsed.messages
            .map((m) => {
              const plain =
                typeof m.text === 'string'
                  ? m.text.replace(/<[^>]+>/g, '').trim()
                  : '';
              return plain && m.name ? `[${m.name}] ${plain}` : plain;
            })
            .filter(Boolean);
          setRawText(lines.join('\n'));
        } else {
          setRawText(content);
        }
      } catch {
        setRawText(content);
      }
      if (!name.trim() && file.name) {
        setName(file.name.replace(/\.json$/i, ''));
      }
    };
    reader.onerror = () => setError('Could not read that file.');
    reader.readAsText(file);
  };

  const loadSample = async () => {
    setLoadingSample(true);
    setError(null);
    try {
      const res = await fetch(downloadSampleTelegramJson());
      if (!res.ok) throw new Error('Sample export unavailable');
      const content = await res.text();
      setRawText(content);
      if (!name.trim()) setName('Singapore Escapaders');
    } catch {
      setError('Could not load the sample export. Paste chat text instead.');
    } finally {
      setLoadingSample(false);
    }
  };

  const submit = async () => {
    if (!name.trim() || !rawText.trim()) {
      setError('Add a session name and some chat text first.');
      return;
    }
    setError(null);
    try {
      await onImportTelegram({
        name: name.trim(),
        rawText,
        telegramChatId: chatId.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    }
  };

  return (
    <div className="space-y-4">
      {/* quick actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-paper-line-strong bg-paper px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-teal hover:text-teal"
        >
          <FileJson size={14} /> Upload result.json
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.txt,application/json,text/plain"
          onChange={readFile}
          className="hidden"
          aria-hidden="true"
        />
        <button
          type="button"
          onClick={() => void loadSample()}
          disabled={loadingSample}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-dashed border-[#8dbcb5] bg-teal-wash/60 px-3 py-1.5 text-xs font-semibold text-teal transition-colors hover:bg-teal-wash disabled:opacity-50"
        >
          {loadingSample ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
          Load Sample Telegram result.json
        </button>
      </div>

      {/* fields */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="jiosync-import-name" className="mono-meta">
            Session name
          </label>
          <input
            id="jiosync-import-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Singapore Escapaders"
            className="mt-1 w-full rounded-[var(--radius-sm)] border border-paper-line-strong bg-paper px-2.5 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-teal"
          />
        </div>
        <div>
          <label htmlFor="jiosync-import-chatid" className="mono-meta">
            Telegram Chat ID (optional)
          </label>
          <input
            id="jiosync-import-chatid"
            type="text"
            value={chatId}
            onChange={(e) => setChatId(e.target.value)}
            placeholder="-100XXXXXXX for live bot sync"
            className="mt-1 w-full rounded-[var(--radius-sm)] border border-paper-line-strong bg-paper px-2.5 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-teal"
          />
        </div>
      </div>

      <div>
        <label htmlFor="jiosync-import-raw" className="mono-meta">
          Raw Telegram chat text or JSON
        </label>
        <textarea
          id="jiosync-import-raw"
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={9}
          placeholder={'[Dec 5, 21:14] Kai: penang lor but my budget $600 only…'}
          className="mt-1 w-full resize-y rounded-[var(--radius-sm)] border border-paper-line-strong bg-paper px-3 py-2 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-faint focus:border-teal"
        />
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-terracotta-ink">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-[var(--radius-sm)] border border-paper-line-strong px-3.5 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:border-ink-faint hover:text-ink"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={isBusy || !name.trim() || !rawText.trim()}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-teal px-4 py-1.5 text-xs font-semibold text-paper transition-colors hover:bg-teal-bright disabled:opacity-45"
        >
          {isBusy && <Loader2 size={13} className="animate-spin" />}
          Parse & Solve Live
        </button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal shell                                                                */
/* -------------------------------------------------------------------------- */

export function TelegramBotModal({
  open,
  mode,
  onClose,
  telegramConfig,
  onImportTelegram,
  isBusy,
}: TelegramBotModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose, isBusy]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="jiosync-modal-title"
        className="rise-in card flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden shadow-[0_24px_48px_-20px_rgba(28,25,23,0.45)]"
      >
        {/* header */}
        <div className="flex items-center gap-3 border-b border-paper-line px-5 py-3.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal text-paper"
            aria-hidden="true"
          >
            {mode === 'bot' ? <Bot size={16} /> : <Upload size={16} />}
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <h2
              id="jiosync-modal-title"
              className="font-display text-[17px] font-semibold text-ink"
            >
              {mode === 'bot' ? 'Telegram Bot Connection' : 'Import Telegram Chat'}
            </h2>
            <p className="mt-0.5 text-xs text-ink-soft">
              {mode === 'bot'
                ? 'Wire a live Telegram group into the consensus engine'
                : 'Bring a group chat in and run the solver immediately'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Close dialog"
            className="rounded-[var(--radius-sm)] p-1.5 text-ink-soft transition-colors hover:bg-paper-sunken hover:text-ink disabled:opacity-40"
          >
            <X size={16} />
          </button>
        </div>

        {/* body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {mode === 'bot' ? (
            <div className="space-y-5">
              <BotSetupView config={telegramConfig} />
              <GeminiKeyField />
            </div>
          ) : (
            <ImportView
              onClose={onClose}
              onImportTelegram={onImportTelegram}
              isBusy={isBusy}
            />
          )}
        </div>
      </div>
    </div>
  );
}
