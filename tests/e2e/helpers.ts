import { expect, type Page } from '@playwright/test';

const DOT_MS = 90;
const DASH_MS = 520;
const GAP_MS = 140;
const LETTER_PAUSE_MS = 1400;

/** Presses the Space switch for `ms` milliseconds. */
export async function press(page: Page, ms: number): Promise<void> {
  await page.keyboard.down(' ');
  await page.waitForTimeout(ms);
  await page.keyboard.up(' ');
}

/** Keys a dot/dash pattern, then waits long enough for the letter to commit. */
export async function key(page: Page, pattern: string): Promise<void> {
  for (const [i, s] of [...pattern].entries()) {
    await press(page, s === '.' ? DOT_MS : DASH_MS);
    if (i < pattern.length - 1) await page.waitForTimeout(GAP_MS);
  }
  await page.waitForTimeout(LETTER_PAUSE_MS);
}

/** Opens the app fresh and skips first-run setup. */
export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(page.getByRole('region', { name: 'Telegram' })).toBeVisible();
  await blur(page);
}

/** Moves focus off any button, so the Space switch can't activate it. */
export async function blur(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}
