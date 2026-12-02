import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {executeSql} from './ords-sql.js';
const names=['ALLIANCE_CUSTOMER_SCHEDULE','ALLIANCE_PRODUCTION','ALLIANCE_MATERIALS','ALLIANCE_POS_STORE','ALLIANCE_OPERATIONS_SALES','ALLIANCE_GCOBARF_ORDERS','ALLIANCE_POS'];
const backup=new URL('../.tools/gcobarf-deliveries-backup/',import.meta.url);
await mkdir(backup,{recursive:true});
for(const name of names)for(const kind of ['PACKAGE','PACKAGE BODY']){
  const rows=(await executeSql(`SELECT text FROM user_source WHERE name='${name}' AND type='${kind}' ORDER BY line`)).flatMap(i=>i.resultSet?.items||[]) as {text:string}[];
  if(rows.length)await writeFile(new URL(name+'-'+kind.replace(' ','_')+'.sql',backup),'CREATE OR REPLACE '+rows.map(r=>r.text).join(''),{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
}
for(const file of ['customer_schedule.sql','production.sql','materials.sql','pos_store.sql','operations_sales.sql','gcobarf_orders.sql','pos_api.sql']){
  console.log('Compilando '+file);
  for(const sql of (await readFile(new URL('../database/ords/'+file,import.meta.url),'utf8')).split(/^\/\s*$/m).filter(s=>s.trim()))await executeSql(sql.trim());
}
await executeSql("BEGIN DBMS_UTILITY.COMPILE_SCHEMA(USER,FALSE);END;");
const errors=(await executeSql("SELECT name,line,position,text FROM user_errors WHERE name LIKE 'ALLIANCE_%' ORDER BY name,sequence")).flatMap(i=>i.resultSet?.items||[]);
if(errors.length)throw Error(JSON.stringify(errors));
console.log('Paquetes de agenda, entregas y pedidos compilados sin errores.');
