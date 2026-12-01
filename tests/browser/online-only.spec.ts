import {test,expect} from '@playwright/test';
import {backend,ready,product,sell,setOffline} from './helpers/operational-backend';
for(const slug of ['cocteleria','cafeteria','gcobarf'])test(slug+': web sin ventas ni lecturas locales cuando no hay conexión',async({page})=>{
 const server=await backend(page);server.context.locations[0].slug=slug;await ready(page,'',slug);await sell(page);const before=server.state.sales.length;await setOffline(page,server,true);
 await expect(sell(page)).rejects.toThrow();await expect(page.evaluate(async()=>await (window as any).OracleDb.remote('operations_snapshot'))).rejects.toThrow();expect(server.state.sales.length).toBe(before);expect(await page.evaluate(()=>(window as any).AllianceOffline.status().pending)).toBe(0);
});
test('una confirmación perdida conserva ID y no aplica la venta localmente',async({page})=>{
 const server=await backend(page,{lostAck:true,lostAckUntilRecovered:true});await ready(page);await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+1000));
 await expect(sell(page)).rejects.toThrow('confirmación');expect(server.state.sales).toHaveLength(1);expect(await page.evaluate(()=>(window as any).AllianceOffline.status().pending)).toBe(1);
 const before=await page.evaluate(async()=>{const w=window as any,i=w.OracleDb.identity(),key=i.endpoint+':'+i.context.user.business_id+':'+i.location+':'+i.context.user.id;return (await w.AllianceOffline.authStore.get(key)).state.sales.length;});expect(before).toBe(0);
 server.allowAcknowledgements();await page.evaluate(async()=>await (window as any).AllianceOffline.flush());expect(server.state.sales).toHaveLength(1);expect(await page.evaluate(()=>(window as any).AllianceOffline.status().pending)).toBe(0);expect((await page.evaluate(async()=>await (window as any).OracleDb.remote('operations_snapshot'))).sales).toHaveLength(1);
});
test('el login web requiere Oracle y no prepara acceso offline ni banner permanente',async({page})=>{
 const server=await backend(page);await ready(page);expect(await page.locator('#operationalSyncNotice').count()).toBe(0);expect(await page.evaluate(()=>(window as any).AllianceOfflineAuth.ready((window as any).OracleDb.user().id))).toBe(false);
 await page.evaluate(async()=>await (window as any).OracleDb.rpc('logout'));await setOffline(page,server,true);const denied=await page.evaluate(async()=>{const value=await (window as any).OracleDb.rpc('login',{username:'tester',pin:'test-password'});return {data:value.data,error:value.error?.message};});expect(denied.data).toBeNull();expect(denied.error).toContain('internet');expect(await page.evaluate(()=>(window as any).OracleDb.user())).toBeNull();
});
