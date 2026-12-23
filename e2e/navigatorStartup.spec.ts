import { expect, test, type Page } from '@playwright/test';
import { BOOT_MS, bootWithoutErrors, budget, withinSimSeconds } from './support';

const surfaces = '**/surfaces.gzip-*.bin';
const query = '?e2e=app&abdomen=s0028';

async function steerModeB(page: Page): Promise<void> {
  const yaw = await page.evaluate(() => window.__vexusTest!.sim().pose.yaw);
  const turn = page.getByRole('slider', { name: 'Rotación', exact: true });
  if (!(await turn.isVisible())) await page.locator('#settings-toggle').click();
  await turn.press('ArrowRight');
  await withinSimSeconds(page, 3, 'el modo B adquiere el movimiento de la sonda', () =>
    page.evaluate((previous) => {
      const { renderer, pose } = window.__vexusTest!.sim();
      return (pose.yaw !== previous && renderer.displayedAnatomy?.pose.yaw === pose.yaw) || 'pose pendiente';
    }, yaw),
  );
}

test('el modo B sigue disponible cuando las mallas del 3D dan HTTP 503', async ({ page }) => {
  budget(30_000);
  let requests = 0;
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await page.route(surfaces, (route) => {
    requests++;
    return route.fulfill({ status: 503, body: 'Vista 3D temporalmente no disponible' });
  });
  await page.goto('/' + query);
  const startup = await page.waitForFunction(
    () => document.querySelector('body > .error')?.textContent || ((window.__vexusTest?.framesRendered() ?? 0) >= 2 && 'modo B'),
    undefined,
    { timeout: BOOT_MS },
  );
  expect(await startup.jsonValue()).toBe('modo B');
  await expect(page.locator('#nav3d').getByRole('alert')).toHaveText('Vista 3D no disponible');
  await expect(page.locator('#nav3d canvas')).toHaveCount(0);
  await expect(page.locator('#nav-layers')).toBeDisabled();
  await steerModeB(page);
  expect(requests).toBe(1);
  expect(await page.evaluate(() => window.__vexusTest!.loggedErrors())).toEqual([expect.stringMatching(/^navegador3d: .*HTTP 503$/)]);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors.filter((error) => !/Failed to load resource:.*503/.test(error))).toEqual([]);
});

test('adquiere en modo B mientras espera las mallas y después inicia el 3D', async ({ page }) => {
  budget(30_000);
  let continueDownload!: () => void;
  let requested!: () => void;
  const download = new Promise<void>((resolve) => (continueDownload = resolve));
  const meshRequested = new Promise<void>((resolve) => (requested = resolve));
  await page.route(surfaces, async (route) => {
    requested();
    await download;
    await route.continue();
  });
  try {
    const errors = await bootWithoutErrors(page, query);
    await meshRequested;
    await expect(page.locator('#nav3d').getByRole('status')).toHaveText('Cargando vista 3D…');
    await expect(page.locator('#nav3d canvas')).toHaveCount(0);
    await steerModeB(page);
    continueDownload();
    await expect(page.locator('#nav-layers')).toBeEnabled({ timeout: BOOT_MS });
    await expect(page.locator('#nav3d canvas')).toBeVisible();
    await expect(page.locator('#nav3d').getByRole('status')).toHaveCount(0);
    await expect(page.locator('#nav3d').getByRole('alert')).toHaveCount(0);
    await steerModeB(page);
    expect(await page.evaluate(() => window.__vexusTest!.loggedErrors())).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    continueDownload();
  }
});
