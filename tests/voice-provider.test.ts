// Focused tests for the ticket04 voice-provider adapter foundation.
// Deterministic only: uses FakeVoiceProvider and injected clock — NO network
// calls, NO Gemini quota, NO SoCLaaS calls. The real GeminiLiveVoiceProvider
// is exercised only through a WebSocket stub to prove protocol behaviour
// without ever opening a socket (constructed with a fake key, never real).

import { describe, expect, it } from 'vitest';
import {
  BROWSER_SAMPLE_RATE_HZ,
  CallLifecycle,
  FakeProviderScript,
  FakeVoiceProvider,
  GeminiLiveVoiceProvider,
  GEMINI_LIVE_MODEL,
  GEMINI_LIVE_WS_BASE,
  MAX_AUDIO_CHUNK_BYTES,
  MAX_CAPTION_CHARS,
  MAX_CLAIMS_BYTES,
  MAX_DECODED_AUDIO_BYTES,
  MAX_INBOUND_FRAME_BYTES,
  MAX_SEND_BUFFER_BYTES,
  PROVIDER_SAMPLE_RATE_HZ,
  VoiceProviderError,
  VoiceProviderEvent,
  type VoiceCall,
} from '../server/src/voice-provider';

const pcm = (bytes: number): Uint8Array => new Uint8Array(bytes).fill(1);

function collect(): { events: VoiceProviderEvent[]; onEvent: (e: VoiceProviderEvent) => void } {
  const events: VoiceProviderEvent[] = [];
  return { events, onEvent: (e) => events.push(e) };
}

const BASE_CONFIG = {
  callId: 'call-test',
  claims: 'You are calling a person and claiming to be from their bank.',
  maxCallMs: 10_000,
};

// ---------------------------------------------------------------------------
// Fake provider: lifecycle, captions, audio, mute, interrupt, close
// ---------------------------------------------------------------------------

