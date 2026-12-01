import {test, expect} from '@playwright/test';
import {backend, ready, product} from './helpers/operational-backend';

for (const slug of ['cafeteria', 'cocteleria']) test(`${slug}: los interruptores del menú cambian en ambas sesiones abiertas`, async ({page, browser}) => {
  const server = await backend(page);
  server.context.locations[0].slug = slug;
  await ready(page, '', slug);
  await page.locator('.admin-sidebar [href="#inventory"]').click();
  const otherContext = await browser.newContext({serviceWorkers: browser.browserType().name() === 'webkit' ? 'block' : 'allow'});
  try {
    await server.attach(otherContext);
    const other = await otherContext.newPage();
    await ready(other, '', slug);
    await other.locator('.admin-sidebar [href="#inventory"]').click();
    const localSwitch = page.locator(`[data-menu-availability="${product}"]`);
    const remoteSwitch = other.locator(`[data-menu-availability="${product}"]`);
    await expect(localSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(remoteSwitch).toHaveAttribute('aria-checked', 'true');
    const start = Date.now();
    await localSwitch.click();
    await expect(localSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(remoteSwitch).toHaveAttribute('aria-checked', 'false', {timeout: 12000});
    console.log(JSON.stringify({slug, sharedSwitchMs: Date.now() - start}));
    await remoteSwitch.click();
    await expect(localSwitch).toHaveAttribute('aria-checked', 'true', {timeout: 12000});
    expect(server.state.docs.menu_items.find((row: any) => row.id === product).is_available).toBe(true);
    expect(await page.locator('#operationalSyncNotice').count()).toBe(0);
    expect(await other.locator('#operationalSyncNotice').count()).toBe(0);
  } finally {
    await otherContext.close();
  }
});

test('avisos accesibles y Olivia compacta permiten seguir trabajando', async ({page}) => {
  const server = await backend(page);
  server.context.locations[0].slug = 'cafeteria';
  await ready(page, '', 'cafeteria');
  const launcher = page.locator('#olivia-assistant').getByRole('button', {name: 'Abrir asistente IA Olivia'});
  await expect(launcher).toBeVisible();
  const bounds = await launcher.boundingBox();
  expect(bounds!.width).toBeLessThanOrEqual(52);
  expect(bounds!.height).toBeLessThanOrEqual(52);
  await launcher.click();
  await expect(page.locator('#olivia-assistant').getByRole('dialog')).toBeVisible();
  await page.locator('#olivia-assistant').getByRole('button', {name: 'Cerrar asistente'}).click();
  await expect(launcher).toBeFocused();
  await page.locator('.admin-sidebar [href="#inventory"]').click();
  await page.locator(`[data-menu-availability="${product}"]`).click();
  const notice = page.locator('.system-modal').filter({hasText: 'Producto suspendido temporalmente.'});
  await expect(notice).toBeVisible();
  await expect(notice).toHaveAttribute('role', 'status');
  expect(await notice.evaluate(el => getComputedStyle(el).animationName)).toBe('systemModalIn');
  await notice.getByRole('button', {name: 'Cerrar aviso'}).click();
  await expect(notice).toHaveCount(0);
  await expect(page.locator(`[data-menu-availability="${product}"]`)).toBeEnabled();
});
