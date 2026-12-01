import {test,expect} from '@playwright/test';
import {backend,ready,product,sell,setOffline} from './helpers/operational-backend';

for(const slug of ['cocteleria','cafeteria','gcobarf'])test(slug+': una compra usa la respuesta confirmada sin descargas adicionales',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug=slug;await ready(page,'',slug);
 await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+1000));
 await page.evaluate(async()=>{await (window as any).AllianceOffline.confirm();await (window as any).OracleDb.remote('costing_load');await (window as any).OracleDb.remote('get_inventory_movements');});
 const before=server.counts().actions,start=Date.now();
 const result=await page.evaluate(async()=>{const w=window as any,id=crypto.randomUUID();const r=await w.OracleDb.remote('operations_apply',{id,command:'purchase_record',payload:{id:crypto.randomUUID(),name:'Compra fluida',invoiceNumber:'FV-RAPIDA',quantity:1,unit:'u',total:1000}},id);return {complete:!!r.model&&!!r.docs,pending:w.AllianceOffline.status().pending};});
 const after=server.counts().actions,delta=Object.fromEntries(Object.entries(after).map(([key,n])=>[key,n-(before[key]||0)]).filter(([,n])=>n));
 console.log(JSON.stringify({slug,ms:Date.now()-start,requests:delta,result}));
 expect(server.state.operations.purchases.some((p:any)=>p.name==='Compra fluida')).toBe(true);expect(result.pending).toBe(0);
 expect(result.complete).toBe(true);expect(delta.operations_apply).toBe(1);expect(delta.operations_snapshot||0).toBe(0);expect(delta.costing_load||0).toBe(0);expect(delta.get_inventory_movements||0).toBe(0);
});

test('volver a secciones valida la version y descarga de nuevo solo cuando cambia Oracle',async({page})=>{
 const server=await backend(page);await ready(page);await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+1000));await page.evaluate(async()=>await (window as any).OracleDb.remote('operations_snapshot'));
 const before=server.counts().snapshots;await page.evaluate(async()=>{for(let i=0;i<4;i++)await (window as any).OracleDb.remote('operations_snapshot');});expect(server.counts().snapshots).toBe(before);
 server.state.docs.menu_items[0].name='Nombre actualizado desde otro equipo';const name=await page.evaluate(async()=>{const s=await (window as any).OracleDb.remote('operations_snapshot');return s.docs.menu_items[0].name;});expect(name).toBe('Nombre actualizado desde otro equipo');expect(server.counts().snapshots-before).toBe(1);
});

test('una respuesta antigua no reemplaza el estado nuevo ni bloquea su descarga',async({page})=>{
 const server=await backend(page);await ready(page);await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+1000));let release!:()=>void,held=false;const gate=new Promise<void>(resolve=>release=resolve),old=server.coreSnapshot();
 await page.route(/\/api\/v1\/(?:file\/)?rpc$/,async route=>{if(!held&&route.request().postDataJSON().body?.action==='operations_snapshot'){held=true;await gate;await route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,data:{value:old}})});}else await route.fallback();});
 try{await page.evaluate(()=>{(window as any).olderFrame=(window as any).AllianceOffline.prime(true);});await expect.poll(()=>held).toBe(true);server.state.docs.menu_items[0].name='Estado mas reciente';
  expect(await page.evaluate(async()=>{const s=await (window as any).OracleDb.remote('operations_snapshot');return s.docs.menu_items[0].name;})).toBe('Estado mas reciente');
 }finally{release();}
 await page.evaluate(async()=>await (window as any).olderFrame);expect(await page.evaluate(async()=>{const w=window as any,i=w.OracleDb.identity(),key=i.endpoint+':'+i.context.user.business_id+':'+i.location+':'+i.context.user.id;return (await w.AllianceOffline.authStore.get(key)).state.docs.menu_items[0].name;})).toBe('Estado mas reciente');
});

