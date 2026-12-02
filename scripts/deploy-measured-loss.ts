import {readFile,mkdir,writeFile} from 'node:fs/promises';import {executeSql} from './ords-sql.js';
const backup=new URL('../.tools/measured-loss-backup/',import.meta.url);await mkdir(backup,{recursive:true});
for(const name of ['ALLIANCE_YIELD','ALLIANCE_JESPRESSO','ALLIANCE_COSTING','ALLIANCE_MATERIALS','ALLIANCE_PRODUCTION','ALLIANCE_GCOBARF_ACCESS'])for(const type of ['PACKAGE','PACKAGE BODY']){
 const rows=(await executeSql(`SELECT text FROM user_source WHERE name='${name}' AND type='${type}' ORDER BY line`)).flatMap(i=>i.resultSet?.items||[]) as {text:string}[];
 if(rows.length)await writeFile(new URL(name+'-'+type.replace(' ','_')+'.sql',backup),'CREATE OR REPLACE '+rows.map(r=>r.text).join(''),{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
}
for(const file of ['ingredient_yield.sql','jespresso.sql','materials.sql','costing.sql','production.sql','gcobarf_access.sql']){for(const sql of (await readFile(new URL('../database/ords/'+file,import.meta.url),'utf8')).split(/^\/\s*$/m).filter(s=>s.trim()))await executeSql(sql.trim());console.log('Compilado '+file);}
await executeSql('BEGIN DBMS_UTILITY.COMPILE_SCHEMA(USER,FALSE);END;');
const errors=(await executeSql("SELECT name,line,position,text FROM user_errors WHERE name LIKE 'ALLIANCE_%' ORDER BY name,sequence")).flatMap(i=>i.resultSet?.items||[]);if(errors.length)throw Error(JSON.stringify(errors));console.log('Mermas compiladas sin errores.');
