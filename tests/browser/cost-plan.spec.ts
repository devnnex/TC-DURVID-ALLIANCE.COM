import {test,expect,type Page} from '@playwright/test';
import {backend,ready,product} from './helpers/operational-backend';

async function sharedRefreshFixture(page:Page){
 const server=await backend(page);server.context.locations[0].slug='cafeteria';server.state.units.push({id:'g',dimension:'MASS',factor:1});
 server.state.operations.ingredients=[{id:'raw',name:'Harina',unit:'g',stage:'raw',quantity:1000,unitCost:10,minStock:0,revision:1}];await ready(page,'','cafeteria');
 const model=await page.evaluate(()=>{const w=window as any,m=w.AllianceCosting.empty();m.channels=[{id:'direct',name:'Directa',salesPercent:0,paymentPercent:0,flatFee:0,feeBase:'net'}];m.ingredients=[{id:'i',stockId:'raw',name:'Harina',unit:'g',quantity:1000,purchasePrice:10000,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}];m.recipes=[{id:'recipe',name:'Receta de prueba',size:'',category:'Productos',output:4,wastePercent:0,minutes:null,monthlyUnits:null,currentPrice:null,targetPercent:0,marginMode:'margin',pricingBasis:'production',channelId:'direct',sheet:{...w.AllianceJespresso.defaults(),date:'2026-11-14'},lines:[{ingredientId:'i',quantity:400,unit:'g',stage:'batch'}]}];return m;});server.state.costing={model,revision:1,approved:[],history:[]};
 await page.locator('.admin-sidebar [href="#costing"]').click();await page.locator('[data-j-select]').selectOption('recipe');await expect(page.locator('[data-j-path=name]')).toHaveValue('Receta de prueba');return server;
}

test('una respuesta compartida retrasada no sobreescribe la edición ni absorbe el intento de publicar',async({page})=>{
 const server=await sharedRefreshFixture(page);let release!:()=>void,entered!:()=>void;const wait=new Promise<void>(resolve=>release=resolve),started=new Promise<void>(resolve=>entered=resolve);let armed=true;
 await page.route(/\/api\/v1\/(?:file\/)?rpc$/,async route=>{const request=route.request().postDataJSON();if(!armed||request.body?.action!=='costing_load')return route.fallback();armed=false;entered();await wait;await route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,data:{value:structuredClone(server.state.costing)}})});});
 server.state.costing.model.recipes[0].name='Nombre cambiado remotamente';server.state.costing.revision=2;
 await page.evaluate(()=>document.dispatchEvent(new CustomEvent('alliance-shared-changed',{detail:{revision:'remote-2'}})));await started;
 await expect(page.locator('[data-j-path=name]')).toBeEnabled();await page.locator('[data-j-path=name]').fill('Mi borrador durante la consulta');await page.getByRole('spinbutton',{name:'Costo gerencial total (%)',exact:true}).fill('');
 const response=page.waitForResponse(r=>{try{return r.request().postDataJSON().body?.action==='costing_load';}catch{return false;}});release();await response;await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await expect(page.locator('[data-j-path=name]')).toHaveValue('Mi borrador durante la consulta');await expect(page.getByRole('spinbutton',{name:'Costo gerencial total (%)',exact:true})).toHaveValue('');
 await page.getByRole('button',{name:'Agregar al menú digital',exact:true}).click();await expect(page.locator('#costingStatus')).toContainText('borrador se conserva');expect(server.state.costing.model.recipes[0].name).toBe('Nombre cambiado remotamente');await expect(page.locator('[data-j-path=name]')).toHaveValue('Mi borrador durante la consulta');
});

test('gerencial vacío equivale a cero y un aviso compartido no pierde el click de publicar',async({page})=>{
 const server=await sharedRefreshFixture(page);await page.getByRole('spinbutton',{name:'Costo gerencial total (%)',exact:true}).fill('');await page.evaluate(()=>document.dispatchEvent(new CustomEvent('alliance-shared-changed',{detail:{revision:'shared'}})));
 await page.getByRole('button',{name:'Agregar al menú digital',exact:true}).click();await expect(page.locator('#inventoryDialog')).toBeVisible();await expect(page.locator('#inventoryForm [type=submit]')).toBeEnabled();await expect.poll(()=>server.state.costing.model.recipes[0].sheet.management.map((v:any)=>v.percent)).toEqual([0,0,0]);
});