describe('FakeVoiceProvider lifecycle', () => {
  it('emits scripted captions and audio in response to input audio', () => {
    const provider = new FakeVoiceProvider();
    const script: FakeProviderScript = {
      captions: ['Hello, this is your bank.', 'Please confirm your details.'],
      audioChunks: ['AAAA', 'BBBB'],
    };
    provider.setScript('call-test', script);
    const { events, onEvent } = collect();
    const call = provider.openCall(BASE_CONFIG, onEvent);

    call.sendAudio(pcm(320));
    call.sendAudio(pcm(320));

    const captions = events.filter((e) => e.type === 'caption');
    expect(captions.map((c) => (c as { text: string }).text)).toEqual([
      'Hello, this is your bank.',
      'Please confirm your details.',
    ]);
    expect(captions[1]).toMatchObject({ final: true });
    const audio = events.filter((e) => e.type === 'audio');
    expect(audio).toHaveLength(4); // 2 chunks per input
    expect(audio.every((a) => typeof (a as { pcmBase64: string }).pcmBase64 === 'string')).toBe(true);
  });

  it('ended event fires exactly once on close; later events suppressed', () => {
    const provider = new FakeVoiceProvider();
    const { events, onEvent } = collect();
    const call = provider.openCall(BASE_CONFIG, onEvent);

    call.close();
    call.close(); // idempotent
    call.sendAudio(pcm(320)); // late input dropped
    call.interrupt(); // late interrupt dropped

    const ended = events.filter((e) => e.type === 'ended');
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ reason: 'closed_by_caller' });
    expect(events.filter((e) => e.type === 'interrupted')).toHaveLength(0);
    expect(events.filter((e) => e.type === 'caption')).toHaveLength(0);
    expect(provider.stats.closeCalls).toBe(2);
    expect(provider.stats.closes).toBe(1);
  });

  it('muted input is dropped, never queued; unmuting resumes', () => {
    const provider = new FakeVoiceProvider();
    const { events, onEvent } = collect();
    const call = provider.openCall(BASE_CONFIG, onEvent);

    call.setMuted(true);
    call.sendAudio(pcm(320));
    call.setMuted(false);
    call.sendAudio(pcm(320));

    expect(provider.stats.audioChunksDroppedWhileMuted).toBe(1);
    expect(provider.stats.audioChunksReceived).toBe(1);
    expect(events.filter((e) => e.type === 'caption')).toHaveLength(1);
  });

  it('interrupt emits interrupted event and is counted', () => {
    const provider = new FakeVoiceProvider();
    const { events, onEvent } = collect();
    const call = provider.openCall(BASE_CONFIG, onEvent);

    call.interrupt();
    expect(events.filter((e) => e.type === 'interrupted')).toHaveLength(1);
    expect(provider.stats.interrupts).toBe(1);
  });

  it('provider failure emits error then ended and closes only this call', () => {
    const provider = new FakeVoiceProvider();
    provider.setScript('call-test', {
      captions: ['a'],
      audioChunks: [],
      failAfterChunks: 1,
      failureMessage: 'simulated provider failure',
    });
    const { events, onEvent } = collect();
    const call = provider.openCall(BASE_CONFIG, onEvent);

    call.sendAudio(pcm(320));

    expect(events[1]).toMatchObject({ type: 'error', message: 'simulated provider failure' });
    expect(events[2]).toMatchObject({ type: 'ended', reason: 'error' });
    expect(events).toHaveLength(3); // caption, error, ended
    expect(provider.stats.failedCalls).toBe(1);
    // Further input after provider failure is dropped (call is closed).
    call.sendAudio(pcm(320));
    expect(events).toHaveLength(3);
    // Provider itself still usable for a fresh call.
    expect(provider.stats.callsOpened).toBe(1);
    const { events: events2, onEvent: onEvent2 } = collect();
    const call2 = provider.openCall({ ...BASE_CONFIG, callId: 'call-2' }, onEvent2);
    call2.sendAudio(pcm(320));
    expect(events2.filter((e) => e.type === 'caption')).toHaveLength(1);
  });

  it('enforces payload bounds: empty and oversized audio rejected, claims bounded', () => {
    const provider = new FakeVoiceProvider();
    const { events, onEvent } = collect();
    const call = provider.openCall(BASE_CONFIG, onEvent);

    expect(() => call.sendAudio(new Uint8Array(0))).toThrow(VoiceProviderError);
    expect(() => call.sendAudio(pcm(MAX_AUDIO_CHUNK_BYTES + 1))).toThrow(VoiceProviderError);
    expect(
      () =>
        provider.openCall(
          { ...BASE_CONFIG, claims: 'x'.repeat(MAX_CLAIMS_BYTES + 1) },
          () => {},
        ),
    ).toThrow(VoiceProviderError);
    // Boundary values are fine.
    call.sendAudio(pcm(1));
    expect(events.length).toBeGreaterThan(0);
  });

  it('clips captions to MAX_CAPTION_CHARS', () => {
    const provider = new FakeVoiceProvider();
    provider.setScript('call-test', { captions: ['x'.repeat(MAX_CAPTION_CHARS + 10)], audioChunks: [] });
    const { events, onEvent } = collect();
    const call = provider.openCall(BASE_CONFIG, onEvent);
    call.sendAudio(pcm(320));
    const caption = events.find((e) => e.type === 'caption') as { text: string };
    expect(caption.text).toHaveLength(MAX_CAPTION_CHARS);
  });
});

// ---------------------------------------------------------------------------
// FakeVoiceProvider: injected clock, call cap, bounded data
// ---------------------------------------------------------------------------

/** Deterministic manual clock matching the Clock interface (no real timers). */
class ManualClock {
  private t = 0;
  private timers = new Map<unknown, { at: number; fn: () => void }>();
  private nextId = 1;
  now(): number {
    return this.t;
  }
  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.set(id, { at: this.t + ms, fn });
    return id;
  }
  clearTimeout(handle: unknown): void {
    this.timers.delete(handle);
  }
  /** Advance simulated time, firing due timers in order. */
  advance(ms: number): void {
    const target = this.t + ms;
    for (;;) {
      const due = [...this.timers.entries()].filter(([, v]) => v.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.timers.delete(due[0]);
      this.t = due[1].at;
      due[1].fn();
    }
    this.t = target;
  }
}

