import {test,expect} from '@playwright/test';
import {backend} from './helpers/operational-backend';
test('el Centro Operativo también cierra la sesión del jefe tras 14 minutos',async({page})=>{
  await page.clock.install();const server=await backend(page);
  await page.route('**/api-config.js*',route=>route.fulfill({contentType:'application/javascript',body:"window.ALLIANCE_CONFIG={API_URL:'https://example.oraclecloudapps.com/ords/admin/alliance/api/v1'};"}));
  await page.route('**/rpc',async route=>{const request=route.request().postDataJSON();if(request.path==='/admin/overview')return route.fulfill({contentType:'application/json',body:JSON.stringify({status:200,data:{locations:server.context.locations,users:[],roles:[],sections:[]}})});return route.fallback();});
  await page.goto('/admin/');await expect(page.getByRole('button',{name:'Cerrar sesión',exact:true})).toBeVisible();await page.clock.fastForward(13*60*1000);await expect(page.getByRole('button',{name:'Cerrar sesión',exact:true})).toBeVisible();
  await page.clock.fastForward(60*1000+1);await expect(page.getByRole('button',{name:'Entrar a mi espacio',exact:true})).toBeVisible();expect(await page.evaluate(()=>localStorage.getItem('tc-alliance-session-view-v1'))).toBeNull();
});
