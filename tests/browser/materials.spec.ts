import {test,expect} from '@playwright/test';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {backend,ready,product} from './helpers/operational-backend';
async function serverWithMaterials(page:any,options={}){const server=await backend(page,options);server.state.units.push({id:'g',name:'Gramos',dimension:'MASS',factor:1},{id:'kg',name:'Kilos',dimension:'MASS',factor:1000},{id:'ml',name:'Mililitros',dimension:'VOLUME',factor:1});server.state.operations.ingredients=[{id:'tartara',name:'Salsa tártara',unit:'g',quantity:1000,unitCost:10,minStock:10,revision:1},{id:'leche',name:'Leche',unit:'ml',quantity:1000,unitCost:4,minStock:10,revision:1}];server.state.operations.recipes=[{id:product,productId:product,recipeId:'recipe',name:'Producto de prueba',managed:true,salePortions:1,lines:[{ingredientId:'tartara',name:'Salsa tártara',quantity:9.375,unit:'g'},{ingredientId:'leche',name:'Leche',quantity:80,unit:'ml'}]}];return server;}

for(const branch of ['cocteleria','cafeteria','sucursal'])test(`crear y editar insumo reutiliza los datos actuales: ${branch}`,async({page})=>{
  test.setTimeout(60000);if(branch==='sucursal')await page.setViewportSize({width:390,height:844});await page.context().setOffline(true);
  await page.goto(pathToFileURL(resolve(`negocios/${branch}/admin.html`)).href+'?demo=1&branch='+branch+'#inventory');await page.locator('[data-material-view=macro]').click();
  await page.locator('[data-material-action=new]').click();const f=page.locator('#materialsDialog');await f.locator('[name=name]').fill('Harina para editar');await f.locator('[name=unit]').selectOption('kg');await f.locator('[name=quantity]').fill('2.5');await f.locator('[name=minStock]').fill('0.5');await f.locator('button[type=submit]').click();await expect(f).not.toBeVisible();
  const card=page.locator('[data-material-card]').filter({hasText:'Harina para editar'});await expect(card.locator('.material-balance strong')).toHaveText('2,5');await card.locator('[data-material-action=edit]').click();
  await expect(f.locator('[name=name]')).toHaveValue('Harina para editar');await expect(f.locator('[name=unit]')).toHaveValue('kg');await expect(f.locator('[name=quantity]')).toHaveValue('2.5');await expect(f.locator('[name=minStock]')).toHaveValue('0.5');
  await f.locator('[name=quantity]').fill('1.25');await f.locator('[name=minStock]').fill('0.75');await f.locator('button[type=submit]').click();await expect(f).not.toBeVisible();await card.locator('[data-material-action=edit]').click();await expect(f.locator('[name=quantity]')).toHaveValue('1.25');await expect(f.locator('[name=minStock]')).toHaveValue('0.75');
  await f.locator('[name=quantity]').fill('0');await f.locator('button[type=submit]').click();await expect(card.locator('.material-balance strong')).toHaveText('0');await card.locator('[data-material-action=edit]').click();await expect(f.locator('[name=quantity]')).toHaveValue('0');
  if(branch==='sucursal'){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await f.locator('[name=quantity]').evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);}
});

test('editar existencia sin internet conserva el total al recargar y no repite la corrección',async({page})=>{
  test.setTimeout(60000);const server=await serverWithMaterials(page,{lostAck:true,lostAckAction:'operations_apply'});await ready(page);await page.locator('a[href="#inventory"]').click();await page.locator('[data-material-view=macro]').click();await page.context().setOffline(true);
  await page.locator('[data-material-card=tartara] [data-material-action=edit]').click();const f=page.locator('#materialsDialog');await expect(f.locator('[name=quantity]')).toHaveValue('1000');await f.locator('[name=quantity]').fill('1250.5');await f.locator('button[type=submit]').click();await expect(f).not.toBeVisible();await page.reload();await page.locator('[data-material-view=macro]').click();await page.locator('[data-material-card=tartara] [data-material-action=edit]').click();await expect(f.locator('[name=quantity]')).toHaveValue('1250.5');await f.locator('[data-material-close]').first().click();
  await page.context().setOffline(false);await page.evaluate(()=>(window as any).AllianceOffline.flush());await expect.poll(()=>server.counts().ackLost).toBe(true);await page.evaluate(()=>(window as any).AllianceOffline.flush());await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().pending),{timeout:30000}).toBe(0);
  expect(server.state.operations.ingredients.find((i:any)=>i.id==='tartara').quantity).toBe(1250.5);expect(server.state.operations.materialMovements).toHaveLength(1);expect(server.state.operations.materialMovements[0].delta).toBe(250.5);
});

