import { expect, test, type Page } from '@playwright/test';

/**
 * Scam Gym voice browser acceptance (ticket 04/05, independent lane).
 *
 * Drives the REAL app UI with the real browser (Chromium), observing the
 * network for /ws/voice activity. No hidden engine mutation: browser media
 * APIs are overridden via addInitScript ONLY to control the permission
 * prompt (denial / late grant) — never to fake mission data or server state.
 *
 * Covered by default (zero provider quota, no Gemini network use):
 *  1. Permission denial: getUserMedia rejects → user-safe retry copy,
 *     ZERO /ws/voice connections (hence zero provider starts), portal
 *     still usable.
 *  2. Hang up while permission is pending: the controller resources close
 *     immediately, a LATE grant has its tracks stopped, and no /ws/voice
 *     connection ever opens after the end.
 *
 * Opt-in only (LIVE_VOICE=1): real voice round-trip using Chromium's fake
 * microphone (--use-fake-device-for-media-stream). When not opted in this
 * test is skipped and records no claims. No invented Cloud Run proof: the
 * evidence doc records exactly what ran where.
 *
 * The voice panel is being mounted by the integration worker; until then
 * these tests fail with an explicit "voice panel not mounted" marker rather
 * than passing vacuously.
 */

const VOICE_WS_PATH = '/ws/voice';
const PANEL_BLOCKED = 'VOICE PANEL NOT MOUNTED: client/src/app.tsx does not render VoicePanel yet';

/** Track every WebSocket the page opens, with its URL. */
function observeWebSockets(page: Page): { urls: string[] } {
  const urls: string[] = [];
  page.on('websocket', (ws) => {
    urls.push(ws.url());
  });
  return { urls };
}

function voiceConnections(tracked: { urls: string[] }): string[] {
  return tracked.urls.filter((u) => u.includes(VOICE_WS_PATH));
}

/** True when the app renders the voice panel (Answer by voice control present). */
async function voicePanelPresent(page: Page): Promise<boolean> {
  // Either the ringing-state panel button or any panel status region.
  return (
    (await page.getByRole('button', { name: 'Answer by voice' }).isVisible().catch(() => false)) ||
    (await page.locator('section[aria-label="Voice panel"]').isVisible().catch(() => false))
  );
}

/** Start a mission and wait for the first call to ring. */
async function startMissionAndWaitForCall(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Scam Gym' })).toBeVisible();
  await page.getByRole('button', { name: /Start mission/i }).click();
  await expect(page.getByRole('heading', { name: 'Mission briefing' })).toBeVisible();
  // First call rings ~immediately (RING_TIMEOUT_MS 20s budget here).
  await expect(
    page
      .getByRole('button', { name: 'Answer call' })
      .or(page.locator('section[aria-label="Voice panel"]'))
      .first(),
  ).toBeVisible({ timeout: 25_000 });
}

// ---------------------------------------------------------------------------
// 1. Permission denial: user-safe retry, ZERO backend voice connections
// ---------------------------------------------------------------------------

test('denied microphone: Answer by voice shows user-safe retry and opens NO /ws/voice connection', async ({
  page,
}) => {
  // Deny mic BEFORE any app code runs (init script, not engine mutation —
  // it only overrides the permission surface, identical to a real denial).
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        ...navigator.mediaDevices,
        getUserMedia: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
      },
    });
  });

  const tracked = observeWebSockets(page);
  await startMissionAndWaitForCall(page);

  if (!(await voicePanelPresent(page))) {
    throw new Error(PANEL_BLOCKED);
  }

  await page.getByRole('button', { name: 'Answer by voice' }).click();

  // User-safe failure copy with an explicit retry control.
  await expect(page.getByRole('alert')).toContainText(/denied/i, { timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Retry voice' })).toBeVisible();

  // Zero voice sockets ⇒ zero provider starts (provider attach happens over
  // that socket only). Give any buggy late-connect a moment to show itself.
  await page.waitForTimeout(2_000);
  expect(voiceConnections(tracked), 'no /ws/voice connection may open after a mic denial').toEqual([]);

  // The mission portal remains usable: classification controls still render.
  await expect(page.getByRole('button', { name: /Likely (legitimate|scam)/i }).first()).toBeVisible();
});

// ---------------------------------------------------------------------------
// 2. Hang up while permission is pending: immediate close, late grant stopped
// ---------------------------------------------------------------------------

