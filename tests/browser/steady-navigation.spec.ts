import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {backend,ready} from './helpers/operational-backend';

test('la imagen completa ocupa todo el recuadro de GCoBarF',async({page})=>{
 // Test the committed portal without overwriting a local portal being edited.
 const html=execFileSync('git',['show','HEAD:index.html'],{encoding:'utf8'});
 await page.route('**/index.html',route=>route.fulfill({contentType:'text/html',body:html}));
 await page.goto('/index.html');
 const image=page.locator('.portal-gcobarf-logo');await expect(image).toBeVisible();
 await expect(image).toHaveCSS('object-fit','fill');
 for(const width of [1440,637,390]){
  await page.setViewportSize({width,height:900});
  const coverage=await image.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.closest('.card-art')!.getBoundingClientRect();return {width:Math.abs(a.width-b.width),height:Math.abs(a.height-b.height)};});
  expect(coverage.width).toBeLessThan(1);expect(coverage.height).toBeLessThan(1);
 }
});

for(const slug of ['gcobarf','cocteleria','cafeteria','sucursal']){
 test(slug+': vistas preparadas conservan sus nodos y reciben cambios reales',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  const server=await backend(page);server.context.locations[0].slug=slug;
  server.state.operations.ingredients=[{id:'steady-oil',name:'ACEITE DE PRUEBA',unit:'u',stage:'raw',quantity:10,unitCost:9,minStock:0,revision:1}];
  await ready(page,'',slug);
  await page.locator('.js-brand-logo').first().evaluate(el=>(window as any).__steadyBrand=el.firstElementChild);
  await page.evaluate(()=>document.dispatchEvent(new CustomEvent('gcobarf-calendar-updated')));
  expect(await page.evaluate(()=>(window as any).__steadyBrand.isConnected)).toBe(true);
  await expect(page.locator('#costingContent')).not.toBeEmpty();
  await expect(page.locator('#supplies .op-body')).not.toBeEmpty();
  await expect(page.locator('#customers .op-body')).not.toBeEmpty();
  const go=async(section:string)=>{await page.locator('.admin-sidebar [href="#'+section+'"]').click();await expect(page.locator('[data-admin-section="'+section+'"].section-active').first()).toBeVisible();};
  await go('costing');await expect(page.locator('#costingReload')).toBeEnabled();
  await page.locator('#costingContent').evaluate(el=>(window as any).__steadyCost=el.firstElementChild);
  await go('supplies');await expect(page.locator('#supplies .op-body .op-tabs')).toBeVisible();
  await page.locator('#supplies .op-body').evaluate(el=>(window as any).__steadySupply=el.firstElementChild);
  const materialSection=['cocteleria','cafeteria'].includes(slug)?'materials':'inventory';await go(materialSection);
  if(slug==='sucursal')await page.getByRole('button',{name:'Macro de insumos',exact:true}).click();
  await expect(page.locator('[data-material-card="steady-oil"]')).toBeVisible();
  await page.locator('[data-material-card="steady-oil"]').evaluate(el=>(window as any).__steadyMaterial=el);
  const search=page.locator('[data-material-search]');await search.fill('ACEITE');
  await search.evaluate(el=>(window as any).__steadySearch=el);
  await page.evaluate(snapshot=>document.dispatchEvent(new CustomEvent('alliance-operations-updated',{detail:snapshot})),server.coreSnapshot());
  expect(await page.evaluate(()=>(window as any).__steadyMaterial.isConnected)).toBe(true);
  expect(await page.evaluate(()=>(window as any).__steadySearch.isConnected)).toBe(true);await expect(search).toBeFocused();
  await go('costing');expect(await page.evaluate(()=>(window as any).__steadyCost.isConnected)).toBe(true);
  await go('supplies');expect(await page.evaluate(()=>(window as any).__steadySupply.isConnected)).toBe(true);
  await go(materialSection);
  // A changed backend record must still update the prepared view immediately.
  server.state.operations.ingredients[0].name='ACEITE ACTUALIZADO';server.state.operations.ingredients[0].quantity=25;
  await page.evaluate(snapshot=>document.dispatchEvent(new CustomEvent('alliance-operations-updated',{detail:snapshot})),server.coreSnapshot());
  await expect(page.locator('[data-material-card="steady-oil"] h4')).toHaveText('ACEITE ACTUALIZADO');
  expect(errors).toEqual([]);
 });
}
