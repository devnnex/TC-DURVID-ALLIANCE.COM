import {test,expect,type Page} from '@playwright/test';
import {backend,ready,branch} from './helpers/operational-backend';

async function staff(page:Page,role='WORKER'){
 const server=await backend(page);server.context.locations[0].slug='gcobarf';server.context.is_owner=false;(server.context as any).roles={[branch]:[role]};server.state.units.push({id:'g',name:'Gramos',dimension:'MASS',factor:1},{id:'kg',name:'Kilogramos',dimension:'MASS',factor:1000});
 server.state.operations.ingredients=[{id:'raw',name:'Pollo',unit:'g',quantity:1000,unitCost:21.37,revision:1,stage:'raw'},{id:'ali',name:'Pollo',unit:'g',quantity:1000,unitCost:21.37,revision:1,stage:'seasoned',sourceId:'raw'}];server.state.operations.seasonedVersion=1;
 const saved:any[]=[],plans={revision:1,ingredients:[{id:'ali',name:'Pollo',unit:'g',quantity:1000}],plans:[{id:'plan',name:'Produccion de pollo',targetOutput:10,actualOutput:10,note:'',reportRevision:0,lines:[{stockId:'ali',name:'Pollo',unit:'g',initialQuantity:500,quantity:450}]}]};
 await page.context().route(/\/api\/v1\/(?:file\/)?rpc$/,async route=>{const req=route.request().postDataJSON();const a=req.body?.action;if(a==='gcobarf_work_load')return route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,data:{value:plans}})});if(a==='gcobarf_work_save'){const p=req.body.payload;saved.push(structuredClone(req.body));plans.revision++;const plan=plans.plans.find(plan=>plan.id===p.recipeId)!;plan.actualOutput=p.actualOutput;plan.note=p.note;plan.reportRevision++;return route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,data:{value:{saved:true,published:p.publish,revision:plans.revision}}})});}return route.fallback();});
 await ready(page,'','gcobarf');return {...server,saved,plans};
}
for(const role of ['ADMIN','WORKER'])test(role+': registra pesos, faltantes e inventario sin columnas financieras',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));const server=await staff(page,role);
 await page.locator('.admin-sidebar [href="#inventory"]').click();await expect(page.locator('#materialsContent')).toContainText('1.000 g');await expect(page.locator('#materialsContent')).not.toContainText('$');await expect(page.locator('[data-material-action]')).toHaveCount(0);
 await page.locator('.admin-sidebar [href="#costing"]').click();const work=page.locator('.gco-staff-work');await expect(work).toContainText('10 unidades');await expect(work.locator('th')).toHaveText(['Ingrediente','Peso inicial','Peso final','']);await expect(work).not.toContainText('$');await expect(page.locator('#costingSave')).toBeHidden();await expect(page.locator('#costingExcel')).toBeHidden();
 await work.locator('[data-initial]').fill('400');await work.locator('[data-final]').fill('350');await work.locator('[name=actualOutput]').fill('8');await work.getByRole('button',{name:'Guardar y agregar al inventario',exact:true}).click();expect(server.saved).toHaveLength(0);await expect(work.locator('[name=note]')).toBeFocused();await work.locator('[name=note]').fill('Merma de preparación');await work.getByRole('button',{name:'Guardar y agregar al inventario',exact:true}).click();await expect(page.locator('#costingStatus')).toContainText('agregada al inventario');expect(server.saved).toHaveLength(1);expect(server.saved[0].payload).toMatchObject({recipeId:'plan',actualOutput:8,note:'Merma de preparación',publish:true,lines:[{stockId:'ali',initialQuantity:400,quantity:350,unit:'g'}]});expect(Object.keys(server.saved[0].payload).sort()).toEqual(['actualOutput','lines','note','publish','recipeId','reportRevision','revision']);expect(errors).toEqual([]);
});
test('compras del personal requieren factura, muestran fecha y cantidades y no ofrecen edicion',async({page})=>{
 const server=await staff(page);await page.locator('.admin-sidebar [href="#supplies"]').click();await page.getByRole('button',{name:'Agregar compra',exact:true}).click();const f=page.locator('#operationsDialog form');await expect(f.locator('.op-purchase-date')).toContainText(/\d{1,2} de .+ de \d{4}/);await f.locator('[name=name]').fill('Pollo');await f.locator('[name=unit]').selectOption('g');await f.locator('[name=quantity]').fill('100');await f.locator('[name=total]').fill('2000');await f.getByRole('button',{name:'Guardar compra',exact:true}).click();await expect(f.locator('[name=invoiceNumber]')).toBeFocused();await f.locator('[name=invoiceNumber]').fill('FV-1042');await f.getByRole('button',{name:'Guardar compra',exact:true}).click();await expect(page.locator('#operationsDialog')).toBeHidden();const row=page.locator('[data-purchase-id]');await expect(row).toContainText('FV-1042');await expect(row).toContainText('100 g');await expect(row).not.toContainText('$');await expect(row.getByRole('button',{name:/Editar|Eliminar/})).toHaveCount(0);expect(server.state.operations.purchases[0].invoiceNumber).toBe('FV-1042');
});
test('conserva una produccion sin internet y la confirma al recuperar conexion',async({page,context,browserName})=>{
 test.skip(browserName==='webkit','El inspector WebKit de Windows bloquea el modo sin conexion del contexto.');const server=await staff(page);await page.locator('.admin-sidebar [href="#costing"]').click();const work=page.locator('.gco-staff-work');await expect(work).toBeVisible();await context.setOffline(true);await work.locator('[name=actualOutput]').fill('7');await work.locator('[name=note]').fill('Faltó materia prima');await work.getByRole('button',{name:'Guardar producción',exact:true}).click();await expect(page.locator('#costingStatus')).toContainText('sin conexión');expect(server.saved).toHaveLength(0);await context.setOffline(false);await expect.poll(()=>server.saved.length).toBe(1);await expect(page.locator('#costingStatus')).toContainText('confirmadas');expect(server.saved[0].payload.actualOutput).toBe(7);
});
test('conserva dos hojas sin conexion y confirma cada una sin reemplazar la anterior',async({page,context,browserName})=>{
 test.skip(browserName==='webkit','Limitacion del inspector WebKit de Windows sin conexion.');const server=await staff(page);server.plans.plans.push({...structuredClone(server.plans.plans[0]),id:'second',name:'Segunda produccion'});await page.locator('.admin-sidebar [href="#costing"]').click();const work=page.locator('.gco-staff-work');await expect(work.locator('[data-work-plan] option')).toHaveCount(2);await context.setOffline(true);
 await work.locator('[name=actualOutput]').fill('7');await work.locator('[name=note]').fill('Primera observacion');await work.getByRole('button',{name:'Guardar producción',exact:true}).click();await expect(work.locator('[name=actualOutput]')).toBeDisabled();await work.locator('[data-work-plan]').selectOption('second');await work.locator('[name=actualOutput]').fill('6');await work.locator('[name=note]').fill('Segunda observacion');await work.getByRole('button',{name:'Guardar producción',exact:true}).click();expect(server.saved).toHaveLength(0);
 await context.setOffline(false);await expect.poll(()=>server.saved.length).toBe(2);expect(server.saved.map(job=>job.payload.recipeId)).toEqual(['plan','second']);expect(server.saved.map(job=>job.payload.actualOutput)).toEqual([7,6]);expect(server.saved[1].payload.revision).toBe(2);
});
test('el jefe recibe la observacion junto a la receta completa y sus costos',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='gcobarf';server.state.units.push({id:'g',name:'Gramos',dimension:'MASS',factor:1});server.state.costing={revision:2,approved:[],history:[],productionReports:[{id:'plan',targetOutput:10,actualOutput:8,note:'Merma de preparacion',actorName:'Personal de prueba'}],model:{settings:{monthlyUnits:null,monthlyMinutes:null,taxRate:0,taxMode:'included'},ingredients:[{id:'i',name:'Pollo',unit:'g',quantity:1000,purchasePrice:21370,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}],expenses:[],channels:[{id:'direct',name:'Directo',salesPercent:0,paymentPercent:0,flatFee:0,feeBase:'net'}],recipes:[{id:'plan',name:'Produccion completa',output:8,size:'',category:'',wastePercent:0,currentPrice:50000,targetPercent:30,marginMode:'margin',channelId:'direct',pricingBasis:'production',minutes:null,monthlyUnits:null,productionDate:'2026-12-01',lines:[{ingredientId:'i',unit:'g',quantity:350,initialQuantity:400}]}]}};
 await ready(page,'','gcobarf');await page.locator('.admin-sidebar [href="#costing"]').click();const report=page.locator('.gco-chief-report');await expect(report).toContainText('10 unidades');await expect(report).toContainText('8 unidades');await expect(report).toContainText('Merma de preparacion');await expect(page.locator('[data-saved-sheets]')).toContainText('Costo de producción por unidad');await expect(page.locator('#costingContent')).toContainText('$');
});

