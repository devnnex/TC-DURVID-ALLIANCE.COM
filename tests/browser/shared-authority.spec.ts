import {test,expect} from '@playwright/test';
import {backend,ready,sell,setOffline} from './helpers/operational-backend';

for(const slug of ['gcobarf','cafeteria','cocteleria'])test(slug+': las compras aparecen en otra sesion abierta sin recargar',async({page,browser})=>{
 const server=await backend(page);server.context.locations[0].slug=slug;server.state.units.push({id:'g',dimension:'MASS',factor:1});
 await ready(page,'',slug);await page.locator('.admin-sidebar [href="#supplies"]').click();
 const ctx=await browser.newContext({serviceWorkers:browser.browserType().name()==='webkit'?'block':'allow'});
 try{await server.attach(ctx);const other=await ctx.newPage();await ready(other,'',slug);
  await other.evaluate(async()=>{const id=crypto.randomUUID();await (window as any).OracleDb.remote('operations_apply',{id,command:'purchase_record',payload:{id:crypto.randomUUID(),name:'Compra compartida espinaca',quantity:250,unit:'g',total:5000,invoiceNumber:'FV-COMPARTIDA'}});});
  await expect(page.locator('#supplies')).toContainText('Compra compartida espinaca',{timeout:15000});
  expect(await other.evaluate(()=>(window as any).AllianceOffline.status().pending)).toBe(0);
 }finally{await ctx.close();}
});

test('un pendiente en revision no oculta las compras confirmadas de Oracle',async({page})=>{
 const server=await backend(page,{conflict:true});await ready(page);await setOffline(page,server,true);await sell(page);await setOffline(page,server,false);
 await page.evaluate(()=>void (window as any).AllianceOffline.flush());await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().conflicts)).toBe(1);
 server.state.operations.purchases.push({id:'remote-purchase',kind:'simple',name:'Compra del otro dispositivo',invoiceNumber:'FV-OTRO',quantity:1,unit:'u',total:1000,paid:0,createdAt:new Date().toISOString()});
 await page.locator('.admin-sidebar [href="#supplies"]').click();await expect(page.locator('#supplies')).toContainText('Compra del otro dispositivo');
 expect(await page.evaluate(()=>(window as any).AllianceOffline.status().conflicts)).toBe(1);
});

test('elimina la hoja con espinaca ausente sin ejecutar el guardado completo ni tocar lotes',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='gcobarf';
 server.state.costing.model.ingredients=[{id:'spinach',name:'espinaca',unit:'g',quantity:1000,purchasePrice:4000,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}];
 server.state.costing.model.recipes=['old','keep'].map(id=>({id,name:'Receta '+id,output:10,lines:[{ingredientId:'spinach',quantity:100,unit:'g'}],wastePercent:0,currentPrice:10000,targetPercent:30,marginMode:'margin',pricingBasis:'production',channelId:null,minutes:null,monthlyUnits:null,productionDate:'2026-12-01'}));
 server.state.operations.productions=['old','keep'].map(recipeId=>({id:recipeId,recipeId,output:10,parts:[{ingredientId:'no-longer-in-macro',quantity:100,unit:'g'}],cost:400,transferred:0}));
 const historical=structuredClone(server.state.operations.productions);
 await ready(page,'','gcobarf');await page.locator('.admin-sidebar [href="#costing"]').click();await expect(page.locator('[data-sheet-delete]')).toHaveCount(2);
 // A stale offline costing copy used to block this operation before Oracle saw it.
 await page.evaluate(async()=>{const w=window as any,i=w.OracleDb.identity(),key=i.endpoint+':'+i.context.user.business_id+':'+i.location+':'+i.context.user.id,row=await w.AllianceOffline.authStore.get(key);row.state.costing=null;await w.AllianceOffline.authStore.put(row);});
 await page.locator('[data-sheet-delete=old]').click();await page.locator('#systemMessageDialog [value=accept]').click();
 await expect(page.locator('[data-sheet-delete=old]')).toHaveCount(0);await expect(page.locator('#costingStatus')).toContainText('eliminado');
 expect(server.state.costing.model.recipes.map((r:any)=>r.id)).toEqual(['keep']);expect(server.state.operations.productions).toEqual(historical);expect(server.state.operations.ingredients).toHaveLength(0);
});

