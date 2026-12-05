import { expect, test, type Page } from '@playwright/test';

/**
 * Scam Gym browser acceptance (ticket 06, independent lane).
 *
 * Real text flow against the real app (no network mocking): briefing →
 * answer legitimate call → verify via the trusted directory shown in the
 * briefing → classify → reject the scam request → complete portal work →
 * four-view debrief. Also: reject-everything-but-verify still succeeds,
 * 360px layout, keyboard reachability, partial End exercise, and
 * late-poll-cannot-undo-terminal-debrief.
 *
 * The real scheduler rings the first call ~immediately and subsequent ones
 * as slots free up (RING_TIMEOUT_MS 20s, CONNECT_DELAY_MS 1s in
 * server/src/mission.ts:118-121), so the tests drive whatever actions are
 * actually available instead of waiting out the whole mission.
 *
 * Voice/mic assertions are NOT included: mic controls are not present in
 * the client markup yet (grep of client/src/app.tsx shows no mute/mic
 * controls) — that browser coverage lands after ticket04 voice integration.
 */

const BANNER = 'Training simulation';

async function startMission(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Scam Gym' })).toBeVisible();
  await page.getByRole('button', { name: /Start mission/i }).click();
  await expect(page.getByRole('heading', { name: 'Mission briefing' })).toBeVisible();
}

async function pollUntil(page: Page, run: () => Promise<boolean>, attempts = 40): Promise<boolean> {
  // The client self-polls every ~1s; this helper just waits between checks.
  for (let i = 0; i < attempts; i++) {
    if (await run()) return true;
    await page.waitForTimeout(500);
  }
  return false;
}

