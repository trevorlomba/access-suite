import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, prepare, test } from './fixtures';

const PAGE = 'music-writer/';
const cell = (page: Page, name: RegExp) => page.getByRole('button', { name });
const savedNotes = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('access-suite:music-writer:song') ?? '{"notes":[]}').notes);

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) }));
}

test.describe('Music Writer', () => {
  test('keyboard only: arrow to a cell and write a note', async ({ page }) => {
    await prepare(page);
    await page.goto(PAGE);
    await page.locator('[data-cell][tabindex="0"]').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect.poll(() => savedNotes(page)).toEqual([{ pitch: 71, start: 1, length: 2 }]);
  });

  test('two-switch step scanning writes a note in the C4 row', async ({ page }) => {
    await prepare(page, { inputMode: 'scan-step', scanSpeak: false });
    await page.goto(PAGE);
    const row = page.getByRole('row', { name: 'C 4' });
    for (let i = 0; i < 30 && !(await row.getAttribute('class'))?.includes('scan-highlight'); i++) {
      await page.keyboard.press('Space');
    }
    await expect(row).toHaveClass(/scan-highlight/);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect.poll(() => savedNotes(page)).toEqual([{ pitch: 60, start: 0, length: 2 }]);
  });

  test('dwell writes a note and does not repeat while the pointer stays', async ({ page }) => {
    await prepare(page, { inputMode: 'dwell', dwellMs: 500 });
    await page.goto(PAGE);
    await cell(page, /^E 4, bar 1, beat 1: empty$/).hover();
    await page.waitForTimeout(1400);
    await expect.poll(() => savedNotes(page)).toEqual([{ pitch: 64, start: 0, length: 2 }]);
  });

  test('the page may not connect anywhere, not even the AI providers', async ({ page, cspViolations }) => {
    await prepare(page);
    await page.goto(PAGE);
    const attempt = (url: string) =>
      page.evaluate((u) => fetch(u, { method: 'POST' }).then(() => 'ok', () => 'blocked'), url);
    expect(await attempt('https://api.anthropic.com/v1/messages')).toBe('blocked');
    expect(await attempt('https://example.com/steal')).toBe('blocked');
    await expect.poll(() => cspViolations.length).toBeGreaterThan(0);
    cspViolations.length = 0; // expected: that was the point
  });

  const STATES: { name: string; settings?: Record<string, unknown>; act?: (page: Page) => Promise<void> }[] = [
    { name: 'empty roll' },
    { name: 'high contrast', settings: { highContrast: true } },
    {
      name: 'notes written',
      act: async (page) => {
        await cell(page, /^C 4, bar 1, beat 1: empty$/).click();
        await cell(page, /^G 4, bar 1, beat 3: empty$/).click();
      },
    },
    {
      name: 'chord dialog',
      act: async (page) => {
        await page.getByRole('button', { name: '♫ Chords' }).click();
        await page.getByRole('button', { name: /^Chord type:/ }).click();
      },
    },
    { name: 'key dialog', act: async (page) => page.getByRole('button', { name: /^Key:/ }).click() },
  ];

  for (const state of STATES) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`axe: ${state.name} (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await prepare(page, state.settings);
        await page.goto(PAGE);
        await state.act?.(page);
        expect(await seriousViolations(page)).toEqual([]);
      });
    }
  }

  test('no horizontal scrolling at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await prepare(page);
    await page.goto(PAGE);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