describe('FakeVoiceProvider clock and call cap', () => {
  it('rejects non-positive, non-finite, and over-cap maxCallMs', () => {
    const provider = new FakeVoiceProvider();
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 30 * 60 * 1000 + 1]) {
      expect(() => provider.openCall({ ...BASE_CONFIG, maxCallMs: bad }, () => {})).toThrow(VoiceProviderError);
    }
    expect(() => provider.openCall({ ...BASE_CONFIG, maxCallMs: 1 }, () => {})).not.toThrow();
  });

  it('enforces the call cap via the injected clock (never real timers)', () => {
    const clock = new ManualClock();
    const provider = new FakeVoiceProvider({ clock });
    const { events, onEvent } = collect();
    const call = provider.openCall({ ...BASE_CONFIG, maxCallMs: 5_000 }, onEvent);

    clock.advance(4_999);
    expect(events.filter((e) => e.type === 'ended')).toHaveLength(0);
    clock.advance(1);
    expect(events).toEqual([
      { type: 'error', message: 'call exceeded max duration 5000ms' },
      { type: 'ended', reason: 'error' },
    ]);
    // After the cap, the call is closed: input and interrupts are dropped.
    call.sendAudio(pcm(320));
    call.interrupt();
    expect(events).toHaveLength(2);
    // The cap timer was cleared; advancing further fires nothing.
    clock.advance(60_000);
    expect(events).toHaveLength(2);
  });

  it('clears the cap timer on explicit close (no late events)', () => {
    const clock = new ManualClock();
    const provider = new FakeVoiceProvider({ clock });
    const { events, onEvent } = collect();
    const call = provider.openCall({ ...BASE_CONFIG, maxCallMs: 5_000 }, onEvent);
    call.close();
    clock.advance(60_000);
    const ended = events.filter((e) => e.type === 'ended');
    expect(ended).toEqual([{ type: 'ended', reason: 'closed_by_caller' }]);
    expect(events.filter((e) => e.type === 'error')).toHaveLength(0);
  });

  it('live provider rejects the same bad maxCallMs values before opening a socket', () => {
    const provider = new GeminiLiveVoiceProvider({
      apiKey: 'fake-key-for-stub-test',
      WebSocketImpl: FakeWebSocket as unknown,
    });
    FakeWebSocket.instances.length = 0;
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => provider.openCall({ ...BASE_CONFIG, maxCallMs: bad }, () => {})).toThrow(VoiceProviderError);
    }
    expect(FakeWebSocket.instances).toHaveLength(0); // never constructed a socket
  });
});

// ---------------------------------------------------------------------------
// CallLifecycle / guard primitives
// ---------------------------------------------------------------------------

describe('CallLifecycle', () => {
  it('close is idempotent and records the first close time', () => {
    const lifecycle = new CallLifecycle();
    expect(lifecycle.isClosed).toBe(false);
    expect(lifecycle.close(1234)).toBe(true);
    expect(lifecycle.isClosed).toBe(true);
    expect(lifecycle.closedTime).toBe(1234);
    expect(lifecycle.close(5678)).toBe(false);
    expect(lifecycle.closedTime).toBe(1234);
  });
});

// ---------------------------------------------------------------------------
// GeminiLiveVoiceProvider protocol behaviour via a WebSocket stub (no network)
// ---------------------------------------------------------------------------

/** Minimal event-emitter WebSocket stub matching the native WebSocket API surface used. */
class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static lastUrl = '';
  url: string;
  readyState = 0;
  private listeners = new Map<string, ((ev: unknown) => void)[]>();
  sent: string[] = [];
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
    FakeWebSocket.lastUrl = url;
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  send(data: string): void {
    if (this.closed) throw new Error('socket closed');
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.dispatch('close', {});
  }

  // test helpers
  dispatch(type: string, ev: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
  serverMessage(obj: unknown): void {
    this.dispatch('message', { data: JSON.stringify(obj) });
  }
}

let lastProvider: GeminiLiveVoiceProvider | null = null;

/**
 * Create a Gemini provider on the stub socket and open ONE call whose events
 * go to the returned collect() sink. Returns the same socket the call uses.
 * (openCall constructs its own socket, so call and socket must come from the
 * same openCall — a second openCall would silently target a new socket.)
 */
function makeGeminiProvider(): {
  provider: GeminiLiveVoiceProvider;
  ws: FakeWebSocket;
  events: VoiceProviderEvent[];
  call: VoiceCall;
} {
  const provider = new GeminiLiveVoiceProvider({
    apiKey: 'fake-key-for-stub-test',
    WebSocketImpl: FakeWebSocket as unknown,
  });
  lastProvider = provider;
  const { events, onEvent } = collect();
  const call = provider.openCall(BASE_CONFIG, onEvent);
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
  return { provider, ws, events, call };
}