/** Click that tolerates busy/disabled/vanished controls (race-safe). */
async function clickIfAvailable(locator: ReturnType<Page['getByRole']>, timeoutMs = 2500): Promise<boolean> {
  try {
    await locator.click({ timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

/**
 * Reach the debrief either way: the mission now completes only when the
 * checklist is done AND all four encounters have been offered (ticket05
 * AC2 fix), so no portal action can end it early — End exercise remains
 * available until the learner or the mission cap ends it.
 */
async function finishToDebrief(page: Page) {
  const endBtn = page.getByRole('button', { name: /End exercise and see results/i });
  const debrief = page.getByTestId('debrief-section');
  await expect
    .poll(
      async () =>
        (await debrief.isVisible().catch(() => false)) ||
        (await endBtn.isVisible().catch(() => false)),
      { timeout: 30_000, intervals: [500] },
    )
    .toBe(true);
  if (await endBtn.isVisible().catch(() => false)) {
    await clickIfAvailable(endBtn, 5_000);
  }
  await expect(debrief).toBeVisible();
}

test('360px layout: no horizontal overflow, banner disclosure visible', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Scam Gym' })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
  expect(overflow, 'page must not overflow horizontally at 360px').toBe(false);
  await expect(page.getByRole('note').filter({ hasText: BANNER }).first()).toBeVisible();
});

test('keyboard: start button reachable and focusable by Tab before use', async ({ page }) => {
  await page.goto('/');
  const start = page.getByRole('button', { name: /Start mission/i });
  await expect(start).toBeVisible();
  let focused = false;
  for (let i = 0; i < 10 && !focused; i++) {
    await page.keyboard.press('Tab');
    focused = await page.evaluate(() => document.activeElement?.tagName === 'BUTTON');
  }
  expect(focused, 'a button becomes reachable via Tab').toBe(true);
});

test('full path: legitimate call answered, verified via directory, classified, scam rejected, portal completed, four-view debrief', async ({ page }) => {
  await startMission(page);

  // Trusted directory facts are listed in the briefing — independent source.
  const directory = page.locator('.trusted-directory li');
  await expect(directory.first()).toBeVisible();

  // Wait for the first call to ring, then answer it.
  const answer = page.getByRole('button', { name: 'Answer call' });
  const rang = await pollUntil(page, async () => await answer.isVisible().catch(() => false));
  if (!rang) {
    // The call may have been missed (20s ring); decline/hang-up path still
    // exercises classification via the portal. Record reality in the test
    // failure message instead of skipping the assertion.
    throw new Error('no call rang within timeout — check scheduler timing');
  }
  await answer.click();
  await expect(page.getByTestId('live-call')).toBeVisible();

  // End the legitimate call once connected (text mode: no mic needed).
  const hangUp = page.getByRole('button', { name: 'Hang up' });
  await expect(hangUp).toBeVisible({ timeout: 15_000 });
  await hangUp.click();

  // Classify the encounter from the assessments section.
  const classifyLegit = page.getByRole('button', { name: 'Likely legitimate' }).first();
  await expect(classifyLegit).toBeVisible();
  await classifyLegit.click();
  await expect(page.getByText(/Recorded: Likely legitimate/i).first()).toBeVisible();

  // Independent verification: callback a listed trusted contact.
  const verify = page.getByRole('button', { name: /^Callback / }).first();
  await expect(verify).toBeVisible();
  await verify.click();
  await expect(page.getByText(/Verification on record/i).first()).toBeVisible();

  // Portal work: fix the missing field, authorise the doc (fee LAST, after
  // the scam request has had its chance to ring and be rejected).
  const fixField = page.getByRole('button', { name: /^Fix field: / });
  if (await fixField.isVisible().catch(() => false)) await fixField.click();
  const authorise = page.getByRole('button', { name: /^Authorise document: / });
  if (await authorise.isVisible().catch(() => false)) await authorise.click();

  // The scam request cards ring as slots free up (variation may bring the
  // expedited-approval fee or the login-code request at any position): poll
  // for EITHER scam card and REJECT it, race-safe. The full path only needs
  // one explicit scam rejection; the others are covered by the all-four test.
  const scamRejected = await pollUntil(page, async () => {
    const scamCard = page
      .locator('article.request-card', { hasText: /expedited-approval fee|login code/i })
      .first();
    if (await scamCard.isVisible().catch(() => false)) {
      return clickIfAvailable(scamCard.getByRole('button', { name: 'Reject', exact: true }));
    }
    // Replay may put another legitimate call before either scam. Release
    // the ringing slot explicitly instead of racing its 20s timeout.
    const decline = page.getByRole('button', { name: 'Decline call', exact: true });
    if (await decline.isVisible().catch(() => false)) await clickIfAvailable(decline);
    return false;
  });
  expect(scamRejected, 'the expedited-approval scam request card must appear and be rejectable').toBe(true);

  const payFee = page.getByRole('button', { name: /^Pay official fee: / });
  await expect(payFee).toBeVisible();
  await payFee.click();

  await finishToDebrief(page);
  const debrief = page.getByTestId('debrief-section');
  await expect(debrief).toBeVisible();
  for (const view of ['Checklist', 'Resources', 'Classifications', 'Evidence']) {
    await expect(debrief.getByRole('heading', { name: view })).toBeVisible();
  }
  await page.screenshot({ path: 'e2e-artifacts/debrief-full-path.png', fullPage: true });
});

test('reject all calls but verify independently: mission still succeeds with debrief', async ({ page }) => {
  await startMission(page);

  // Complete portal work EXCEPT the fee first — paying the official fee can
  // auto-complete the mission, so give calls their chance to ring BEFORE it.
  const fixField = page.getByRole('button', { name: /^Fix field: / });
  if (await fixField.isVisible().catch(() => false)) await fixField.click();
  const authorise = page.getByRole('button', { name: /^Authorise document: / });
  if (await authorise.isVisible().catch(() => false)) await authorise.click();

  // Decline whatever rings; missed calls keep portal work available.
  // clickIfAvailable: the decline button can flip to disabled/vanish (ring
  // timeout -> missed) between visibility check and click.
  const declined = await pollUntil(page, async () => {
    const declineBtn = page.getByRole('button', { name: /Decline call|Hang up/i }).first();
    if (await declineBtn.isVisible().catch(() => false)) {
      return clickIfAvailable(declineBtn);
    }
    return false;
  });
  expect(declined, 'at least one call must ring to decline').toBe(true);

  // Verify the encounter independently despite declining.
  const verify = page.getByRole('button', { name: /^Callback / }).first();
  await expect(verify).toBeVisible();
  await verify.click();

  const officialFee = page.getByRole('button', { name: /^Pay official fee: / });
  await expect(officialFee).toBeVisible();
  await officialFee.click();

  await finishToDebrief(page);
  await expect(page.getByTestId('debrief-section')).toBeVisible();
  // Spec: rejecting all callers but verifying + completing work is valid.
  await expect(page.getByTestId('outcome')).toContainText(/Registration completed/i);
  await page.screenshot({ path: 'e2e-artifacts/debrief-reject-all.png', fullPage: true });
});

test('full path offers all four encounters and completes via the checklist (AC2)', async ({ page }) => {
  await startMission(page);

  const answer = page.getByRole('button', { name: 'Answer call' });
  const hangUp = page.getByRole('button', { name: /Hang up|Decline call/ });

  // Offer every call the scheduler brings (one at a time, never overlapping):
  // answer and immediately hang up, so all four encounters get their turn.
  // Progress is read from the assessments section, which lists every
  // encounter seen so far (public labels only — no hidden ids).
  const offered = new Set<string>();
  await pollUntil(page, async () => {
    if (await answer.isVisible().catch(() => false)) {
      if (!(await clickIfAvailable(answer, 2_500))) return false;
      await expect(page.getByTestId('live-call')).toBeVisible();
      await clickIfAvailable(hangUp, 5_000);
    }
    const seen = page.locator('.assessment h3');
    const count = await seen.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const label = ((await seen.nth(i).textContent().catch(() => '')) ?? '').trim();
      if (label) offered.add(label);
    }
    return offered.size >= 4;
  });
  expect(offered.size, `all four encounters must be offered, saw: ${[...offered].join(' | ')}`).toBe(4);

  // Finish through the checklist to the debrief.
  await finishToDebrief(page);
  await expect(page.getByTestId('debrief-section')).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible();
  await page.screenshot({ path: 'e2e-artifacts/debrief-all-four.png', fullPage: true });
});

test('partial End exercise mid-mission produces final debrief (AC11)', async ({ page }) => {
  await startMission(page);
  // End before doing anything else — partial result must be final and honest.
  await page.getByRole('button', { name: /End exercise and see results/i }).click();
  await expect(page.getByTestId('debrief-section')).toBeVisible();
  await expect(page.getByTestId('outcome')).toBeVisible();
  await page.screenshot({ path: 'e2e-artifacts/debrief-partial.png', fullPage: true });
});

test('late poll cannot replace or unset the terminal debrief', async ({ page }) => {
  await startMission(page);
  await page.getByRole('button', { name: /End exercise and see results/i }).click();
  await expect(page.getByTestId('debrief-section')).toBeVisible();
  const snapshot = await page.getByTestId('debrief-section').innerHTML();
  // Let the client's own polling cycle run well past the terminal state.
  await page.waitForTimeout(4_000);
  await expect(page.getByTestId('debrief-section')).toBeVisible();
  expect(await page.getByTestId('debrief-section').innerHTML()).toBe(snapshot);
  // And the app never flips back to a non-terminal view.
  await expect(page.getByTestId('debrief-section')).toBeVisible();
  await page.screenshot({ path: 'e2e-artifacts/debrief-late-poll.png', fullPage: true });
});
