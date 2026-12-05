import { expect, test } from '@playwright/test';

test('Tutorial guides the real mission and hands off without restarting it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('play-button')).toBeVisible();
  const tutorial = page.getByTestId('tutorial-button');
  await tutorial.focus();
  await page.keyboard.press('Enter');
  const guide = page.getByTestId('tutorial-guide');
  await expect(guide).toBeVisible();
  await expect(page.locator('#briefing')).toHaveClass(/tutorial-highlight/);
  await expect(guide).toContainText('legitimate callers and scammers');
  const missionId = await page.locator('#briefing').innerText();
  for (let step = 0; step < 8; step++) {
    const next = guide.getByRole('button', { name: /Next/i });
    if (!(await next.count())) break;
    await next.click();
  }
  await guide.getByRole('button', { name: 'Continue playing', exact: true }).click();
  await expect(guide).toHaveCount(0);
  await expect(page.locator('.tutorial-highlight')).toHaveCount(0);
  await expect(page.locator('#briefing')).toHaveText(missionId);
  await page.getByRole('button', { name: /End exercise and see results/i }).click();
  await expect(page.getByTestId('debrief-section')).toBeVisible();
});
