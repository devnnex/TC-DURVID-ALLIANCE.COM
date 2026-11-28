import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {executeSql} from './ords-sql.js';
const root=new URL('../database/ords/',import.meta.url);
const files=['023_seasoned_stock.sql','materials_spec.sql','pos_store.sql','operations.sql','materials.sql','seasoned_stock.sql','production.sql','operations_commands.sql','operations_sales.sql','ingredient_transfers.sql','material_ledger.sql'];
await mkdir(new URL('../.tools/seasoned-oracle-backup/',import.meta.url),{recursive:true});
// Keep the prior package bodies locally so deployment can be reviewed or repaired.
for(const name of ['ALLIANCE_MATERIALS','ALLIANCE_POS_STORE','ALLIANCE_OPERATIONS','ALLIANCE_PRODUCTION','ALLIANCE_OPERATIONS_COMMANDS','ALLIANCE_INGREDIENT_TRANSFERS','ALLIANCE_MATERIAL_LEDGER']){
  const items=await executeSql(`SELECT text FROM user_source WHERE name='${name}' AND type='PACKAGE BODY' ORDER BY line`);
  const rows=items.flatMap(i=>i.resultSet?.items||[]) as Array<{text:string}>;
  await writeFile(new URL('../.tools/seasoned-oracle-backup/'+name+'.sql',import.meta.url),'CREATE OR REPLACE '+rows.map(r=>r.text).join(''),{flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});
}
for(const file of files){
  console.log('Compilando '+file);
  for(const statement of (await readFile(new URL(file,root),'utf8')).split(/^\/\s*$/m).filter(s=>s.trim()))await executeSql(statement.trim());
}
const errors=(await executeSql("SELECT name,line,position,text FROM user_errors WHERE name LIKE 'ALLIANCE_%' ORDER BY name,sequence")).flatMap(i=>i.resultSet?.items||[]);
if(errors.length)throw Error(JSON.stringify(errors));
if(process.argv.includes('--migrate')){
  const totals=()=>executeSql("SELECT l.slug,SUM(s.quantity*s.unit_cost) value FROM locations l LEFT JOIN alliance_raw_stock s ON s.business_id=l.business_id AND s.location_id=l.id WHERE l.slug IN('cafeteria','cocteleria','gcobarf') GROUP BY l.slug ORDER BY l.slug");
  const before=(await totals()).flatMap(i=>i.resultSet?.items||[]);
  const source=await readFile(new URL('024_seasoned_upgrade.sql',root),'utf8');
  await executeSql(source.replace(/^\/\s*$/m,'').replace(/END;\s*$/,'COMMIT;END;'));
  const after=(await totals()).flatMap(i=>i.resultSet?.items||[]);
  console.log(JSON.stringify({before,after}));
}
console.log('Paquetes de insumos aliñados compilados sin errores.');
