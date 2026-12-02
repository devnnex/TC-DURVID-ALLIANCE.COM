import {test,expect} from '@playwright/test';
import {backend,ready,product} from './helpers/operational-backend';
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

test('entrega sin pagar, cobra después y limpia el calendario conservando la venta',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const server=await backend(page);server.context.locations[0].slug='gcobarf';await ready(page,'','gcobarf');
 server.state.operations.customers=[{id:'ana',name:'Ana Pérez',active:true,revision:1}];
 server.state.docs.table_sessions=[{id:'delivery',delivery_date:day(),delivery_time:'09:30',customer_id:'ana',payer_name:'Ana Pérez',status:'open',sale_channel:'walk_in',table_id:null}];
 server.state.docs.session_items=[{id:'line',session_id:'delivery',menu_item_id:product,item_name:'Producto de prueba',quantity:2,unit_price:10000,status:'confirmed'}];
 server.state.stock[product].stock=8;server.state.operations.deliveryHolds=[{id:'delivery',products:{[product]:2}}];
 await page.evaluate(async()=>{await (window as any).AllianceOffline.prime(true);});
 await page.locator('[data-delivery-day="'+day()+'"]').click();const dialog=page.locator('#deliveryDialog'),card=dialog.locator('[data-delivery-card]');
 await card.locator('[data-delivery-deliver]').click();await page.locator('#systemMessageDialog [value=accept]').click();
 await expect(card.locator('[data-delivery-state]')).toHaveText('Entregado');await expect(card).toContainText('Pendiente de pago');expect(server.state.stock[product].stock).toBe(8);
 await page.screenshot({path:'.tools/interaction-preview/gcobarf-delivered-'+test.info().project.name+'.png'});
 await expect(card.locator('[data-delivery-open]')).toHaveCount(0);await expect(card.locator('[data-customer-charge]')).toHaveCount(0);
 await dialog.getByRole('button',{name:'Cobrar',exact:true}).click();await expect(page.locator('#paymentDialog')).toBeVisible();
 await page.locator('#paymentForm button[value=save]').click();await expect(page.locator('#paymentDialog')).toBeHidden();
 expect(server.state.stock[product].stock).toBe(8);expect(server.state.sales).toHaveLength(1);
 await page.locator('[data-delivery-day="'+day()+'"]').click();await expect(card).toContainText('Pagado');await expect(card.locator('[data-delivery-state]')).toHaveText('Entregado');await dialog.locator('[data-delivery-close]').click();
 await page.locator('[data-delivery-clear]').click();await page.locator('#systemMessageDialog [value=accept]').click();
 await expect.poll(()=>server.state.docs.table_sessions[0].calendar_hidden).toBe(true);await page.locator('#systemMessageDialog [value=accept]').click();
 await expect(page.locator('[data-delivery-count]')).toHaveCount(0);expect(server.state.sales).toHaveLength(1);expect(server.state.stock[product].stock).toBe(8);expect(errors).toEqual([]);
 await page.screenshot({path:'.tools/interaction-preview/gcobarf-delivery-'+test.info().project.name+'.png'});
});

test('la venta de GCoBarF usa selector, cantidad y confirmar selección',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='gcobarf';await ready(page,'','gcobarf');
 server.state.operations.customers=[{id:'ana',name:'Ana Pérez',active:true,revision:1}];
 server.state.docs.table_sessions=[{id:'delivery',delivery_date:day(),delivery_time:'10:00',customer_id:'ana',payer_name:'Ana Pérez',status:'open',sale_channel:'walk_in',table_id:null}];
 await page.evaluate(async()=>{await (window as any).AllianceOffline.prime(true);});await page.locator('[data-delivery-day="'+day()+'"]').click();await page.locator('[data-delivery-open]').click();
 await expect(page.locator('#consumptionDialog')).toBeVisible();await expect(page.locator('#consumptionCatalog')).toHaveCount(0);
 await page.locator('#consumptionProductSearch').fill('Producto');await page.locator('[data-consumption-product]').first().click();
 await expect(page.locator('#consumptionForm [name=quantity]')).toBeVisible();await page.locator('#consumptionForm [name=quantity]').fill('2');
 await page.locator('#consumptionSubmitButton').click();await expect(page.locator('#consumptionDialog')).toBeHidden();
 await expect.poll(()=>server.state.docs.session_items.length).toBe(1);expect(server.state.docs.session_items[0].quantity).toBe(2);expect(server.state.stock[product].stock).toBe(4998);
});