test('un conteo editado sin conexión permite revisar cambios de otro equipo antes de reemplazarlos',async({page})=>{
  test.setTimeout(60000);const server=await serverWithMaterials(page);await ready(page);await page.locator('a[href="#inventory"]').click();await page.locator('[data-material-view=macro]').click();await page.context().setOffline(true);
  await page.locator('[data-material-card=tartara] [data-material-action=edit]').click();await page.locator('#materialsDialog [name=quantity]').fill('1250');await page.locator('#materialsDialog button[type=submit]').click();await expect(page.locator('#materialsDialog')).not.toBeVisible();
  const row=server.state.operations.ingredients.find((i:any)=>i.id==='tartara');row.quantity=900;row.revision=2;await page.context().setOffline(false);await page.evaluate(()=>(window as any).AllianceOffline.flush());await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().conflicts)).toBe(1);expect(row.quantity).toBe(900);
  await page.locator('#operationalSyncNotice button').click();await page.locator('[data-review]').first().click();await expect(page.locator('.op-review-form')).toContainText('900');await expect(page.locator('[name=materialQuantity]')).toHaveValue('1250');await page.locator('[name=materialQuantity]').fill('1100');await page.locator('.op-review-form button[type=submit]').click();await page.evaluate(()=>(window as any).AllianceOffline.flush());await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().pending),{timeout:30000}).toBe(0);expect(server.state.operations.ingredients.find((i:any)=>i.id==='tartara').quantity).toBe(1100);expect(server.state.operations.materialMovements.at(-1).delta).toBe(200);
});
test('costeo a inventario verifica insumos, comparte la macro y permite abastecerla',async({page})=>{
  test.setTimeout(60000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.context().setOffline(true);await page.goto(pathToFileURL(resolve('negocios/cocteleria/admin.html')).href+'?demo=1#costing');
  await expect(page.locator('#costingReload')).toBeEnabled();
  await page.getByRole('button',{name:'Recetas del Excel',exact:true}).click();await page.locator('[data-j-template="excel-1"]').click();
  await page.getByRole('button',{name:'Agregar al menú digital',exact:true}).click();const f=page.locator('#inventoryForm');
  await expect(f.locator('[data-material-map]')).toHaveCount(9);
  await f.locator('button[type=submit]').click();await expect(page.locator('#inventoryDialog')).toBeVisible();
  await expect(f.locator('[data-material-inventory-status]')).toContainText('Abastece la macro');
  const empty=await page.evaluate(async()=>await (window as any).OracleDb.remote('operations_snapshot'));expect(empty.model.ingredients).toHaveLength(0);
  await page.evaluate(async()=>{
    const w=window as any,costing=await w.OracleDb.remote('costing_load');
    for(const select of document.querySelectorAll<HTMLSelectElement>('[data-material-map]')){
      const i=costing.model.ingredients.find((i:any)=>i.id===select.dataset.materialMap),id=crypto.randomUUID();
      await w.OracleDb.remote('operations_apply',{id,command:'materials_save',payload:{id:select.value,revision:0,name:i.name,unit:w.AllianceMaterialsEngine.base(i.unit),quantity:1000,minStock:0}},id);
    }
  });
  await f.locator('button[type=submit]').click();await expect(page.locator('#inventoryDialog')).toBeHidden();
  await page.locator('a[href="#inventory"]').click();await page.locator('[data-material-view=macro]').click();
  await expect(page.locator('[data-material-card]')).toHaveCount(9);
  const card=page.locator('[data-material-card]').filter({hasText:'Salsa tartara'});
  await expect(card.locator('.material-balance strong')).toHaveText('1.000');await expect(card.getByRole('button',{name:'Eliminar',exact:true})).toBeDisabled();
  await card.getByRole('button',{name:'± Cantidad',exact:true}).click();await page.locator('#materialsDialog [name=quantity]').fill('1000');
  await expect(page.locator('#materialsDialog [name=reason]')).not.toHaveAttribute('required','');
  await page.locator('#materialsDialog button[type=submit]').click();await expect(page.locator('#materialsDialog')).toBeHidden();
  await expect(card.locator('.material-balance strong')).toHaveText('2.000');
  await page.locator('[data-material-view=products]').click();await expect(page.locator('#inventoryList')).toBeVisible();
  await page.locator('a[href="#costing"]').click();await page.locator('[data-j-path=output]').fill('16');await page.locator('#costingSave').click();
  await expect(page.locator('#costingStatus')).toContainText('Receta guardada');
  const updated=await page.evaluate(async()=>await (window as any).OracleDb.remote('operations_snapshot'));
  expect(updated.model.ingredients).toHaveLength(9);const sauce=updated.model.ingredients.find((i:any)=>i.name==='Salsa tartara');
  expect(updated.model.recipes[0].lines.find((p:any)=>p.ingredientId===sauce.id).quantity).toBe(4.6875);expect(sauce.quantity).toBe(2000);expect(errors).toEqual([]);
});

test('reserva las ocho porciones y dirige al insumo faltante con aviso y resaltado',async({page})=>{
  test.setTimeout(60000);await serverWithMaterials(page);await ready(page);await page.locator('#tablesGrid [data-open-table]').first().click();await page.locator('#consumptionProductSearch').fill('Producto de prueba');await page.locator('[data-consumption-product]').first().click();await page.locator('#consumptionForm [name=quantity]').fill('8');await page.locator('#consumptionQueueButton').click();await page.locator('#consumptionSubmitButton').click();await expect(page.locator('#consumptionDialog')).not.toBeVisible();await page.locator('a[href="#inventory"]').click();await page.locator('[data-material-view=macro]').click();await expect(page.locator('[data-material-card=tartara] .material-balance strong')).toHaveText('925');await expect(page.locator('[data-material-card=leche] .material-balance strong')).toHaveText('360');await page.locator('a[href="#dashboard"]').click();await page.locator('#tablesGrid [data-open-table]').nth(1).click();await page.locator('#consumptionProductSearch').fill('Producto de prueba');await page.locator('[data-consumption-product]').first().click();await page.locator('#consumptionForm [name=quantity]').fill('5');await page.locator('#consumptionQueueButton').click();await expect(page.locator('#materialsShortage')).toBeVisible();await expect(page.locator('#materialsShortage')).toContainText('Leche');await page.locator('#materialsShortage [data-macro]').click();await expect(page.locator('[data-material-card=leche]')).toHaveClass(/materials-highlight/);
});
test('abastecimiento sin internet y confirmación perdida se registra una sola vez',async({page})=>{
  test.setTimeout(60000);const server=await serverWithMaterials(page,{lostAck:true,lostAckAction:'operations_apply'});await ready(page);await page.locator('a[href="#inventory"]').click();await page.locator('[data-material-view=macro]').click();await page.context().setOffline(true);await page.locator('[data-material-card=tartara] [data-material-action=adjust]').click();await page.locator('#materialsDialog [name=quantity]').fill('.5');await page.locator('#materialsDialog [name=unit]').selectOption('kg');await page.locator('#materialsDialog [name=reason]').fill('Compra de medio kilo');await page.locator('#materialsDialog button[type=submit]').click();await expect(page.locator('[data-material-card=tartara] .material-balance strong')).toHaveText('1.500');await page.reload();await page.locator('[data-material-view=macro]').click();await expect(page.locator('[data-material-card=tartara] .material-balance strong')).toHaveText('1.500');await page.context().setOffline(false);await page.evaluate(()=>(window as any).AllianceOffline.flush());await expect.poll(()=>server.counts().ackLost).toBe(true);await page.evaluate(()=>(window as any).AllianceOffline.flush());await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().pending),{timeout:30000}).toBe(0);expect(server.state.operations.ingredients.find((i:any)=>i.id==='tartara').quantity).toBe(1500);expect(server.state.operations.materialMovements).toHaveLength(1);
});
test('macro móvil sin desbordamiento y GCOBARF integrado',async({page})=>{await page.setViewportSize({width:390,height:844});await serverWithMaterials(page);await ready(page);await page.locator('a[href="#inventory"]').click();await page.locator('[data-material-view=macro]').click();await expect(page.locator('[data-material-card]')).toHaveCount(2);await expect(page.locator('#inventoryList')).not.toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'test-results/materials-mobile.png',fullPage:true});await page.goto(pathToFileURL(resolve('negocios/gcobarf/admin.html')).href+'?demo=1#inventory');await expect(page.locator('#inventoryList')).not.toBeVisible();await expect(page.locator('[data-material-view=products]')).toHaveCount(0);await expect(page.locator('[data-material-view=history]')).toBeVisible();await expect(page.locator('.materials-tabs')).toHaveCount(1);await page.locator('[data-material-view=macro]').click();await expect(page.locator('#materialsContent')).toBeVisible();});