test('personal conserva la hoja y el borrador al navegar y sincronizar datos sin cambios',async({page})=>{
 const server=await staff(page);
 await page.locator('.admin-sidebar [href="#costing"]').click();
 const work=page.locator('.gco-staff-work');await expect(work).toBeVisible();
 await work.locator('[data-initial]').evaluate(el=>(window as any).__steadyStaffInput=el);
 await page.evaluate(()=>document.dispatchEvent(new CustomEvent('alliance-shared-changed')));
 await page.waitForTimeout(200);
 expect(await page.evaluate(()=>(window as any).__steadyStaffInput.isConnected)).toBe(true);
 server.plans.revision++;server.plans.plans[0].targetOutput=12;
 await page.evaluate(()=>document.dispatchEvent(new CustomEvent('alliance-shared-changed')));
 await expect(work.locator('.gco-production-target')).toContainText('12 unidades');
 await work.locator('[data-initial]').evaluate(el=>(window as any).__steadyStaffInput=el);
 await work.locator('[data-initial]').fill('400');await work.locator('[data-final]').fill('350');await work.locator('[name=actualOutput]').fill('8');await work.locator('[name=note]').fill('Borrador en curso');
 await page.locator('.admin-sidebar [href="#dashboard"]').click();await page.locator('.admin-sidebar [href="#costing"]').click();
 await expect(page.locator('#costing.section-active')).toBeVisible();await page.waitForTimeout(200);
 expect(await page.evaluate(()=>(window as any).__steadyStaffInput.isConnected)).toBe(true);
 await expect(work.locator('[data-initial]')).toHaveValue('400');await expect(work.locator('[data-final]')).toHaveValue('350');await expect(work.locator('[name=actualOutput]')).toHaveValue('8');await expect(work.locator('[name=note]')).toHaveValue('Borrador en curso');expect(server.saved).toHaveLength(0);
});

