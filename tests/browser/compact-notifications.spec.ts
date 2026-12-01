import {test,expect} from '@playwright/test';
import {backend,ready} from './helpers/operational-backend';

for(const slug of ['gcobarf','cafeteria','cocteleria','sucursal']) {
 test(slug+': seleccionar no desplaza el nombre ni cambia el tamaño de la fila',async({page})=>{
  await page.setViewportSize({width:1440,height:960});const server=await backend(page);server.context.locations[0].slug=slug;server.state.operations.ingredients=[{id:'oil',name:'ACEITE VEGETAL PALMA',unit:'u',stage:'raw',quantity:10,unitCost:9,minStock:0,revision:1}];
  await ready(page,'',slug);await page.locator('.admin-sidebar [href="#'+(['cafeteria','cocteleria'].includes(slug)?'materials':'inventory')+'"]').click();if(slug==='sucursal')await page.getByRole('button',{name:'Macro de insumos',exact:true}).click();
  const card=page.locator('[data-material-card=oil]'),name=card.locator('h4'),pick=card.locator('.material-pick');await expect(card).toBeVisible();
  expect(await pick.locator('.sr-only').evaluate(el=>el.getBoundingClientRect().width)).toBeLessThanOrEqual(1);await expect.poll(()=>pick.evaluate(el=>el.getBoundingClientRect().width||999)).toBeLessThanOrEqual(32);
  const measure=()=>name.evaluate(el=>{const box=el.getBoundingClientRect();return {x:box.x,width:box.width};});let before={x:0,width:0};await expect.poll(async()=>{before=await measure();return before.width;}).toBeGreaterThan(90);await card.locator('[data-material-select]').check();await expect.poll(measure).toEqual(before);
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect.poll(()=>name.evaluate(el=>el.getBoundingClientRect().height||999)).toBeLessThan(90);
  if(slug==='cocteleria'){await card.scrollIntoViewIfNeeded();await card.screenshot({path:'.tools/compact-material-card.png',animations:'disabled'});await page.screenshot({path:'.tools/compact-materials-mobile.png',animations:'disabled'});}
 });
 test(slug+': Inicio abre avisos con controles de notificación al principio',async({page})=>{
  const server=await backend(page);server.context.locations[0].slug=slug;await ready(page,'',slug);
  const home=page.locator('#dashboard #stockAlertHomeBell');await expect(home).toBeVisible();await expect(home.locator('svg')).toHaveCount(1);expect(await home.evaluate(el=>el.getBoundingClientRect().width)).toBeLessThanOrEqual(46);await home.click();
  const dialog=page.locator('#stockAlertsDialog'),settings=dialog.locator('.stock-push-card'),list=dialog.locator('[data-stock-list]');await expect(settings).toBeVisible();expect(await settings.evaluate(el=>el.getBoundingClientRect().y)).toBeLessThan(await list.evaluate(el=>el.getBoundingClientRect().y));expect(await dialog.locator('[data-stock-enable]').evaluate(el=>el.getBoundingClientRect().width)).toBeLessThanOrEqual(46);await expect(dialog.getByRole('button',{name:'Activar notificaciones',exact:true})).toBeDisabled();
  await page.setViewportSize({width:390,height:844});expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);if(slug==='cocteleria')await page.screenshot({path:'.tools/premium-notifications-mobile.png',animations:'disabled'});await dialog.locator('[data-stock-close]').click();await expect(home).toBeFocused();
 });
}
