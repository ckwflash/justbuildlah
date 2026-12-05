import { expect, test } from '@playwright/test';

test('gameplay stays in one page viewport and panels remain keyboard reachable', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play-button').click();
  await expect(page.getByRole('heading', { name: 'Mission briefing' })).toBeVisible();
  for (const [width, height] of [[1440, 900], [360, 800], [640, 360], [360, 360]]) {
    await page.setViewportSize({ width, height });
    const bounds = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth - innerWidth,
      y: document.documentElement.scrollHeight - innerHeight,
    }));
    expect(bounds.x, `horizontal overflow at ${width}x${height}`).toBeLessThanOrEqual(1);
    expect(bounds.y, `page scroll at ${width}x${height}`).toBeLessThanOrEqual(1);
    for (const label of ['briefing', 'incoming', 'portal']) {
      const panel = page.locator(`section[aria-labelledby="${label}"]`);
      await panel.focus();
      await expect(panel).toBeFocused();
      const box = await panel.boundingBox();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(height + 1);
    }
  }
  await expect(page.getByTestId('call-workspace-context')).toBeVisible();
  await page.screenshot({ path: '/tmp/scam-gym-viewport-360.png' });
});
