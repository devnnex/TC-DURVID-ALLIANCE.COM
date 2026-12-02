import {test,expect,type Page} from '@playwright/test';
import {backend,branch,product,user} from './helpers/operational-backend';
import {chooseWaiterTable,reviewWaiterOrder} from './helpers/waiter-flow';
import {ready} from './helpers/operational-backend';
async function login(page:Page,slug:string,view='admin.html#dashboard'){
 await page.goto('/negocios/'+slug+'/index.html');await page.evaluate(async()=>{await navigator.serviceWorker.ready;});const target=new URL('/negocios/'+slug+'/'+view,page.url());target.searchParams.set('branch',slug);await page.goto(target.href);
 await page.locator('#loginForm [name=username]').fill('tester');await page.locator('#loginForm [name=pin]').fill('test-password');await page.locator('#loginForm [type=submit]').click();
 await expect.poll(()=>page.evaluate(()=>(window as any).AllianceOffline?.status().lastSync)).not.toBeNull();
}
for(const slug of ['cocteleria','cafeteria'])test(slug+': admin abierto y PWA de mesero permanecen en sus interfaces al enviar',async({page,context})=>{
 const server=await backend(page);server.context.locations[0].slug=slug;await ready(page,'',slug);const adminUrl=page.url();
 server.context.is_owner=false;server.context.permissions[branch]=['products.read','service.read','service.write'];
 const waiter=await context.newPage();await waiter.emulateMedia({reducedMotion:'reduce'});await waiter.goto('/negocios/'+slug+'/index.html?branch='+slug);
 await waiter.locator('#loginForm [name=username]').fill('tester');await waiter.locator('#loginForm [name=pin]').fill('test-password');await waiter.locator('#loginForm [type=submit]').click();
 await expect(waiter.locator('#waiterApp')).toBeVisible();
 const manifestHref=await waiter.locator('link[rel=manifest]').getAttribute('href');expect(manifestHref).toBe('waiter.webmanifest');
 const waiterManifest=await (await waiter.request.get('/negocios/'+slug+'/'+manifestHref)).json();const adminManifest=await(await waiter.request.get('/negocios/'+slug+'/manifest.webmanifest')).json();
 expect(waiterManifest.id).not.toBe(adminManifest.id);expect(waiterManifest.start_url).toBe('./index.html');expect(adminManifest.start_url).toBe('./admin.html');
 await expect(waiter.locator('#waiterPanelLink')).toBeHidden();await chooseWaiterTable(waiter,'table-0');await waiter.locator('[data-product]').first().click();await reviewWaiterOrder(waiter);await waiter.locator('#sendWaiterOrder').click();
 await expect(waiter.locator('#waiterSuccessDialog')).toBeVisible();await expect(waiter.locator('#waiterSuccessDialog')).toContainText('¡Comanda enviada!',{timeout:15000});await waiter.locator('[data-success-next=tables]').click();
 await expect(waiter.locator('#waiterTablesStep')).toBeVisible();await expect(waiter.locator('.admin-sidebar')).toHaveCount(0);expect(new URL(waiter.url()).pathname).toBe('/negocios/'+slug+'/index.html');expect(page.url()).toBe(adminUrl);
 await waiter.reload();await expect(waiter.locator('#waiterTablesStep')).toBeVisible();await waiter.close();
});
for(const slug of ['cafeteria','cocteleria'])test(slug+': mesa primero, cantidades, revisión persistente y confirmación sin salir del mesero',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug=slug;server.context.is_owner=false;server.context.permissions[branch]=['products.read','service.read','service.write'];
 server.state.docs.table_sessions=[{id:'open',table_id:'table-2',status:'open'}];server.state.docs.session_items=[{id:'l',session_id:'open',quantity:1,unit_price:49098,status:'served'},{id:'cancelled',session_id:'open',quantity:1,unit_price:10000,status:'cancelled'}];
 await login(page,slug,'index.html');await expect(page.locator('#waiterTablesStep')).toBeVisible();await expect(page.locator('.waiter-layout')).toBeHidden();await expect(page.locator('[data-waiter-table="table-2"]')).toContainText('49.098');await expect(page.locator('[data-waiter-table="table-0"]')).toContainText('Libre');await expect(page.locator('#waiterPanelLink')).toBeHidden();
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'test-results/waiter-tables-'+slug+'.png',fullPage:true});
 await chooseWaiterTable(page,'table-2');await expect(page.locator('#waiterNotes')).toBeHidden();await expect(page.locator('.waiter-customer-registration')).toBeHidden();await expect(page.locator('#waiterReviewNext')).toBeDisabled();await page.locator('[data-product]').first().click();
 for(let i=0;i<3;i++)await page.getByRole('button',{name:'Aumentar Producto de prueba',exact:true}).click();await expect(page.locator('[data-quantity]')).toHaveValue('4');await expect(page.locator('#waiterTotal')).toContainText('40.000');await page.getByRole('button',{name:'Disminuir Producto de prueba',exact:true}).click();await expect(page.locator('[data-quantity]')).toHaveValue('3');
 await reviewWaiterOrder(page);await page.locator('[data-quantity]').fill('0');await page.locator('#sendWaiterOrder').click();await expect(page.locator('#waiterConsumptionDialog')).toBeVisible();await page.locator('[data-quantity]').fill('4');await expect(page.locator('.waiter-catalog')).toBeHidden();await expect(page.locator('#waiterNotes')).toBeVisible();await page.locator('#waiterNotes').fill('Bebidas primero');
 await page.reload();await expect(page.locator('#sendWaiterOrder')).toBeVisible();await expect(page.locator('[data-quantity]')).toHaveValue('4');await expect(page.locator('#waiterNotes')).toHaveValue('Bebidas primero');await page.screenshot({path:'test-results/waiter-review-'+slug+'.png',fullPage:true});for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 await page.locator('#sendWaiterOrder').click();await expect(page.locator('#waiterSuccessDialog')).toBeVisible();await expect(page.locator('#waiterSuccessDialog')).toContainText('¡Comanda enviada!',{timeout:15000});expect(new URL(page.url()).pathname).toBe('/negocios/'+slug+'/index.html');await page.screenshot({path:'test-results/waiter-success-'+slug+'.png'});
 await page.locator('[data-success-next=same]').click();await expect(page.locator('.waiter-catalog')).toBeVisible();await expect(page.locator('[data-waiter-current-table]')).toHaveText('M3');await expect(page.locator('#waiterCart')).toContainText('Tu pedido empieza aquí');await page.getByRole('button',{name:'Cerrar consumo y volver a mesas',exact:true}).click();await expect(page.locator('#waiterTablesStep')).toBeVisible();
 for(const width of [320,390,768]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 expect(server.state.docs.service_requests).toHaveLength(1);expect(server.state.docs.service_requests[0]).toMatchObject({actor_user_id:user,table_id:'table-2'});
});
for(const slug of ['cafeteria','cocteleria','gcobarf','sucursal'])test(slug+': enlaces y cambios de permisos nunca activan secciones no asignadas',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug=slug;server.context.is_owner=false;server.context.permissions[branch]=['inventory.read','products.read'];
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await login(page,slug,'admin.html?scan=qr-0#income');await expect(page.locator('#consumptionDialog')).toBeHidden();await expect(page.locator('[data-admin-section].section-active')).toHaveAttribute('data-admin-section','inventory');
 for(const hash of ['dashboard','customers','income','service','unknown']){await page.evaluate(hash=>location.hash=hash,hash);await expect(page).toHaveURL(/#inventory$/);await expect(page.locator('[data-admin-section].section-active')).toHaveAttribute('data-admin-section','inventory');}
 await page.evaluate(()=>{const w=window as any;w.OracleDb.identity().context.permissions[w.OracleDb.identity().location]=[];window.dispatchEvent(new CustomEvent('alliance-session-verified'));});await expect(page.locator('[data-admin-section].section-active')).toHaveAttribute('data-admin-section','users');await expect(page.locator('.admin-sidebar [href="#dashboard"]')).toBeHidden();
 // A malformed permission list must fail closed instead of falling back to Inicio.
 await page.evaluate(()=>{const w=window as any,original=w.OracleDb.user;w.OracleDb.user=()=>({...original(),permissions:undefined});window.dispatchEvent(new CustomEvent('alliance-session-verified'));});await expect(page.locator('#adminAccessNotice')).toBeVisible();await expect(page.locator('[data-admin-section].section-active')).toHaveCount(0);expect(errors).toEqual([]);
});
