import { Browser, Page, expect, test } from '@playwright/test';

/** Two people with a browser each. Only visible text and roles, as in game.spec.ts. */
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const spot = (page: Page, number: number) =>
  page.getByRole('group', { name: 'Havet' }).getByRole('button').nth(number - 1);

const sea = (page: Page) => page.getByRole('group', { name: 'Havet' });

/** Every sea is a new one, so this takes the first who can be reached. Gives the number of stops. */
async function addStop(page: Page): Promise<number> {
  const stops = sea(page).getByRole('button', { pressed: true });
  const before = await stops.count();
  await sea(page).getByRole('button', { name: /^(?!.*for langt væk)/, pressed: false }).first().click();
  await expect(stops).toHaveCount(before + 1);
  return before + 1;
}

async function visit(browser: Browser, address = '/battle'): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(address);
  return page;
}

async function challenge(browser: Browser): Promise<{ anna: Page; link: string }> {
  const anna = await visit(browser, '/');
  await anna.getByRole('link', { name: 'Udfordr en ven' }).click();
  await anna.getByLabel('Dit navn').fill('Anna');
  await button(anna, 'Rolig').click();
  await button(anna, 'Lav en kamp').click();
  const link = await anna.getByLabel('Link til kampen').inputValue();
  return { anna, link };
}

async function accept(browser: Browser, link: string, name = 'Bo'): Promise<Page> {
  const page = await visit(browser, link);
  await expect(page.getByRole('heading', { name: 'Anna udfordrer dig!' })).toBeVisible();
  await page.getByLabel('Dit navn').fill(name);
  await button(page, 'Tag imod').click();
  await expect(page.getByRole('heading', { name: 'Dig mod Anna' })).toBeVisible();
  return page;
}

test('two friends battle on the same sea', async ({ browser }) => {
  const { anna, link } = await challenge(browser);
  const bo = await accept(browser, link);

  // Nobody sees the sea before their own clock runs
  await expect(bo.getByRole('group', { name: 'Havet' })).toHaveCount(0);

  await button(anna, 'Start uret').click();
  await expect(anna.getByRole('timer')).toHaveText(/^(3:00|2:5\d)$/);
  await addStop(anna);
  await addStop(anna);
  await button(anna, 'Færdig').click();
  await expect(anna.getByRole('heading', { name: 'Nu venter vi på Bo' })).toBeVisible();

  await button(bo, 'Start uret').click();
  const people = await spot(anna, 1).getAttribute('aria-label');
  await expect(spot(bo, 1)).toHaveAccessibleName(people!);
  await spot(bo, 1).click();
  await button(bo, 'Færdig').click();

  await expect(bo.getByRole('heading', { name: 'Anna vandt' })).toBeVisible();
  await button(bo, 'Vis ruten fra Anna').click();
  await expect(button(bo, 'Skjul ruten fra Anna')).toBeVisible();
  await button(bo, 'Vis computerens rute').click();
  await expect(button(bo, 'Vis ruten fra Anna')).toBeVisible();

  await anna.reload();
  await expect(anna.getByRole('heading', { name: 'Du vandt!' })).toBeVisible();
  // The route can't be changed any more
  await spot(anna, 1).click();
  await expect(spot(anna, 1)).toHaveAttribute('aria-pressed', 'true');

  await anna.getByRole('link', { name: 'Alle kampe' }).click();
  await expect(anna.getByRole('link', { name: 'Bo Vundet' })).toBeVisible();
  await expect(anna.getByLabel('Dit navn')).toHaveValue('Anna');
});

test('the one who made it sees that the friend is done', async ({ browser }) => {
  const { anna, link } = await challenge(browser);
  await button(anna, 'Start uret').click();
  await spot(anna, 1).click();
  await button(anna, 'Færdig').click();
  await expect(anna.getByRole('heading', { name: 'Nu mangler du bare en modstander' })).toBeVisible();
  await expect(anna.getByLabel('Link til kampen')).toHaveValue(link);

  const bo = await accept(browser, link);
  await button(bo, 'Start uret').click();
  await spot(bo, 1).click();
  await button(bo, 'Færdig').click();
  // Without a reload
  await expect(anna.getByRole('button', { name: 'Vis ruten fra Bo' })).toBeVisible({ timeout: 15_000 });
});

test('the link works for one friend only', async ({ browser }) => {
  const { link } = await challenge(browser);
  const curious = await visit(browser, link); // Looking doesn't take the place
  await expect(button(curious, 'Tag imod')).toBeVisible();
  await accept(browser, link);
  await curious.getByLabel('Dit navn').fill('Cille');
  await button(curious, 'Tag imod').click();
  await expect(curious.getByRole('alert')).toContainText('allerede to spillere');

  const wrong = await visit(browser, link.slice(0, -3));
  await expect(wrong.getByRole('alert')).toContainText('Kampen findes ikke her');
});

test('keeps the clock and the route after a reload, and hands in when time is up', async ({ browser }) => {
  const { anna } = await challenge(browser);
  await anna.clock.install();
  await anna.reload();
  await button(anna, 'Start uret').click();
  const saved = anna.waitForResponse((r) => r.request().method() === 'PUT' && r.ok());
  await spot(anna, 1).click();
  await saved;
  await anna.reload();
  await expect(spot(anna, 1)).toHaveAttribute('aria-pressed', 'true');
  await expect(anna.getByRole('timer')).toHaveText(/^2:/);
  await anna.clock.runFor(3 * 60_000);
  await expect(anna.getByRole('heading', { name: 'Nu mangler du bare en modstander' })).toBeVisible();
  await expect(anna.getByText(/Du reddede \d personer? på/)).toBeVisible();
});

test('survives a lost connection while playing', async ({ browser }) => {
  const { anna } = await challenge(browser);
  await button(anna, 'Start uret').click();
  await addStop(anna);
  await anna.context().setOffline(true);
  const stops = await addStop(anna);
  await expect(anna.getByText('Ingen forbindelse. Vi prøver igen.')).toBeVisible();
  await button(anna, 'Færdig').click();
  await anna.context().setOffline(false);
  await expect(anna.getByRole('heading', { name: 'Nu mangler du bare en modstander' })).toBeVisible();
  await expect(sea(anna).getByRole('button', { pressed: true })).toHaveCount(stops);
});

test('solo games never use the API', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) calls.push(r.url()); });
  await page.goto('/');
  await spot(page, 21).click();
  await button(page, 'Sejl ud').click();
  await button(page, 'Spring frem').click();
  await expect(page.getByText(/person(er)? reddet/)).toBeVisible();
  expect(calls).toEqual([]);
});

test('battles fit small phones', async ({ browser }) => {
  const { anna, link } = await challenge(browser);
  const overflow = () => anna.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await anna.setViewportSize({ width: 320, height: 568 });
  expect(await overflow()).toBe(0);
  await button(anna, 'Start uret').click();
  await spot(anna, 1).click();
  expect(await overflow()).toBe(0);
  await button(anna, 'Færdig').click();
  const bo = await accept(browser, link, 'W'.repeat(20));
  await button(bo, 'Start uret').click();
  await spot(bo, 1).click();
  await button(bo, 'Færdig').click();
  await expect(button(bo, 'Vis ruten fra Anna')).toBeVisible();
  await anna.reload();
  await expect(anna.getByRole('button', { name: /^Vis ruten fra W/ })).toBeVisible();
  expect(await overflow()).toBe(0);
});
