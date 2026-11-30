import {test,expect,type Page} from '@playwright/test';
import {backend} from './helpers/operational-backend.js';
async function login(page:Page,branch='cocteleria'){
 const server=await backend(page);server.context.locations[0].slug=branch;
 await page.goto('/negocios/'+branch+'/admin.html');
 await expect(page.getByRole('button',{name:'Abrir asistente IA Olivia'})).toBeHidden();
 await page.locator('#loginForm [name=username]').fill('tester');await page.locator('#loginForm [name=pin]').fill('test-password');await page.locator('#loginForm button[type=submit]').click();
 await expect(page.getByRole('button',{name:'Abrir asistente IA Olivia'})).toBeVisible();
 return server;
}
test('responde con contexto del negocio, conserva el hilo y navega a una sección real',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await login(page);
 const requests:any[]=[];
 await page.route('**/rpc',async route=>{
  const req=route.request().postDataJSON();if(req.path!=='/assistant/chat')return route.fallback();requests.push(req);
  await route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,data:{answer:'En **Ventas** puedes abrir Estadísticas.\n\nElige el período que deseas revisar.',sections:['income','not-real','javascript:alert(1)']}})});
 });
 await page.getByRole('button',{name:'Abrir asistente IA Olivia'}).click();
 const dialog=page.getByRole('dialog',{name:'Olivia IA'});await expect(dialog).toBeVisible();
 await dialog.getByRole('textbox',{name:'Tu pregunta para Olivia'}).fill('¿Dónde veo mis ventas?');await dialog.getByRole('button',{name:'Enviar pregunta'}).click();
 await expect(dialog.locator('.message.assistant')).toContainText('Estadísticas');
 expect(requests[0].body.branch).toBe('cocteleria');expect(requests[0].body.sections).toContain('income');expect(requests[0].access_token).toBeTruthy();
 await dialog.getByRole('textbox',{name:'Tu pregunta para Olivia'}).fill('¿Y cómo cambio el período?');await dialog.getByRole('button',{name:'Enviar pregunta'}).click();
 await expect(dialog.locator('.message.assistant')).toHaveCount(2);expect(requests[1].body.messages.map((m:any)=>m.role)).toEqual(['user','assistant','user']);
 await expect(dialog.locator('.section-link')).toHaveCount(2);
 await dialog.getByRole('button',{name:'Ir a Ventas ↗'}).last().click();await expect(dialog).toBeHidden();await expect(page).toHaveURL(/#income$/);
 expect(errors).toEqual([]);
});
for(const branch of ['cafeteria','cocteleria','gcobarf'])test(`presentación adaptable y conversación nueva en ${branch}`,async({page})=>{
 await login(page,branch);await page.getByRole('button',{name:'Abrir asistente IA Olivia'}).click();const dialog=page.getByRole('dialog',{name:'Olivia IA'});
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:844});await expect(dialog).toBeVisible();
  const box=await dialog.boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(width+1);expect(box!.height).toBeLessThanOrEqual(845);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:`test-results/olivia-${branch}-mobile.png`});
 await page.setViewportSize({width:1440,height:900});await page.screenshot({path:`test-results/olivia-${branch}-desktop.png`});
 await dialog.getByRole('textbox',{name:'Tu pregunta para Olivia'}).fill('Mi borrador');await dialog.getByRole('button',{name:'Nueva conversación'}).click();await expect(dialog.getByRole('textbox')).toHaveValue('');
 await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(page.getByRole('button',{name:'Abrir asistente IA Olivia'})).toBeFocused();
});
test('muestra errores, permite reintentar y presenta la respuesta como texto seguro',async({page})=>{
 await login(page);let count=0;
 await page.route('**/rpc',async route=>{
  const req=route.request().postDataJSON();if(req.path!=='/assistant/chat')return route.fallback();count++;
  await route.fulfill({contentType:'application/json',body:JSON.stringify(count===1?{status:503,data:{error:{code:'ASSISTANT_UNAVAILABLE',message:'Servicio temporalmente no disponible.'}}}:{status:200,data:{answer:'<img src=x onerror="window.injected=true">\n\nPuedo explicarte el inventario.',sections:['inventory','users-forged']}})});
 });
 await page.getByRole('button',{name:'Abrir asistente IA Olivia'}).click();const dialog=page.getByRole('dialog',{name:'Olivia IA'});
 await dialog.getByRole('textbox').fill('Explícame el inventario');await dialog.getByRole('button',{name:'Enviar pregunta'}).click();await expect(dialog.locator('.feedback')).toContainText('Servicio temporalmente no disponible');
 await dialog.getByRole('button',{name:'Reintentar'}).click();await expect(dialog.locator('.message.assistant')).toContainText('<img');await expect(dialog.locator('img')).toHaveCount(0);expect(await page.evaluate(()=>(window as any).injected)).toBeUndefined();
 await expect(dialog.locator('.message.user')).toHaveCount(1);await expect(dialog.locator('.section-link')).toHaveCount(1);
 await page.context().setOffline(true);await dialog.getByRole('textbox').fill('Otra pregunta');await dialog.getByRole('button',{name:'Enviar pregunta'}).click();await expect(dialog.locator('.feedback')).toContainText('Necesito internet');expect(count).toBe(2);
});
test('una respuesta tardía no reaparece después de limpiar la conversación',async({page})=>{
 await login(page);let release:()=>void=()=>{};const pending=new Promise<void>(resolve=>release=resolve);
 await page.route('**/rpc',async route=>{if(route.request().postDataJSON().path!=='/assistant/chat')return route.fallback();await pending;await route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,data:{answer:'Respuesta anterior',sections:[]}})});});
 await page.getByRole('button',{name:'Abrir asistente IA Olivia'}).click();const dialog=page.getByRole('dialog',{name:'Olivia IA'});await dialog.getByRole('textbox').fill('Una duda');await dialog.getByRole('button',{name:'Enviar pregunta'}).click();await expect(dialog.locator('.thinking')).toBeVisible();await dialog.getByRole('button',{name:'Nueva conversación'}).click();release();await expect(dialog.locator('.welcome')).toBeVisible();await expect(dialog.locator('.message')).toHaveCount(0);
});
test('no instala el asistente en mesero, cliente ni pedidos públicos y lo oculta al cerrar sesión',async({page})=>{
 await login(page);await page.evaluate(()=>window.dispatchEvent(new Event('alliance-logout')));await expect(page.getByRole('button',{name:'Abrir asistente IA Olivia'})).toBeHidden();
 for(const branch of ['cafeteria','cocteleria','gcobarf'])for(const file of ['index.html','cliente.html',...(branch==='gcobarf'?['pedidos.html']:[])]){
  await page.goto(`/negocios/${branch}/${file}`);await expect(page.locator('#olivia-assistant')).toHaveCount(0);
 }
});