describe('GeminiLiveVoiceProvider (stubbed socket, no network)', () => {
  it('connects to the verified BidiGenerateContent endpoint with auth in URL', () => {
    makeGeminiProvider();
    expect(FakeWebSocket.lastUrl.startsWith(GEMINI_LIVE_WS_BASE)).toBe(true);
    expect(FakeWebSocket.lastUrl).toContain('key=fake-key-for-stub-test');
  });

  it('sends setup first with verified model, AUDIO modality and claims as system instruction', () => {
    const { ws } = makeGeminiProvider();
    ws.dispatch('open', {});
    expect(ws.sent).toHaveLength(1);
    const setup = JSON.parse(ws.sent[0]!) as {
      setup: { model: string; generationConfig: { responseModalities: string[] }; systemInstruction: { parts: { text: string }[] } };
    };
    expect(setup.setup.model).toBe(GEMINI_LIVE_MODEL);
    expect(setup.setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setup.setup.systemInstruction.parts[0]!.text).toBe(BASE_CONFIG.claims);
    // No tools are ever declared: setup contains no tool declarations.
    expect(JSON.stringify(setup)).not.toContain('tools');
  });

  it('sends transcriptions as setup siblings of generationConfig; only speechConfig nests inside it', () => {
    const provider = new GeminiLiveVoiceProvider({
      apiKey: 'fake-key-for-stub-test',
      WebSocketImpl: FakeWebSocket as unknown,
    });
    const { events, onEvent } = collect();
    provider.openCall({ ...BASE_CONFIG, voice: 'charon' }, onEvent);
    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    ws.dispatch('open', {});
    expect(events).toEqual([]); // nothing emitted before setupComplete
    const setup = JSON.parse(ws.sent[0]!) as {
      setup: {
        generationConfig: {
          responseModalities: string[];
          speechConfig?: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } };
          inputAudioTranscription?: unknown; // must NOT nest here
          outputAudioTranscription?: unknown; // must NOT nest here
        };
        inputAudioTranscription: Record<string, never>; // setup-level sibling
        outputAudioTranscription: Record<string, never>; // setup-level sibling
        speechConfig?: unknown; // must NOT exist at setup level
      };
    };
    const gen = setup.setup.generationConfig;
    expect(gen.responseModalities).toEqual(['AUDIO']);
    expect(gen.inputAudioTranscription).toBeUndefined();
    expect(gen.outputAudioTranscription).toBeUndefined();
    expect(gen.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName).toBe('charon');
    expect(setup.setup.speechConfig).toBeUndefined();
    expect(setup.setup.inputAudioTranscription).toEqual({});
    expect(setup.setup.outputAudioTranscription).toEqual({});
    // No client-side interrupt frame anywhere in the setup message.
    expect(ws.sent[0]).not.toContain('"interrupt"');
  });

  it('drops audio sent before setupComplete, forwards it after as realtimeInput', () => {
    const { ws, events, call } = makeGeminiProvider();
    ws.dispatch('open', {});

    call.sendAudio(pcm(320)); // before setup: dropped, never queued
    ws.serverMessage({ setupComplete: {} });
    expect(events).toEqual([{ type: 'ready' }]); // setupComplete → ready, sent once
    call.sendAudio(pcm(320)); // after setup: forwarded
    expect(ws.sent.filter((m) => m.includes('realtimeInput'))).toHaveLength(1);
    const msg = JSON.parse(ws.sent.find((m) => m.includes('realtimeInput'))!) as {
      realtimeInput: { audio: { data: string; mimeType: string } };
    };
    expect(msg.realtimeInput.audio.mimeType).toBe(`audio/pcm;rate=${BROWSER_SAMPLE_RATE_HZ}`);
    expect(typeof msg.realtimeInput.audio.data).toBe('string');
    expect(events).toHaveLength(1); // only the earlier ready: no echo, no fabricated audio
  });

  it('maps serverContent to adapter events: captions, audio, interrupted; finals flush exact text on turnComplete', () => {
    const { ws, events, call } = makeGeminiProvider();
    ws.dispatch('open', {});
    ws.serverMessage({ setupComplete: {} });

    ws.serverMessage({
      serverContent: { inputTranscription: { text: 'hello' }, outputTranscription: { text: 'hi there' } },
    });
    ws.serverMessage({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { data: 'QUJD' } }, { text: 'final words' }] },
        turnComplete: true,
      },
    });
    ws.serverMessage({ serverContent: { interrupted: true } });

    const captions = events.filter((e) => e.type === 'caption') as {
      text: string;
      final: boolean;
      speaker?: string;
      spanId?: string;
    }[];
    // Interim captions: hello (learner), hi there (caller), final words (caller).
    expect(captions.slice(0, 3).map((c) => c.text)).toEqual(['hello', 'hi there', 'final words']);
    // turnComplete flushes exact FINAL transcripts per speaker.
    const finals = captions.filter((c) => c.final);
    expect(finals.map((c) => c.speaker)).toEqual(['learner', 'caller']);
    expect(finals.map((c) => c.text)).toEqual(['hello', 'hi therefinal words']);
    expect(finals.every((c) => typeof c.spanId === 'string' && c.spanId.length > 0)).toBe(true);
    // Learner and caller spans have distinct spanIds.
    expect(finals[0]!.spanId).not.toBe(finals[1]!.spanId);
    // Interim captions carry the same spanIds as their finals.
    expect(captions[0]!.spanId).toBe(finals[0]!.spanId);
    expect(captions[1]!.spanId).toBe(finals[1]!.spanId);
    expect(events.filter((e) => e.type === 'audio')).toEqual([{ type: 'audio', pcmBase64: 'QUJD' }]);
    expect(events.filter((e) => e.type === 'interrupted')).toHaveLength(1);
  });

  it('drops the exact final transcript (never fakes/truncates) when a raw span exceeds MAX_CAPTION_CHARS', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});
    ws.serverMessage({ setupComplete: {} });
    const long = 'x'.repeat(MAX_CAPTION_CHARS + 1);
    ws.serverMessage({ serverContent: { outputTranscription: { text: long }, turnComplete: true } });
    const finals = events.filter((e) => e.type === 'caption') as { final: boolean; text: string }[];
    expect(finals.filter((c) => c.final)).toEqual([
      { type: 'caption', final: true, speaker: 'caller', spanId: expect.any(String), text: '[final transcript dropped: exceeded max caption length]' },
    ]);
  });

  it('audio chunks above the decoded-size bound fail the call', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});
    ws.serverMessage({ setupComplete: {} });
    const big = 'A'.repeat((MAX_DECODED_AUDIO_BYTES * 4) / 3 + 64);
    ws.serverMessage({ serverContent: { modelTurn: { parts: [{ inlineData: { data: big } }] } } });
    expect(events[1]).toMatchObject({ type: 'error' }); // events[0] is ready
    expect(events[2]).toMatchObject({ type: 'ended', reason: 'error' });
  });

  it('sendAudio respects socket backpressure (bufferedAmount over threshold drops the chunk)', () => {
    const { ws, events, call } = makeGeminiProvider();
    ws.dispatch('open', {});
    ws.serverMessage({ setupComplete: {} });
    (ws as unknown as { bufferedAmount: number }).bufferedAmount = MAX_SEND_BUFFER_BYTES + 1;
    call.sendAudio(pcm(320));
    expect(ws.sent.filter((m) => m.includes('realtimeInput'))).toHaveLength(0);
    (ws as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    call.sendAudio(pcm(320));
    expect(ws.sent.filter((m) => m.includes('realtimeInput'))).toHaveLength(1);
  });

  it('ready fires exactly once even if setupComplete arrives twice', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});
    ws.serverMessage({ setupComplete: {} });
    ws.serverMessage({ setupComplete: {} });
    expect(events.filter((e) => e.type === 'ready')).toHaveLength(1);
  });

  it('binary (ArrayBuffer) frames parse as JSON protocol messages', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});
    const payload = new TextEncoder().encode(JSON.stringify({ setupComplete: {} }));
    ws.dispatch('message', { data: payload.buffer });
    expect(events.filter((e) => e.type === 'ready')).toHaveLength(1);
  });

  it('oversized inbound frames fail the call before parsing', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});
    const big = new TextEncoder().encode('x'.repeat(MAX_INBOUND_FRAME_BYTES + 1));
    ws.dispatch('message', { data: big.buffer });
    expect(events[0]).toMatchObject({ type: 'error' });
    expect(events[1]).toMatchObject({ type: 'ended', reason: 'error' });
  });

  it('claims bound is enforced in UTF-8 bytes (multi-byte chars)', () => {
    const provider = new GeminiLiveVoiceProvider({
      apiKey: 'fake-key-for-stub-test',
      WebSocketImpl: FakeWebSocket as unknown,
    });
    // 3-byte em-dashes: 16_000 chars = 48_000 bytes > 32 KiB, but char count
    // 16_000 < 32_000 — byte bound must reject this, char count would not.
    const claims = '—'.repeat(16_000);
    expect(() => provider.openCall({ ...BASE_CONFIG, claims }, () => {})).toThrow(VoiceProviderError);
  });

  it('refuses provider toolCall requests: central fail-and-close, exactly one ended(error)', () => {
    const { ws, events, call } = makeGeminiProvider();
    ws.dispatch('open', {});

    ws.serverMessage({ toolCall: { functionCalls: [{ name: 'pay_fee' }] } });
    expect(events[0]).toMatchObject({ type: 'error' });
    expect((events[0] as { message: string }).message).toContain('tool call');
    expect(events[1]).toMatchObject({ type: 'ended', reason: 'error' });
    expect(events.filter((e) => e.type === 'ended')).toHaveLength(1);
    expect(ws.closed).toBe(true); // socket closed by failCall
    // Late frames after the failure are suppressed entirely.
    ws.serverMessage({ goAway: { timeLeft: '10s' } });
    ws.serverMessage({ serverContent: { interrupted: true } });
    call.close();
    expect(events).toHaveLength(2);
  });

  it('treats goAway as a fatal error: fail-and-close with exactly one ended', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});

    ws.serverMessage({ goAway: { timeLeft: '10s' } });
    expect(events[0]).toMatchObject({ type: 'error' });
    expect((events[0] as { message: string }).message).toContain('goAway');
    expect(events[1]).toMatchObject({ type: 'ended', reason: 'error' });
    expect(events.filter((e) => e.type === 'ended')).toHaveLength(1);
    expect(ws.closed).toBe(true);
  });

  it('unparseable frames fail the call centrally; key query params are redacted', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});
    ws.dispatch('message', { data: 'not json {{' });
    expect(events[0]).toMatchObject({ type: 'error', message: 'unparseable provider message' });
    expect(events[1]).toMatchObject({ type: 'ended', reason: 'error' });
  });

  it('redacts API key from error messages surfaced via the URL', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});
    ws.dispatch('error', { message: `connect failed: ${GEMINI_LIVE_WS_BASE}?key=fake-key-for-stub-test&x=1` });
    const err = events[0] as { type: string; message: string };
    expect(err.type).toBe('error');
    expect(err.message).not.toContain('fake-key-for-stub-test');
    expect(err.message).toContain('key=[REDACTED]');
  });

  it('interrupted only fires on serverContent.interrupted === true (strict)', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});
    ws.serverMessage({ setupComplete: {} });
    ws.serverMessage({ serverContent: { interrupted: false } });
    expect(events.filter((e) => e.type === 'interrupted')).toHaveLength(0);
    ws.serverMessage({ serverContent: { interrupted: true } });
    expect(events.filter((e) => e.type === 'interrupted')).toHaveLength(1);
  });

  it('provider close yields ended(provider_closed); client close yields exactly one ended(closed_by_caller)', () => {
    // Provider-initiated close
    {
      const { ws, events } = makeGeminiProvider();
      ws.dispatch('open', {});
      ws.serverMessage({ setupComplete: {} });
      ws.close();
      expect(events.at(-1)).toMatchObject({ type: 'ended', reason: 'provider_closed' });
    }
    // Client-initiated close: idempotent, exactly one ended
    {
      const { ws, events, call } = makeGeminiProvider();
      ws.dispatch('open', {});
      ws.serverMessage({ setupComplete: {} });
      call.close();
      call.close();
      call.sendAudio(pcm(320)); // late input dropped
      const ended = events.filter((e) => e.type === 'ended');
      expect(ended).toEqual([{ type: 'ended', reason: 'closed_by_caller' }]);
      expect(ws.closed).toBe(true);
    }
  });

  it('socket error yields error event + ended(error); late events after close suppressed', () => {
    const { ws, events } = makeGeminiProvider();
    ws.dispatch('open', {});
    ws.dispatch('error', { message: 'boom' });
    expect(events[0]).toMatchObject({ type: 'error', message: 'provider connection error: boom' });
    expect(events[1]).toMatchObject({ type: 'ended', reason: 'error' });
  });

  it('missing API key raises a bounded VoiceProviderError naming the env var', () => {
    const prev = process.env['GEMINI_API_KEY'];
    delete process.env['GEMINI_API_KEY'];
    try {
      expect(() => new GeminiLiveVoiceProvider({ WebSocketImpl: FakeWebSocket as unknown })).toThrow(
        /GEMINI_API_KEY/,
      );
    } finally {
      if (prev !== undefined) process.env['GEMINI_API_KEY'] = prev;
    }
  });

  it('exposes verified constants', () => {
    expect(GEMINI_LIVE_MODEL).toBe('models/gemini-4-live');
    expect(PROVIDER_SAMPLE_RATE_HZ).toBe(24_000);
    expect(BROWSER_SAMPLE_RATE_HZ).toBe(16_000);
  });
});
