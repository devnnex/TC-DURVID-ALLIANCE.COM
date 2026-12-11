import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it,vi} from 'vitest';

const source=readFileSync(new URL('../operational/oracle-client.js',import.meta.url),'utf8');
function client(branch:string,fetch:typeof globalThis.fetch){
  const entries=new Map<string,string>();
  const storage={getItem:(key:string)=>entries.get(key)||null,setItem:(key:string,value:string)=>entries.set(key,value),removeItem:(key:string)=>entries.delete(key)};
  const connection=vi.fn();
  const sandbox:any={localStorage:storage,sessionStorage:storage,URLSearchParams,AbortSignal,Error,clearTimeout,setTimeout,
    ALLIANCE_CONFIG:{API_URL:'https://example.invalid/ords/admin/alliance/api/v1'},BRANCH_CONFIG:{slug:branch},
    navigator:{onLine:true},location:{protocol:'https:',search:''},fetch,
    document:{addEventListener:()=>{},body:{dataset:{page:'admin'}}},addEventListener:()=>{},
    AllianceAuthProof:{login:(call:any,credentials:any)=>call('/auth/login',credentials)},AllianceOffline:{connection}};
  sandbox.window=sandbox;runInNewContext(source,sandbox);
  return {db:sandbox.OracleDb,entries,connection,sandbox};
}

describe.each(['gcobarf','cafeteria','cocteleria','sucursal'])('Conexión de acceso: %s',branch=>{
  it('explica el fallo de red o CORS sin crear una sesión y permite reintentar',async()=>{
    const fetch=vi.fn<typeof globalThis.fetch>().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(new Response(JSON.stringify({status:401,data:{error:{message:'Usuario o contraseña incorrectos.'}}})));
    const f=client(branch,fetch);
    const failed=await f.db.rpc('login',{username:'tester',pin:'incorrect'});
    expect(failed.data).toBeNull();expect(failed.error.message).toContain('No se pudo conectar con el servicio');
    expect(failed.error.status).toBeUndefined(); // Desktop can still use its prepared offline access.
    expect(f.connection).toHaveBeenCalledWith(false);expect(f.entries.size).toBe(0);
    const retry=await f.db.rpc('login',{username:'tester',pin:'incorrect'});
    expect(retry.error.status).toBe(401);expect(retry.error.message).toBe('Usuario o contraseña incorrectos.');
    expect(fetch).toHaveBeenCalledTimes(2);expect(f.entries.size).toBe(0);
  });
  it('distingue una conexión vencida',async()=>{
    const f=client(branch,vi.fn().mockRejectedValue(new DOMException('Timed out','TimeoutError')));
    const result=await f.db.rpc('login',{username:'tester',pin:'incorrect'});
    expect(result.error.message).toBe('La conexión tardó demasiado. Intenta nuevamente.');expect(f.entries.size).toBe(0);
  });
  it.each([404,500,502,503,504])('explica la indisponibilidad HTTP %s conservando el estado',async status=>{
    const f=client(branch,vi.fn().mockResolvedValue(new Response('Unavailable',{status})));
    const result=await f.db.rpc('login',{username:'tester',pin:'incorrect'});
    expect(result.error.status).toBe(status);expect(result.error.message).toContain('El servicio no está disponible');expect(f.entries.size).toBe(0);
  });
  it.runIf(source.includes('async function offlineLogin'))('conserva el acceso local preparado cuando falla la red',async()=>{
    const f=client(branch,vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const context={user:{id:'tester',business_id:'business',business_slug:'tc-alliance',username:'tester'},locations:[{id:'location',slug:branch,active:true}],permissions:{location:['service.read']}};
    f.sandbox.AllianceOfflineAuth={login:vi.fn().mockResolvedValue({context,verifiedAt:Date.now()}),activate:vi.fn()};
    f.sandbox.AllianceOffline.bootstrapFor=vi.fn().mockResolvedValue({preparedProductIds:[]});
    const result=await f.db.rpc('login',{username:'tester',pin:'local-password'});
    expect(result.error).toBeNull();expect(result.data.token).toBe('offline-session');expect(result.data.user.id).toBe('tester');
    expect(f.sandbox.AllianceOfflineAuth.login).toHaveBeenCalledWith('tc-alliance','tester','local-password');
  });
});
