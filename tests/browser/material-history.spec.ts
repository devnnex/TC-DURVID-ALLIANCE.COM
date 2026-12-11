import {test,expect,type Page} from '@playwright/test';
import {backend,user} from './helpers/operational-backend';

async function enter(page:Page,slug='gcobarf'){
  await page.goto('/index.html');await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await page.goto('/negocios/'+slug+'/admin.html');
  await page.locator('#loginForm [name=username]').fill('tester');await page.locator('#loginForm [name=pin]').fill('test-password');await page.locator('#loginForm button[type=submit]').click();
  await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().lastSync)).not.toBeNull();
  await page.locator('.admin-sidebar [href="#inventory"]').click();
}

test('historial ordenado, filtros uniformes y eliminación sin alterar existencias',async({page})=>{
  const server=await backend(page);server.context.locations[0].slug='gcobarf';
  server.state.units.push({id:'g',name:'Gramos',dimension:'MASS',factor:1});
  server.state.operations.ingredients=[{id:'raw',name:'Pollo',unit:'g',quantity:950,unitCost:12,minStock:0,revision:2}];
  server.state.operations.materialMovements=[{id:'old-move',ingredientId:'raw',kind:'in',before:0,after:950,delta:950,unitCost:12,actorId:user,actorName:'Responsable de prueba',at:'2026-12-01T15:00:00.000Z'}];
  server.state.operations.materialHistory=[{id:'old',ingredientId:'raw',name:'Pollo',unit:'g',action:'create',actorId:user,actorName:'Responsable de prueba',at:'2026-12-01T14:00:00.000Z',before:{quantity:0},after:{quantity:0,unitCost:12}}];
  await enter(page);await page.locator('[data-material-view=history]').click();
  await expect(page.locator('#inventory>.section-head')).toBeHidden();
  await expect(page.locator('[data-material-history-count]')).toHaveText('2 registros');
  await expect(page.locator('.materials-history-filterbar input[type=search]')).toHaveCount(1);
  await page.locator('[data-material-history-action]').selectOption('in');
  await expect(page.locator('[data-material-history-count]')).toHaveText('1 registro');
  await page.locator('[data-material-history-search]').fill('inexistente');
  await expect(page.locator('[data-material-history-empty]')).toBeVisible();
  await page.locator('[data-material-history-reset]').click();
  await expect(page.locator('[data-material-history-count]')).toHaveText('2 registros');
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const heights=await page.locator('.materials-history-filters input,.materials-history-filters select').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().height));
    expect(Math.max(...heights)-Math.min(...heights)).toBeLessThan(2);
    await page.screenshot({path:'test-results/material-history-'+width+'.png',fullPage:true});
  }
  await page.evaluate(()=>document.documentElement.dataset.appearance='dark');
  const contrast=await page.locator('[data-material-history-search]').evaluate(el=>{
    const luminance=(value:string)=>value.match(/[\d.]+/g)!.slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const style=getComputedStyle(el),a=luminance(style.color),b=luminance(style.backgroundColor);
    return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  });expect(contrast).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({path:'test-results/material-history-dark.png',fullPage:true});
  await page.evaluate(()=>delete document.documentElement.dataset.appearance);
  const original=structuredClone(server.state.operations.ingredients),moves=structuredClone(server.state.operations.materialMovements);
  await page.locator('[data-material-history-clear]').click();await page.locator('.alliance-message [value=cancel]').click();
  await expect(page.locator('[data-material-history-count]')).toHaveText('2 registros');
  await page.locator('[data-material-history-clear]').click();await page.locator('.alliance-message [value=accept]').click();
  await expect(page.locator('[data-material-history-count]')).toHaveText('0 registros');
  await expect.poll(()=>server.state.operations.materialHistory.length).toBe(0);
  expect(server.state.operations.ingredients).toEqual(original);expect(server.state.operations.materialMovements).toEqual(moves);
  await page.reload();await page.locator('.admin-sidebar [href="#inventory"]').click();await page.locator('[data-material-view=history]').click();
  await expect(page.locator('[data-material-history-count]')).toHaveText('0 registros');
  await page.evaluate(async()=>{const w=window as any;await w.OracleDb.remote('operations_apply',{id:crypto.randomUUID(),command:'materials_adjust',payload:{ingredientId:'raw',quantity:50,unit:'g',kind:'in',totalCost:600}});await w.MaterialsPanel.refresh({force:true});});
  await expect(page.locator('[data-material-history-count]')).toHaveText('1 registro');
  await page.locator('[data-material-view=products]').click();await expect(page.locator('#inventory>.section-head')).toBeVisible();
});

test('un trabajador no puede eliminar el historial y otras macros conservan sus vistas',async({page})=>{
  const server=await backend(page);server.context.locations[0].slug='gcobarf';server.context.is_owner=false;(server.context as any).roles={};
  await enter(page);await page.locator('[data-material-view=history]').click();
  await expect(page.locator('[data-material-history-clear]')).toHaveCount(0);
});

for(const slug of ['cafeteria','cocteleria'])test(slug+': no agrega un historial inexistente',async({page})=>{
  const server=await backend(page);server.context.locations[0].slug=slug;await enter(page,slug);
  await expect(page.locator('[data-material-view=history],[data-material-history-clear]')).toHaveCount(0);
});
