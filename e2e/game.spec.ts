import { expect, Page, test as base } from '@playwright/test';

/**
 * Plays the game the way a person does: only visible text and roles, no knowledge of
 * components or services, so refactoring the code should not require changes here.
 * The date is fixed, as every day has its own sea.
 */
const test = base.extend<{ app: void }>({
  app: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (e) => problems.push(e.message));
      // Everything is self-hosted, the font included
      page.on('request', (r) => {
        const url = new URL(r.url());
        if (url.protocol.startsWith('http') && url.origin !== new URL(baseURL!).origin) problems.push(r.url());
      });
      await page.clock.install({ time: new Date(2027, 0, 5, 12) });
      await page.goto('/');
      await use();
      expect(problems, 'uncaught errors and requests to other sites').toEqual([]);
    },
    { auto: true },
  ],
});

// The computer's route that day, which rescues 78
const BEST_ROUTE = [11, 18, 17, 16, 19, 13, 10, 22, 20, 1, 12, 21];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const spots = (page: Page) => page.getByRole('group', { name: 'Havet' }).getByRole('button');
const spot = (page: Page, number: number) => spots(page).nth(number - 1);
const centre = async (page: Page, number: number) => {
  const box = (await spot(page, number).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

async function sail(page: Page) {
  await button(page, 'Sejl ud').click();
  await button(page, 'Spring frem').click();
}

test('plans a route, sails it and compares it with the computer', async ({ page }) => {
  await expect(page.getByText('0 personer på din rute')).toBeVisible();
  await expect(button(page, 'Sejl ud')).toBeDisabled();
  for (const number of BEST_ROUTE.slice(0, -1)) await spot(page, number).click();
  await expect(page.getByText('70 personer på din rute')).toBeVisible();
  await sail(page);
  await expect(page.getByText('70 personer reddet')).toBeVisible();
  await expect(button(page, 'Vis computerens rute')).toBeInViewport();
  await expect(page.getByText('Der findes en rute, som redder 8 mere.')).toBeVisible();

  await button(page, 'Forbedr min rute').click();
  await spot(page, BEST_ROUTE.at(-1)!).click();
  await sail(page);
  await expect(page.getByRole('heading', { name: 'Du gjorde det lige så godt som computeren!' })).toBeVisible();
  await expect(page.getByText('Dit bedste i dag: 78 personer.')).toBeVisible();

  await button(page, 'Vis computerens rute').click();
  await expect(page.getByText('Computerens rute er den stiplede lilla linje.')).toBeVisible();
  await expect(page.getByText(/Nye forsøg tæller ikke/)).toBeVisible();
});

test('the boat comes home by itself', async ({ page }) => {
  await spot(page, 21).click();
  await button(page, 'Sejl ud').click();
  await expect(page.getByText('8 personer om bord')).toBeVisible();
  await expect(page.getByText('8 personer reddet')).toBeVisible();
});

test('says so when there is not enough fuel', async ({ page }) => {
  for (const number of BEST_ROUTE) await spot(page, number).click();
  await spot(page, 5).click();
  await expect(page.getByText(/Der er ikke brændstof nok/)).toBeVisible();
  await expect(page.getByText('78 personer på din rute')).toBeVisible();
});

for (const hasTouch of [false, true]) {
  test.describe(hasTouch ? 'with a finger' : 'with a mouse', () => {
    test.use({ hasTouch });

    test('drags the route onto someone to fit them in', async ({ page }) => {
      await spot(page, 11).click();
      await spot(page, 12).click();
      const [a, b, to] = [await centre(page, 11), await centre(page, 12), await centre(page, 6)];
      const from = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (hasTouch) {
        const client = await page.context().newCDPSession(page);
        const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number }[]) =>
          client.send('Input.dispatchTouchEvent', { type, touchPoints });
        await touch('touchStart', [from]);
        for (const part of [0.3, 0.6, 1]) {
          await touch('touchMove', [{ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }]);
        }
        await touch('touchEnd', []);
      } else {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await expect(page.getByText('Slip for at samle dem op her.')).toBeVisible();
        await page.mouse.up();
      }
      await expect(spot(page, 6)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByText('13 personer på din rute')).toBeVisible();
    });
  });
}

test('keeps the daily route after a reload, and undoes', async ({ page }) => {
  await spot(page, 11).click();
  await page.reload();
  await expect(page.getByText('Din rute fra tidligere er her stadig.')).toBeVisible();
  await expect(page.getByText('9 personer på din rute')).toBeVisible();
  await spot(page, 12).click();
  await button(page, 'Fortryd').click();
  await expect(page.getByText('9 personer på din rute')).toBeVisible();
  await button(page, 'Ryd').click();
  await expect(page.getByText('0 personer på din rute')).toBeVisible();
});

test('has practice levels with new seas', async ({ page }) => {
  await button(page, 'Storm').click();
  await expect(spots(page)).toHaveCount(30);
  await button(page, 'Rolig').click();
  await expect(spots(page)).toHaveCount(14);
  const before = await spot(page, 1).boundingBox();
  await button(page, 'Nyt hav').click();
  await expect.poll(async () => (await spot(page, 1).boundingBox())!.x).not.toBe(before!.x);
  await button(page, 'Dagens').click();
  await expect(button(page, 'Nyt hav')).toHaveCount(0);
});

test('works with the keyboard', async ({ page }) => {
  await spot(page, 11).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('9 personer på din rute')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByText('0 personer på din rute')).toBeVisible();
});

test('switches to English and remembers it', async ({ page }) => {
  await page.getByRole('button', { name: 'Switch to English' }).click();
  await expect(page.getByRole('heading', { name: 'Bring them home' })).toBeVisible();
  await page.reload();
  await expect(button(page, 'Set sail')).toBeVisible();
});

test('fits small phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await overflow()).toBe(0);
  await spot(page, 21).click();
  await sail(page);
  expect(await overflow()).toBe(0);
});