test('una compra antigua pendiente permite completar la factura y confirmar sin duplicarla',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='gcobarf';server.state.units.push({id:'g',dimension:'MASS',factor:1});await ready(page,'','gcobarf');await setOffline(page,server,true);
 await page.evaluate(async()=>{const w=window as any;await w.OracleDb.remote('operations_apply',{id:'legacy-purchase-command',command:'purchase_record',payload:{id:'legacy-purchase',invoiceNumber:'temporary',name:'Compra pendiente espinaca',quantity:200,unit:'g',total:4000}});
  const request=indexedDB.open('alliance-operational-v2',1),db=await new Promise<IDBDatabase>(resolve=>request.onsuccess=()=>resolve(request.result));
  await new Promise<void>((resolve,reject)=>{const tx=db.transaction('jobs','readwrite'),store=tx.objectStore('jobs'),get=store.getAll();get.onsuccess=()=>{for(const job of get.result)if(job.payload.command==='purchase_record'){delete job.payload.payload.invoiceNumber;store.put(job);}};tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
 });
 await setOffline(page,server,false);await page.evaluate(()=>void (window as any).AllianceOffline.flush());await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().conflicts)).toBe(1);
 await page.locator('#operationalSyncNotice button').click();await page.getByRole('button',{name:'Revisar este registro'}).click();await page.locator('#offlineReviewDialog [name=invoiceNumber]').fill('FV-RECUPERADA');await page.getByRole('button',{name:'Confirmar revisión'}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().pending)).toBe(0);
 expect(server.state.operations.purchases).toHaveLength(1);expect(server.state.operations.purchases[0].invoiceNumber).toBe('FV-RECUPERADA');expect(server.state.operations.ingredients.find((i:any)=>i.stage!=='seasoned').quantity).toBe(200);
});

test('reintentar una compra confirmada conserva su identificador sin volver a sumarla',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='gcobarf';server.state.units.push({id:'g',dimension:'MASS',factor:1});await ready(page,'','gcobarf');
 await page.evaluate(async()=>{const db=(window as any).OracleDb,payload={id:'confirmed-command',command:'purchase_record',payload:{id:'confirmed-purchase',name:'Espinaca confirmada',quantity:100,unit:'g',total:2000,invoiceNumber:'FV-UNICA'}};await db.remote('operations_apply',payload,'confirmed-command');await db.remote('operations_apply',payload,'confirmed-command');});
 expect(server.state.operations.purchases).toHaveLength(1);expect(server.state.operations.ingredients.find((i:any)=>i.stage!=='seasoned').quantity).toBe(100);
});

test('un error temporal del servidor conserva la compra para reintentar con el mismo identificador',async({page})=>{
 const server=await backend(page);await ready(page);server.httpError('operations_apply',503);
 expect(await page.evaluate(async()=>{try{await (window as any).OracleDb.remote('operations_apply',{id:'temporary-command',command:'purchase_record',payload:{id:'temporary-purchase',name:'Compra con error temporal',quantity:1,unit:'u',total:1000,invoiceNumber:'FV-TEMPORAL'}},'temporary-command');return '';}catch(e){return (e as Error).message;}})).toContain('503');
 expect(server.state.operations.purchases).toHaveLength(0);expect(await page.evaluate(()=>(window as any).AllianceOffline.status().pending)).toBeGreaterThan(0);
 await page.evaluate(async()=>await (window as any).AllianceOffline.flush());await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().pending)).toBe(0);expect(server.state.operations.purchases).toHaveLength(1);
});

test('recargar permite descartar un borrador confirmado y consultar el costeo real',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='gcobarf';
 server.state.costing.model.ingredients=[{id:'spinach',name:'Espinaca',unit:'g',quantity:1000,purchasePrice:4000,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}];
 server.state.costing.model.recipes=[{id:'recipe',name:'Receta',output:10,lines:[{ingredientId:'spinach',quantity:100,unit:'g'}],wastePercent:0,currentPrice:10000,targetPercent:30,marginMode:'margin',pricingBasis:'production',channelId:null,minutes:null,monthlyUnits:null,productionDate:'2026-12-01'}];
 await ready(page,'','gcobarf');await page.locator('.admin-sidebar [href="#costing"]').click();await expect(page.locator('[data-sheet-line="0"]')).toHaveValue('100');await page.locator('[data-sheet-line="0"]').fill('120');
 server.state.costing.model.recipes[0].output=17;server.state.costing.revision++;
 await page.locator('#costingReload').click();await page.locator('#systemMessageDialog [value=accept]').click();await expect(page.locator('[data-sheet-line="0"]')).toHaveValue('100');await expect(page.locator('[data-sheet-output]')).toContainText('17');
 expect(server.state.costing.model.recipes[0].lines[0].quantity).toBe(100);
});