test('cambiar entre jefe y personal restaura la vista y los controles correctos',async({page})=>{
 const server=await staff(page);await page.locator('.admin-sidebar [href="#costing"]').click();await expect(page.locator('.gco-staff-work')).toBeVisible();
 const changeRole=async(chief:boolean)=>{server.context.is_owner=chief;await page.evaluate(chief=>{const w=window as any;w.OracleDb.identity().context.is_owner=chief;w.dispatchEvent(new Event('alliance-session-verified'));w.CostingPanel.mount();},chief);};
 await changeRole(true);await expect(page.locator('#costingReload')).toBeEnabled();await expect(page.locator('.gco-staff-work')).toHaveCount(0);await expect(page.locator('#costingExcel')).toBeVisible();
 await changeRole(false);await expect(page.locator('.gco-staff-work')).toBeVisible();
 await changeRole(true);await expect(page.locator('.gco-staff-work')).toHaveCount(0);await expect(page.locator('#costingExcel')).toBeVisible();await expect(page.locator('#costingSave')).toBeVisible();
});

test('una respuesta pendiente del jefe no reemplaza la vista al retirar su rol',async({page})=>{
 const server=await staff(page);await page.locator('.admin-sidebar [href="#costing"]').click();await expect(page.locator('.gco-staff-work')).toBeVisible();
 let entered=false,release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve);
 await page.context().route(/\/api\/v1\/(?:file\/)?rpc$/,async route=>{const request=route.request().postDataJSON();if(request.body?.action!=='costing_load')return route.fallback();entered=true;await gate;await route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,data:{value:server.state.costing}})});});
 server.context.is_owner=true;await page.evaluate(()=>{const w=window as any;w.OracleDb.identity().context.is_owner=true;w.dispatchEvent(new Event('alliance-session-verified'));w.CostingPanel.mount();});await expect.poll(()=>entered).toBe(true);
 server.context.is_owner=false;await page.evaluate(()=>{const w=window as any;w.OracleDb.identity().context.is_owner=false;w.dispatchEvent(new Event('alliance-session-verified'));w.CostingPanel.mount();});await expect(page.locator('.gco-staff-work')).toBeVisible();
 const response=page.waitForResponse(async response=>{const request=response.request();return request.method()==='POST'&&request.postDataJSON()?.body?.action==='costing_load';});release();await response;
 await expect.poll(()=>page.locator('#costingContent .gco-staff-work').count()).toBe(1);await page.waitForTimeout(250);await expect(page.locator('.gco-staff-work')).toBeVisible();await expect(page.locator('#costingExcel')).toBeHidden();
});
