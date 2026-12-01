import {test,expect} from '@playwright/test';
import {backend,ready,product,setOffline} from './helpers/operational-backend';

for(const slug of ['cocteleria','cafeteria','gcobarf'])test(slug+': una sesión existente consulta y edita los datos actuales de otro dispositivo',async({page,browser})=>{
  const server=await backend(page);server.context.locations[0].slug=slug;await ready(page,'',slug);
  const otherContext=await browser.newContext({serviceWorkers:browser.browserType().name()==='webkit'?'block':'allow'});try{
    await server.attach(otherContext);const other=await otherContext.newPage();await ready(other,'',slug);
    await other.evaluate(async id=>{const db=(window as any).OracleDb;const result=await db.from('menu_items').update({name:'Nombre compartido'}).eq('id',id);if(result.error)throw Error(result.error.message);},product);
    const actual=await page.evaluate(async id=>{const db=(window as any).OracleDb;const snapshot=await db.remote('operations_snapshot');const query=await db.from('menu_items').select().eq('id',id);return {snapshot:snapshot.docs.menu_items.find((r:any)=>r.id===id).name,query:query.data[0].name};},product);
    expect(actual).toEqual({snapshot:'Nombre compartido',query:'Nombre compartido'});
    await page.evaluate(async id=>{const result=await (window as any).OracleDb.from('menu_items').update({description:'Editado desde otra sesión'}).eq('id',id);if(result.error)throw Error(result.error.message);},product);
    expect(server.state.docs.menu_items[0]).toMatchObject({name:'Nombre compartido',description:'Editado desde otra sesión'});
    expect(await page.evaluate(()=>(window as any).AllianceOffline.status().pending)).toBe(0);
  }finally{await otherContext.close();}
});

test('los errores HTTP del servidor se muestran sin sustituirlos silenciosamente por datos locales',async({page})=>{
  const server=await backend(page);await ready(page);server.httpError('getAdminSnapshot',503);
  expect(await page.evaluate(async()=>{try{await (window as any).OracleDb.remote('getAdminSnapshot');return 'sin error';}catch(e){return (e as Error).message;}})).toContain('503');
});

test('el factor de venta divide por un porcentaje de hasta 100 y el asistente deja visible la sincronización',async({page})=>{
  await backend(page);await ready(page);await page.setViewportSize({width:390,height:844});
  await page.locator('a[href="#costing"]').click();await expect(page.locator('#costingReload')).toBeEnabled();
  await page.getByRole('button',{name:'Recetas del Excel',exact:true}).click();await page.locator('[data-j-template="excel-1"]').click();
  const factor=page.locator('[data-j-path="sheet.factorPercent"]');await expect(factor).toHaveAttribute('data-j-max','100');await factor.fill('50');
  const ratio=await page.evaluate(()=>{const m=(window as any).AllianceJespresso;const t=structuredClone((window as any).JespressoTemplates[0]);m.upgrade(t.recipe.sheet);t.recipe.sheet.factorPercent=50;const c=m.calculate({ingredients:t.ingredients},t.recipe);return c.worksheet.saleBase/c.cost;});expect(ratio).toBe(2);
  const launcher=await page.getByRole('button',{name:'Abrir asistente IA Olivia'}).boundingBox(),notice=await page.locator('#operationalSyncNotice').boundingBox();expect(launcher).not.toBeNull();expect(notice).not.toBeNull();expect(launcher!.y+launcher!.height).toBeLessThan(notice!.y);
  await factor.fill('101');await page.locator('#costingSave').click();expect(await factor.evaluate((el:HTMLInputElement)=>el.validity.valid)).toBe(false);
});