test('el plan conserva el campo, cursor y cambios al abrirse el teclado o redimensionar',async({page})=>{
 await sharedRefreshFixture(page);await page.locator('.admin-sidebar [href="#income"]').click();await page.locator('#openSalesStatistics').click();await page.locator('#ss-tab-plan').click();
 const field=page.getByRole('textbox',{name:'Concepto mensual 1',exact:true});await field.fill('Inversión del negocio');await field.evaluate((el:HTMLInputElement)=>{el.setSelectionRange(2,6);(window as any).__planField=el;});
 await page.evaluate(()=>window.dispatchEvent(new Event('resize')));await expect(field).toBeFocused();await expect(field).toHaveValue('Inversión del negocio');expect(await field.evaluate((el:HTMLInputElement)=>[el===(window as any).__planField,el.selectionStart,el.selectionEnd])).toEqual([true,2,6]);
 await page.locator('#ss-tab-summary').click();await page.locator('#ss-tab-plan').click();await expect(field).toHaveValue('Inversión del negocio');
});

test('el plan vuelve a permitir corregir y reintentar tras cambiar de vista durante un rechazo',async({page})=>{
 await sharedRefreshFixture(page);await page.locator('.admin-sidebar [href="#income"]').click();await page.locator('#openSalesStatistics').click();await page.locator('#ss-tab-plan').click();await expect(page.locator('[data-cp-select]')).toBeVisible();
 await page.getByRole('spinbutton',{name:'Valor mensual de Recuperación de capital',exact:true}).fill('5000');
 let release!:()=>void,held=false;const gate=new Promise<void>(resolve=>release=resolve);
 await page.route(/\/api\/v1\/(?:file\/)?rpc$/,async route=>{if(route.request().postDataJSON().body?.action!=='costing_save')return route.fallback();held=true;await gate;await route.fulfill({contentType:'application/json',body:JSON.stringify({status:409,data:{error:{message:'Conflicto de prueba en el plan.'}}})});});
 await page.getByRole('button',{name:'Guardar plan mensual',exact:true}).click();await expect.poll(()=>held).toBe(true);
 try{await page.locator('#ss-tab-summary').click();await page.locator('#ss-tab-plan').click();await expect(page.getByRole('spinbutton',{name:'Valor mensual de Recuperación de capital',exact:true})).toBeDisabled();}finally{release();}
 await expect(page.locator('[data-cp-status]')).toContainText('Conflicto de prueba');await expect(page.getByRole('spinbutton',{name:'Valor mensual de Recuperación de capital',exact:true})).toBeEnabled();await expect(page.getByRole('spinbutton',{name:'Valor mensual de Recuperación de capital',exact:true})).toHaveValue('5000');
});

