import {test,expect} from '@playwright/test';
import {backend,ready} from './helpers/operational-backend';
for(const slug of ['cocteleria','cafeteria','gcobarf','sucursal'])test(slug+': el jefe sale tras 14 minutos de inactividad, incluso al volver a la pestaña',async({page})=>{
  await page.clock.install();const server=await backend(page);server.context.locations[0].slug=slug;await ready(page,'',slug);
  await page.clock.fastForward(13*60*1000);await expect(page.locator('#logoutButton')).toBeVisible();
  await page.clock.fastForward(60*1000+1);await expect(page.locator('#loginForm')).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('tc-alliance-logged-out'))).toBe('1');expect(await page.evaluate(()=>sessionStorage.getItem('alliance-ords-refresh'))).toBeNull();
});
test('la actividad del jefe reinicia el plazo; el sondeo automático no lo reinicia',async({page})=>{
  await page.clock.install();await backend(page);await ready(page);await page.clock.fastForward(13*60*1000);
  await page.locator('.admin-sidebar [href="#inventory"]').click();await page.clock.fastForward(13*60*1000);await expect(page.locator('#logoutButton')).toBeVisible();await page.clock.fastForward(60*1000+1);await expect(page.locator('#loginForm')).toBeVisible();
});
test('los usuarios que no son jefes conservan su sesión',async({page})=>{
  await page.clock.install();const server=await backend(page);server.context.is_owner=false;await ready(page);await page.clock.fastForward(15*60*1000);await expect(page.locator('#logoutButton')).toBeVisible();
});
test('un jefe puede volver a entrar después del cierre por inactividad',async({page})=>{
  await page.clock.install();await backend(page);await ready(page);await page.clock.fastForward(14*60*1000+1);await expect(page.locator('#loginForm')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>typeof (window as any).OracleDb?.user)).toBe('function');
  await page.locator('#loginForm [name=username]').fill('tester');await page.locator('#loginForm [name=pin]').fill('test-password');await page.locator('#loginForm [type=submit]').click();await expect(page.locator('#logoutButton')).toBeVisible();await page.clock.fastForward(13*60*1000);await expect(page.locator('#logoutButton')).toBeVisible();
});
test('el rol BOSS se cierra por inactividad aunque no sea propietario general',async({page})=>{
  await page.clock.install();const server=await backend(page);server.context.is_owner=false;(server.context as any).roles={[server.context.locations[0].id]:['BOSS']};await ready(page);await page.clock.fastForward(14*60*1000+1);await expect(page.locator('#loginForm')).toBeVisible();
});