test('hang up during pending permission: resources end immediately, late grant tracks stopped, no WS after end', async ({
  page,
}) => {
  // Controllable permission: the panel's start() stays pending until the
  // test resolves the fake stream AFTER the user already hung up. The fake
  // track records stop() calls so we can assert the late grant is stopped.
  await page.addInitScript(() => {
    const win = window as unknown as {
      __lateMic?: { resolve: (stream: MediaStream) => void; stopped: () => number };
    };
    let stopCount = 0;
    const track = {
      kind: 'audio',
      enabled: true,
      stop() {
        stopCount += 1;
      },
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () =>
          new Promise<MediaStream>((resolve) => {
            win.__lateMic = {
              resolve: () => resolve({ getTracks: () => [track] } as unknown as MediaStream),
              stopped: () => stopCount,
            };
          }),
      },
    });
  });

  const tracked = observeWebSockets(page);
  await startMissionAndWaitForCall(page);

  if (!(await voicePanelPresent(page))) {
    throw new Error(PANEL_BLOCKED);
  }

  await page.getByRole('button', { name: 'Answer by voice' }).click();
  // Session is pending permission: hang up immediately (panel hang-up →
  // synchronous controller end → HTTP hang-up). The scheduler then advances
  // to the next call, which is TEXT-ONLY for ticket04, so the panel
  // unmounts — the observable guarantees are the stopped late grant and
  // the absent voice socket, asserted below.
  await page.getByRole('button', { name: 'Hang up' }).click();
  await page.waitForTimeout(1_000);

  // The LATE grant lands after the end. The controller must stop its tracks
  // at once and never open the voice socket.
  const late = await page.evaluate(() => {
    const w = window as unknown as { __lateMic?: { resolve: () => void; stopped: () => number } };
    return w.__lateMic ?? null;
  });
  expect(late, 'panel must still be awaiting the (controllable) permission promise').not.toBeNull();
  await page.evaluate(() => {
    const w = window as unknown as { __lateMic: { resolve: () => void; stopped: () => number } };
    w.__lateMic.resolve();
  });
  await expect
    .poll(async () => page.evaluate(() => {
      const w = window as unknown as { __lateMic: { stopped: () => number } };
      return w.__lateMic.stopped();
    }), { timeout: 5_000 })
    .toBeGreaterThanOrEqual(1);

  await page.waitForTimeout(2_000);
  expect(voiceConnections(tracked), 'no /ws/voice connection may open after end even on late grant').toEqual([]);

  // Global End exercise: the app's End button must run the synchronous
  // voice stop (stopRef) BEFORE the HTTP end — with the mission ending, no
  // voice socket may appear either.
  await page.getByRole('button', { name: 'End exercise and see results' }).click();
  await page.waitForTimeout(2_000);
  expect(voiceConnections(tracked), 'global End must not open any /ws/voice connection').toEqual([]);
});

// ---------------------------------------------------------------------------
// 3. Real voice in the browser (LIVE_VOICE=1 only — explicit opt-in)
// ---------------------------------------------------------------------------