test('costeo inicia en recetas guardadas y abre la hoja con Nuevo producto',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='gcobarf';
 server.state.units.push({id:'g',name:'Gramos',dimension:'MASS',factor:1});server.state.costing.model.ingredients=[{id:'i',name:'Pollo',unit:'g',quantity:1,purchasePrice:1000,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}];
 server.state.costing.model.channels=[{id:'direct',name:'Directo',salesPercent:0,paymentPercent:0,flatFee:0,feeBase:'net'}];
 server.state.costing.model.recipes=[{id:'saved',name:'Pollo guardado',productType:'Pollo',productionDate:day(),output:10,productionRows:[{name:'Pollo guardado',quantity:10}],lines:[{ingredientId:'i',quantity:10,initialQuantity:10,unit:'g'}],pricingBasis:'production',currentPrice:3000,targetPercent:30,marginMode:'margin',channelId:'direct',minutes:null,monthlyUnits:null}];server.state.costing.revision=1;
 await ready(page,'','gcobarf');
 await page.locator('.admin-sidebar [href="#costing"]').click();await expect(page.locator('#costingReload')).toBeEnabled();
 await expect(page.locator('.cost-saved-first-head h3')).toHaveText('Recetas guardadas');await expect(page.locator('#costBody')).toHaveCount(0);
 await expect(page.locator('[data-sheet-open=saved]')).toBeVisible();await page.locator('[data-sheet-open=saved]').click();await expect(page.locator('#costBody')).toBeVisible();await page.locator('[data-cost-library]').click();
 await page.locator('[data-sheet-editor=recipes]').click();await expect(page.locator('#costBody')).toBeVisible();await expect(page.locator('[data-cost-library]')).toBeVisible();
 await page.locator('[data-cost-library]').click();await expect(page.locator('#costBody')).toHaveCount(0);await expect(page.locator('[data-cost-resume]')).toBeVisible();
 await page.locator('[data-cost-resume]').click();await expect(page.locator('#costBody')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('el aviso del pedido muestra el detalle y abre el día del calendario',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug='gcobarf';await ready(page,'','gcobarf');
 await page.evaluate(async date=>{const w=window as any,original=w.OracleDb.networkPos;w.OracleDb.networkPos=function(action:string,...args:any[]){return action==='stock_alert_feed'?Promise.resolve({configured:false,alerts:[],events:[{id:'notice',kind:'gcobarf-order-scheduled',customerName:'Ana Pérez',sessionId:'delivery',deliveryDate:date,deliveryTime:'09:30',items:[{name:'Pollo',quantity:3},{name:'Res',quantity:2}],total:50000,at:new Date().toISOString()}]}):original.call(this,action,...args);};await w.AllianceStockInbox.refresh();},day());
 await page.locator('#stockAlertHomeBell').click();const notice=page.locator('.stock-order-notice');await expect(notice).toContainText('Ana Pérez');await expect(notice).toContainText('3 ×');await expect(notice).toContainText('Res');await expect(notice).toContainText('50.000');await expect(notice).toContainText('09:30');
 await page.screenshot({path:'.tools/interaction-preview/gcobarf-order-notice-'+test.info().project.name+'.png'});
 await notice.locator('[data-stock-order]').click();await expect(page.locator('#deliveryDialog')).toBeVisible();expect(await page.evaluate(()=>(window as any).GcobarfCalendar.selectedDate())).toBe(day());
});