for(const slug of ['cafeteria','cocteleria'])test(slug+': costeo amplio, gerencial único y plan mensual compartido sin perder borradores',async({page})=>{
 test.setTimeout(90000);await page.clock.setFixedTime(new Date('2026-11-14T22:00:00Z'));const server=await backend(page);server.context.locations[0].slug=slug;
 server.state.sales=[{id:'sale',sessionId:'s',number:'FV-1',createdAt:'2026-11-10T16:00:00Z',saleChannel:'walk_in',table:'Venta individual',totals:{subtotal:10000,discount:1000,tax:0,serviceFee:0,tip:0,total:9000},payments:[{method:'cash',amount:9000}],items:[{id:'l1',menu_item_id:product,item_name:'Producto anterior',quantity:1,unit_price:10000,unit_cost:1000}]}];
 await ready(page,'',slug);
 const model=await page.evaluate(()=>{const w=window as any,m=w.AllianceCosting.empty();m.channels=[{id:'direct',name:'Directa',salesPercent:0,paymentPercent:0,flatFee:0,feeBase:'net'}];m.ingredients=[{id:'i',name:'Harina',unit:'g',quantity:1000,purchasePrice:10000,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}];m.recipes=[{id:'recipe',name:'Receta mensual',size:'',category:'Productos',output:4,wastePercent:0,minutes:null,monthlyUnits:null,currentPrice:null,targetPercent:0,marginMode:'margin',pricingBasis:'production',channelId:'direct',sheet:{...w.AllianceJespresso.defaults(),date:'2026-11-14'},lines:[{ingredientId:'i',quantity:400,unit:'g',stage:'batch'}]}];return m;});server.state.costing={model,revision:1,approved:[],history:[]};server.state.operations.recipes=[{id:'link',productId:product,recipeId:'recipe',name:'Receta mensual',managed:true,salePortions:1,mappings:[],lines:[]}];
 await page.locator('.admin-sidebar [href="#costing"]').click();await page.locator('[data-j-select]').selectOption('recipe');await expect(page.locator('[data-j-path=name]')).toHaveValue('Receta mensual');await expect(page.locator('#jespressoRecipe .jr-side')).toHaveCount(0);await expect(page.locator('.jr-workbook-wide')).toBeVisible();const cost=await page.locator('[data-j-result=cost]').textContent();
 await page.getByRole('spinbutton',{name:'Costo gerencial total (%)',exact:true}).fill('15');await expect(page.locator('[data-j-result=cost]')).toHaveText(cost!);await page.locator('.jr-management-info summary').hover();await expect(page.getByRole('tooltip')).toContainText('Mantenimiento de equipos');await expect(page.getByRole('tooltip')).toContainText('5 %');
 await page.getByRole('spinbutton',{name:'Costo gerencial total (%)',exact:true}).fill('24');await page.locator('#costingSave').click();await expect.poll(()=>server.state.costing.model.recipes[0].sheet.management.map((v:any)=>v.percent)).toEqual([8,8,8]);await page.locator('[data-j-path=name]').fill('Borrador que se conserva');
 await page.locator('.admin-sidebar [href="#income"]').click();await page.locator('#openSalesStatistics').click();await page.locator('#ss-tab-plan').click();await expect(page.locator('[data-cp-select]')).toBeVisible();await expect(page.locator('[data-cp-indicators]')).toContainText('9.000');await expect(page.locator('[data-cp-indicators]')).toContainText('Elige fechas de un solo mes');
 // A shared read may finish after someone starts typing into the monthly plan.
 let release!:()=>void,held=false;const gate=new Promise<void>(resolve=>release=resolve);
 server.state.costing.model.recipes[0].sheet.closingDays=25;server.state.costing.revision++;
 await page.route(/\/api\/v1\/(?:file\/)?rpc$/,async route=>{if(!held&&route.request().postDataJSON().body?.action==='costing_load'){held=true;await gate;}await route.fallback();});
 await page.getByRole('button',{name:'Actualizar plan',exact:true}).click();await expect.poll(()=>held).toBe(true);
 const loaded=page.waitForResponse(r=>{try{return r.request().postDataJSON().body?.action==='costing_load';}catch{return false;}});
 try{await page.getByRole('spinbutton',{name:'Valor mensual de Recuperación de capital',exact:true}).fill('125000');}finally{release();}
 await loaded;await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await expect(page.getByRole('spinbutton',{name:'Valor mensual de Recuperación de capital',exact:true})).toHaveValue('125000');
 let saveRelease!:()=>void,saveHeld=false;const saveGate=new Promise<void>(resolve=>saveRelease=resolve);
 await page.route(/\/api\/v1\/(?:file\/)?rpc$/,async route=>{if(!saveHeld&&route.request().postDataJSON().body?.action==='costing_save'){saveHeld=true;await saveGate;}await route.fallback();});
 await page.getByRole('button',{name:'Guardar plan mensual',exact:true}).click();await expect.poll(()=>saveHeld).toBe(true);
 try{await expect(page.getByRole('spinbutton',{name:'Valor mensual de Recuperación de capital',exact:true})).toBeDisabled();await expect(page.locator('[data-cp-select]')).toBeDisabled();await expect(page.getByRole('button',{name:'Actualizar plan',exact:true})).toBeDisabled();}finally{saveRelease();}
 await expect.poll(()=>server.state.costing.model.recipes[0].sheet.operating[0].amount).toBe(125000);await expect(page.locator('[data-cp-status]')).toContainText('guardado');expect(server.state.costing.model.recipes[0].name).toBe('Receta mensual');expect(server.state.costing.model.recipes[0].sheet.closingDays).toBe(25);
 await page.setViewportSize({width:390,height:844});await expect(page.locator('#ss-tab-plan')).toBeVisible();const bounds=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth,stage:document.querySelector('#statisticsStage')!.getBoundingClientRect().width}));expect(bounds.width).toBeLessThanOrEqual(bounds.viewport);expect(bounds.stage).toBeGreaterThan(280);await page.locator('#statisticsStage').evaluate(e=>e.scrollTop=0);await page.screenshot({path:'test-results/cost-plan-'+slug+'.png',animations:'disabled'});
 await page.locator('[data-ss-action=back]').click();await page.locator('.admin-sidebar [href="#costing"]').click({force:true});await expect(page.locator('[data-j-path=name]')).toHaveValue('Borrador que se conserva');await page.locator('#costingSave').click();await expect.poll(()=>server.state.costing.model.recipes[0].name).toBe('Borrador que se conserva');expect(server.state.costing.model.recipes[0].sheet.operating[0].amount).toBe(125000);
});