test.describe('live voice round-trip', () => {
  test.skip(
    process.env.LIVE_VOICE !== '1',
    'opt-in only: set LIVE_VOICE=1 to run real browser voice (uses provider quota)',
  );

  test(
    'Answer by voice: real audio captured, real WS audio frames, exact non-empty captions, clean hang-up',
    {
      tag: '@live-voice',
    },
    async ({ page }) => {
      // The fake-mic launch args come from playwright.config.ts
      // (--use-fake-device-for-media-stream / --use-fake-ui-for-media-stream);
      // no permission stub needed here, only observation hooks below.

      // Observe real /ws/voice traffic at the socket layer. Both directions
      // are JSON { type: 'audio', data: <base64 PCM> } (client/src/
      // voice-controller.ts protocol): outbound mic audio sent up, inbound
      // provider audio received down. Observation only — nothing swallowed.
      await page.addInitScript(() => {
        const w = window as unknown as {
          __voiceWs?: { sentAudioFrames: () => number; receivedAudioFrames: () => number };
        };
        let sentAudio = 0;
        let receivedAudio = 0;
        const NativeSocket = window.WebSocket;
        interface ObservedInstance extends WebSocket {
          __observed?: boolean;
        }
        class ObservedSocket extends NativeSocket {
          constructor(...args: ConstructorParameters<typeof WebSocket>) {
            super(...args);
            const self = this as ObservedInstance;
            const url = String(args[0] ?? '');
            if (!url.includes('/ws/voice')) return;
            this.addEventListener('message', (ev: MessageEvent) => {
              try {
                const msg = JSON.parse(String(ev.data)) as { type?: string; data?: string };
                if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 8) {
                  receivedAudio += 1;
                }
              } catch {
                /* non-JSON frames are fine */
              }
            });
            const origSend = this.send.bind(this);
            this.send = (data: string | ArrayBufferLike | Blob | ArrayBufferView) => {
              if (typeof data === 'string') {
                try {
                  const msg = JSON.parse(data) as { type?: string; data?: string };
                  if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 8) {
                    sentAudio += 1;
                  }
                } catch {
                  /* ignore */
                }
              }
              return origSend(data);
            };
            void self;
          }
        }
        window.WebSocket = ObservedSocket as unknown as typeof WebSocket;
        w.__voiceWs = { sentAudioFrames: () => sentAudio, receivedAudioFrames: () => receivedAudio };
      });

      // Spy the REAL AudioBufferSourceNode.start: wrap it preserving the
      // original so we count genuinely scheduled playback of buffers with
      // positive duration (i.e. the browser actually played caller audio).
      await page.addInitScript(() => {
        const w = window as unknown as { __audioStarts?: () => number };
        let starts = 0;
        const origStart = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function patchedStart(
          this: AudioBufferSourceNode,
          ...args: Parameters<typeof AudioBufferSourceNode.prototype.start>
        ) {
          if (this.buffer && this.buffer.duration > 0) starts += 1;
          return origStart.apply(this, args);
        };
        w.__audioStarts = () => starts;
      });

      // Spy the REAL getUserMedia grant: wrap it preserving the original and
      // track every returned audio MediaStreamTrack so the test can assert
      // the capture actually ENDS at teardown (stopped tracks leave the
      // live count; a leaked capture would keep it above zero).
      await page.addInitScript(() => {
        const w = window as unknown as { __liveTracks?: () => number };
        const tracks: Array<{ stopped: boolean }> = [];
        const md = navigator.mediaDevices;
        if (!md?.getUserMedia) return;
        const origGetUserMedia = md.getUserMedia.bind(md);
        Object.defineProperty(md, 'getUserMedia', {
          configurable: true,
          value: async (constraints?: MediaStreamConstraints) => {
            const stream = await origGetUserMedia(constraints);
            for (const track of stream.getAudioTracks()) {
              const entry = { stopped: false };
              tracks.push(entry);
              const origStop = track.stop.bind(track);
              track.stop = () => {
                entry.stopped = true;
                origStop();
              };
            }
            return stream;
          },
        });
        w.__liveTracks = () => tracks.filter((t) => !t.stopped).length;
      });

      const tracked = observeWebSockets(page);
      await startMissionAndWaitForCall(page);

      if (!(await voicePanelPresent(page))) {
        throw new Error(PANEL_BLOCKED);
      }

      await page.getByRole('button', { name: 'Answer by voice' }).click();
      const status = page.getByRole('status');
      await expect(status).toContainText(/Voice active/i, { timeout: 30_000 });

      // A voice socket must exist and BOTH directions must carry real audio:
      // mic audio sent up and provider audio received down (observed at the
      // socket layer, above).
      expect(voiceConnections(tracked).length).toBeGreaterThanOrEqual(1);
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const w = window as unknown as {
                __voiceWs?: { sentAudioFrames: () => number; receivedAudioFrames: () => number };
              };
              return w.__voiceWs?.sentAudioFrames() ?? 0;
            }),
          { timeout: 15_000 },
        )
        .toBeGreaterThanOrEqual(1);
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const w = window as unknown as {
                __voiceWs?: { sentAudioFrames: () => number; receivedAudioFrames: () => number };
              };
              return w.__voiceWs?.receivedAudioFrames() ?? 0;
            }),
          { timeout: 15_000 },
        )
        .toBeGreaterThanOrEqual(1);

      // REAL audio playback: at least one positive-duration buffer must have
      // been scheduled on the real AudioBufferSourceNode (>0, no fakes).
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const w = window as unknown as { __audioStarts?: () => number };
              return w.__audioStarts?.() ?? 0;
            }),
          { timeout: 15_000 },
        )
        .toBeGreaterThanOrEqual(1);

      // Mute / interrupt / hang-up controls reachable by keyboard labels.
      await expect(page.getByRole('button', { name: /Mute microphone|Unmute microphone/ })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Interrupt caller audio' })).toBeVisible();

      // Captions are MANDATORY: exact, non-empty text actually received
      // (visible in the live captions region — not an optional branch).
      const captions = page.getByTestId('voice-captions');
      await expect(captions).toBeVisible();
      await expect
        .poll(async () => captions.locator('li').count(), {
          timeout: 30_000,
          message: 'provider must produce at least one caption',
        })
        .toBeGreaterThanOrEqual(1);
      const texts = await captions.locator('[data-testid="caption-text"]').allTextContents();
      expect(texts.length, 'captions rendered').toBeGreaterThanOrEqual(1);
      for (const t of texts) {
        expect(t.trim().length, `caption text must be non-empty (got ${JSON.stringify(t)})`).toBeGreaterThan(0);
      }
      const turnKeys = await captions.locator('li[data-span-id]').evaluateAll(lines =>
        lines.map(line => `${line.getAttribute('data-span-id')}:${line.querySelector('[data-testid="caption-speaker"]')?.textContent}`));
      expect(turnKeys.length, 'real captions have provider turn identities').toBeGreaterThan(0);
      expect(new Set(turnKeys).size, 'one flowing caption line per speaker turn').toBe(turnKeys.length);
      await expect(captions).not.toContainText('(interim)');
      // Record the exact observed caption text in the report for evidence.
      console.log('[live-voice] exact captions:', JSON.stringify(texts));

      // Hang up. The scheduler advances to the next (text-only) call, so the
      // voice panel UNMOUNTS — the correct post-hang-up guarantees are that
      // the portal is usable, the capture tracks end, and NO new audio
      // buffers are scheduled after the exact teardown point.
      //
      // Baseline race: streaming continues until the click actually fires,
      // so a baseline read BEFORE the awaited click undercounts (observed
      // 10 vs 16 live). Instead, capture the start count AT the synchronous
      // hang-up dispatch: a window-level bubble listener records
      // __audioStarts when the click event reaches the hang-up button — the
      // same point the React handler runs controller.end synchronously.
      await page.evaluate(() => {
        const w = window as unknown as { __audioStartsAtHangup?: number; __audioStarts?: () => number };
        window.addEventListener(
          'click',
          (ev) => {
            if (!(ev.target instanceof Element)) return;
            if (ev.target.closest('button[aria-label="Hang up call"]')) {
              w.__audioStartsAtHangup = w.__audioStarts?.() ?? -1;
            }
          },
          { once: true, capture: false },
        );
      });
      // Use the panel's own hang-up button (aria-label 'Hang up call'): it
      // runs the SYNCHRONOUS controller end before the HTTP action, which is
      // exactly the stop path under test. (The app's plain 'Hang up' text
      // button is ambiguous with this one in strict mode.)
      await page.getByRole('button', { name: 'Hang up call' }).click();
      const audioStartsAtHangup = await page.evaluate(() => {
        const w = window as unknown as { __audioStartsAtHangup?: number };
        return w.__audioStartsAtHangup ?? -1;
      });
      expect(audioStartsAtHangup, 'teardown-point audio baseline must have been captured').toBeGreaterThan(0);

      // Portal remains usable (classification controls of the next text call).
      await expect(page.getByRole('button', { name: /Likely (legitimate|scam)/i }).first()).toBeVisible({
        timeout: 15_000,
      });

      // The REAL capture must actually end: every live MediaStreamTrack is
      // stopped after teardown (spied at the grant site — not the vacuous
      // enumerateDevices check, which is static regardless of capture).
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const w = window as unknown as { __liveTracks?: () => number };
              return w.__liveTracks?.() ?? -1;
            }),
          { timeout: 5_000 },
        )
        .toBe(0);
      await page.waitForTimeout(2_000);
      const audioStartsAfter = await page.evaluate(() => {
        const w = window as unknown as { __audioStarts?: () => number };
        return w.__audioStarts?.() ?? 0;
      });
      expect(
        audioStartsAfter,
        `no new audio buffers may be scheduled after the hang-up teardown point (baseline ${audioStartsAtHangup})`,
      ).toBe(audioStartsAtHangup);
      expect(voiceConnections(tracked).length, 'no NEW voice socket after hang-up').toBeLessThanOrEqual(1);
    },
  );
});