test('las lecturas no esperan el mantenimiento ni las tareas de sincronizacion',async({page})=>{
 const server=await backend(page);await ready(page);await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+1000));
 let release!:()=>void,held=false;const gate=new Promise<void>(resolve=>release=resolve);
 await page.route(/\/api\/v1\/(?:file\/)?rpc$/,async route=>{if(route.request().postDataJSON().body?.action==='operations_snapshot'){held=true;await gate;}await route.fallback();});
 try{
  await page.evaluate(()=>{(window as any).backgroundPrime=(window as any).AllianceOffline.prime(true);});await expect.poll(()=>held).toBe(true);
  const read=await page.evaluate(async()=>{const value=await (window as any).OracleDb.remote('costing_load');return value.revision;});expect(read).toBe(server.state.costing.revision);
 }finally{release();}
});

test('dos ediciones seguidas usan las versiones confirmadas sin recargar la sucursal',async({page})=>{
 const server=await backend(page);await ready(page);await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+1000));const before=server.counts().snapshots;
 const errors=await page.evaluate(async id=>{const db=(window as any).OracleDb,a=await db.from('menu_items').update({name:'Edicion confirmada'}).eq('id',id),b=await db.from('menu_items').update({description:'Segunda edicion'}).eq('id',id);return [a.error?.message||'',b.error?.message||''];},product);
 expect(errors).toEqual(['','']);expect(server.state.docs.menu_items[0]).toMatchObject({name:'Edicion confirmada',description:'Segunda edicion'});expect(server.counts().snapshots).toBe(before);
});

test('una venta confirmada deja existencias correctas al perder internet inmediatamente',async({page})=>{
 const server=await backend(page);server.state.operations.seasonedVersion=1;server.state.units.push({id:'g',dimension:'MASS',factor:1});server.state.stock[product].stock=0;
 server.state.operations.ingredients=[{id:'prepared',name:'Ingrediente preparado',unit:'g',stage:'seasoned',quantity:20,unitCost:10,minStock:0,revision:1}];server.state.operations.recipes=[{id:product,productId:product,recipeId:'recipe',managed:true,lines:[{ingredientId:'prepared',quantity:10,unit:'g'}]}];
 await ready(page);await sell(page);await setOffline(page,server,true);await sell(page);await expect(sell(page)).rejects.toThrow();
 const local=await page.evaluate(async()=>await (window as any).OracleDb.remote('operations_snapshot'));expect(local.model.ingredients[0].quantity).toBe(0);expect(local.sales).toHaveLength(2);expect(server.state.sales).toHaveLength(1);
 await setOffline(page,server,false);await page.evaluate(async()=>await (window as any).AllianceOffline.flush());await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline.status().pending)).toBe(0);expect(server.state.sales).toHaveLength(2);expect(server.state.operations.ingredients[0].quantity).toBe(0);
});

test('reintentar una venta conserva el recibo y devuelve el inventario actual',async({page})=>{
 const server=await backend(page);await ready(page);
 await page.evaluate(async productId=>{const w=window as any,id=crypto.randomUUID();w.retrySale={id,payload:{invoice:{id,sessionId:'walk-'+id,number:'RETRY-'+id,saleChannel:'walk_in',table:'Venta individual',createdAt:new Date().toISOString(),items:[{id:crypto.randomUUID(),menu_item_id:productId,item_name:'Producto de prueba',quantity:1,unit_price:10000}],totals:{subtotal:10000,total:10000,discount:0,tax:0,serviceFee:0,tip:0},payments:[{method:'transfer',amount:10000}]}}};await w.OracleDb.remote('record_sale',w.retrySale.payload,id);},product);
 server.state.stock[product].stock-=10;
 const stock=await page.evaluate(async()=>{const w=window as any,r=await w.OracleDb.remote('record_sale',w.retrySale.payload,w.retrySale.id);return r.items[0].stock;});expect(stock).toBe(4989);expect(server.state.sales).toHaveLength(1);
});
