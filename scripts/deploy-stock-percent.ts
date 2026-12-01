import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {executeSql} from './ords-sql.js';
if(!process.argv.includes('--apply'))throw Error('Usa --apply para publicar porcentajes y macro normal de GCoBarF.');
const files=['028_percentage_stock.sql','materials_spec.sql','operations.sql','pos_store.sql','materials.sql','material_units.sql','seasoned_stock.sql','production.sql','gcobarf_access.sql','stock_notifications.sql'];
const backup=new URL('../.tools/stock-percent-backup/'+new Date().toISOString().replace(/[:.]/g,'-')+'/',import.meta.url);
const rows=async(sql:string)=>(await executeSql(sql)).flatMap(x=>x.resultSet?.items||[]) as Record<string,any>[];
await mkdir(backup,{recursive:true});
for(const name of ['ALLIANCE_OPERATIONS','ALLIANCE_POS_STORE','ALLIANCE_MATERIALS','ALLIANCE_MATERIAL_UNITS','ALLIANCE_SEASONED','ALLIANCE_PRODUCTION','ALLIANCE_GCOBARF_ACCESS','ALLIANCE_STOCK_NOTIFICATIONS'])for(const type of ['PACKAGE','PACKAGE BODY']){
 const source=await rows(`SELECT text FROM user_source WHERE name='${name}' AND type='${type}' ORDER BY line`);
 if(source.length)await writeFile(new URL(name+'-'+type.replace(' ','_')+'.sql',backup),'CREATE OR REPLACE '+source.map(x=>x.text).join(''));
}
// Private before-images make the one-time conversion reviewable without exposing business data.
await writeFile(new URL('gcobarf-stock-before.json',backup),JSON.stringify(await rows("SELECT s.* FROM alliance_raw_stock s JOIN locations l ON l.business_id=s.business_id AND l.id=s.location_id WHERE l.slug='gcobarf'")));
await writeFile(new URL('gcobarf-documents-before.json',backup),JSON.stringify(await rows("SELECT d.* FROM alliance_pos_documents d JOIN locations l ON l.business_id=d.business_id AND l.id=d.location_id WHERE l.slug='gcobarf' AND d.entity IN('costing','op_recipes','op_preparations')")));
for(const file of files){for(const statement of (await readFile(new URL('../database/ords/'+file,import.meta.url),'utf8')).split(/^\/\s*$/m).filter(s=>s.trim()))await executeSql(statement.trim());console.log('Compilado: '+file);}
for(let pass=0;pass<5;pass++){
 const invalid=await rows("SELECT object_name,object_type FROM user_objects WHERE object_name LIKE 'ALLIANCE_%' AND status='INVALID' AND object_type IN('PACKAGE','PACKAGE BODY','TRIGGER') ORDER BY object_type,object_name");
 if(!invalid.length)break;for(const x of invalid){if(!/^ALLIANCE_[A-Z_]+$/.test(x.object_name))throw Error('Objeto invalido');await executeSql(x.object_type==='TRIGGER'?'ALTER TRIGGER '+x.object_name+' COMPILE':'ALTER PACKAGE '+x.object_name+' COMPILE '+(x.object_type==='PACKAGE BODY'?'BODY':'SPECIFICATION'));}
}
const errors=await rows("SELECT name,line,position,text FROM user_errors WHERE name LIKE 'ALLIANCE_%' ORDER BY name,sequence");if(errors.length)throw Error(JSON.stringify(errors));
const migration=(await readFile(new URL('../database/ords/029_gcobarf_raw.sql',import.meta.url),'utf8')).split(/^\/\s*$/m).filter(s=>s.trim()).join('\n');
await executeSql(migration+'\n/\nCOMMIT;');
await executeSql("BEGIN FOR scope IN(SELECT business_id,id FROM locations WHERE active=1) LOOP alliance_pos_store.put_document(scope.business_id,scope.id,'op_reportsync','primary',JSON_OBJECT_T('{}'));END LOOP;COMMIT;END;");
console.log('Oracle actualizado sin errores. Macro normal de GCoBarF convertida conservando el valor y el historial. Respaldo privado local disponible.');
