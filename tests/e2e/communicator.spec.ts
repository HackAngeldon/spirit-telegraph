import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { blur, key, openApp, press } from './helpers.ts';

test('1. first run: onboarding can be skipped to the telegraph', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Give the living a voice' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(page.getByRole('region', { name: 'Telegram' })).toBeVisible();
});

test('2. type HI, then SPEAK files it in history', async ({ page }) => {
  await openApp(page);
  await key(page, '....'); // H
  await key(page, '..'); // I
  await expect(page.getByRole('region', { name: 'Telegram' })).toContainText('HI');
  await key(page, '.-.-.'); // AR = SPEAK
  const sent = page.getByRole('region', { name: 'Sent' });
  await expect(sent).toContainText('HI');
});

test('3. caregiver asks a yes/no question; one dot answers yes', async ({ page }) => {
  await openApp(page);
  await page.getByLabel('Type the question').fill('Are you cold?');
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByText('Heard:')).toBeVisible();
  await page.getByRole('button', { name: 'Yes/No question' }).click();
  await blur(page);
  await key(page, '.');
  await expect(page.getByRole('region', { name: 'Sent' })).toContainText('Yes');
});

test('4. SOS works while input is paused, and "I\'m here" ends the alarm', async ({ page }) => {
  await openApp(page);
  await press(page, 3300); // hold to pause
  await expect(page.getByText('Paused: hold 3 s to resume')).toBeVisible();
  await key(page, '...---...');
  const alarm = page.getByRole('alertdialog', { name: 'SOS' });
  await expect(alarm).toBeVisible();
  await alarm.getByRole('button', { name: 'I’m here' }).click();
  await expect(alarm).toBeHidden();
});

test('5. offline: typing and speaking still work; AI shows as unavailable', async ({
  page,
  context,
}) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Turn AI suggestions on…' }).click();
  await page.getByRole('button', { name: 'Yes, turn on' }).click();
  await page.getByRole('button', { name: 'Telegraph' }).click();
  await context.setOffline(true);
  await expect(page.getByText('AI unavailable offline')).toBeVisible();
  await blur(page);
  await key(page, '.'); // E
  await key(page, '.-.-.'); // SPEAK
  await expect(page.getByRole('region', { name: 'Sent' })).toContainText('E');
  await context.setOffline(false);
});

for (const theme of ['seance', 'contrast-dark', 'contrast-light'] as const) {
  test(`6. no serious accessibility problems in the ${theme} theme`, async ({ page }) => {
    await openApp(page);
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await key(page, '....'); // put something on the telegram
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(
      serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    ).toEqual([]);
  });
}
