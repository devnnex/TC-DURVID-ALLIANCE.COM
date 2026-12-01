import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {it,expect} from 'vitest';

function worker(){
  const events:any={},stores=new Map<string,Map<string,Response>>();let response:Response|Error=new Response('servidor');let calls=0;
  const caches={keys:async()=>[...stores.keys()],delete:async(key:string)=>stores.delete(key),open:async(name:string)=>{if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name)!;return {match:async(key:any)=>store.get(String(key))?.clone(),put:async(key:any,value:Response)=>{store.set(String(key),value.clone());}};}};
  const self={location:{pathname:'/service-worker.js',href:'https://example.test/service-worker.js'},addEventListener:(name:string,handler:any)=>events[name]=handler,clients:{claim:async()=>{},matchAll:async()=>[]},skipWaiting:async()=>{}};
  const ctx={self,caches,URL,Request,Response,Uint8Array,fetch:async()=>{calls++;if(response instanceof Error)throw response;return response.clone();}};
  runInNewContext(readFileSync('service-worker.js','utf8'),ctx);
  return {stores,caches,set:(value:Response|Error)=>response=value,calls:()=>calls,async asset(version:string){let promise:any;const request=new Request('https://example.test/operational/app.js?v='+version);Object.defineProperty(request,'destination',{value:'script'});events.fetch({request,respondWith:(value:any)=>promise=value});return await promise as Response;},async activate(){let promise:any;events.activate({waitUntil:(value:any)=>promise=value});await promise;}};
}

it('consulta código por red aun con la misma versión y conserva una sola copia para desconexiones',async()=>{
  const w=worker();w.set(new Response('nueva'));const first=await w.asset('v1');expect(await first.text()).toBe('nueva');
  w.set(new Response('actual'));expect(await (await w.asset('v2')).text()).toBe('actual');expect(w.calls()).toBe(2);
  const assets=[...w.stores.values()].flatMap(store=>[...store.keys()]);expect(assets).toEqual(['https://example.test/operational/app.js']);
  w.set(new TypeError('Network unavailable'));expect(await (await w.asset('v3')).text()).toBe('actual');
});

it('un error HTTP no se oculta con una versión anterior y elimina las cachés públicas obsoletas',async()=>{
  const w=worker();await w.asset('v1');w.set(new Response('fallo',{status:503}));expect((await w.asset('v2')).status).toBe(503);
  w.stores.set('alliance-portal-%2F:old-release',new Map());w.stores.set('alliance-cafeteria-pwa-brand-v1',new Map());await w.activate();
  expect(w.stores.has('alliance-portal-%2F:old-release')).toBe(false);expect(w.stores.has('alliance-cafeteria-pwa-brand-v1')).toBe(true);
});
