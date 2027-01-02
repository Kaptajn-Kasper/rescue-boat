import { Locator, Page, expect, test } from '@playwright/test';

/** What people need to play is on the screen, whatever its size, and the keyboard keeps its place. */
const sizes = {
  'a small phone': { width: 360, height: 640 },
  'a phone on its side': { width: 844, height: 390 },
  'a computer': { width: 1440, height: 900 },
};

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const sea = (page: Page) => page.getByRole('group', { name: 'Havet' });
const sidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

async function expectInView(page: Page, ...names: string[]): Promise<void> {
  for (const name of names) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  expect(await sidewaysScroll(page)).toBe(0);
}

for (const [name, viewport] of Object.entries(sizes)) {
  test.describe(name, () => {
    test.use({ viewport });

    test('has the buttons in view when playing alone', async ({ page }) => {
      await page.goto('/');
      await expectInView(page, 'Sejl ud', 'Fortryd', 'Ryd');
      expect((await sea(page).boundingBox())!.width).toBeGreaterThanOrEqual(320);

      await button(page, 'Frisk').click();
      await sea(page).getByRole('button').first().click();
      await expectInView(page, 'Sejl ud', 'Fortryd', 'Ryd', 'Nyt hav');

      // One button does it all, and keeps the focus
      await button(page, 'Sejl ud').focus();
      await page.keyboard.press('Enter');
      await expect(button(page, 'Spring frem')).toBeFocused();
      await expectInView(page, 'Spring frem');
      await page.keyboard.press('Enter');
      await expect(button(page, 'Forbedr min rute')).toBeFocused();
      await expectInView(page, 'Forbedr min rute', 'Vis computerens rute');
      // The result comes before the buttons, and is in view without scrolling
      const result = page.getByRole('heading', { level: 2 });
      await expect(result).toBeInViewport({ ratio: 1 });
      const top = async (part: Locator) => (await part.boundingBox())!.y;
      expect(await top(result)).toBeLessThan(await top(button(page, 'Forbedr min rute')));
      await page.keyboard.press('Enter');
      await expect(button(page, 'Sejl ud')).toBeFocused();

      // Nothing left to undo
      await button(page, 'Fortryd').focus();
      await page.keyboard.press('Enter');
      await expect(button(page, 'Fortryd')).toBeDisabled();
      await expect(sea(page)).toBeFocused();
    });

    test('has the clock and the buttons in view in a battle', async ({ page }) => {
      await page.goto('/battle');
      await page.getByLabel('Dit navn').fill('Anna');
      await button(page, 'Lav en kamp').click();
      await button(page, 'Start uret').focus();
      await page.keyboard.press('Enter');
      await expect(sea(page)).toBeFocused();
      await sea(page).getByRole('button', { name: /^(?!.*for langt væk)/ }).first().click();
      await expectInView(page, 'Færdig', 'Fortryd', 'Ryd');
      await expect(page.getByRole('timer')).toBeInViewport({ ratio: 1 });

      await button(page, 'Færdig').focus();
      await page.keyboard.press('Enter');
      const heading = page.getByRole('heading', { name: 'Nu mangler du bare en modstander' });
      await expect(heading).toBeFocused();
      await expect(heading).toBeInViewport({ ratio: 1 });
      expect(await sidewaysScroll(page)).toBe(0);
    });
  });
}

test('the sea uses the height of a computer window, and grows when zooming in', async ({ page }) => {
  const width = async (viewport: { width: number; height: number }) => {
    await page.setViewportSize(viewport);
    const box = (await sea(page).boundingBox())!;
    expect(box.height / box.width).toBeCloseTo(1.16, 1); // No empty edges
    expect(await sidewaysScroll(page)).toBe(0);
    return box.width;
  };
  await page.goto('/');
  const normal = await width({ width: 1440, height: 900 });
  expect(normal * 1.16).toBeGreaterThan(850);
  expect(normal * 1.16).toBeLessThan(900);
  // Zooming to 150% makes the window this many CSS pixels
  expect(1.5 * (await width({ width: 960, height: 600 }))).toBeGreaterThan(normal);
});
