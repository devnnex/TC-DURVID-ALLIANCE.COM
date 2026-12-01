import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {executeSql} from './ords-sql.js';

// Compile the selected packages without migrating or rewriting business data.
const packages=process.argv.includes('--publication')?[['ALLIANCE_MATERIALS','materials.sql']]:process.argv.includes('--costing-purchases')?[['ALLIANCE_PRODUCTION','production_spec.sql'],['ALLIANCE_PRODUCTION','production.sql'],['ALLIANCE_COSTING','costing.sql'],['ALLIANCE_OPERATIONS_COMMANDS','operations_commands.sql']]:[['ALLIANCE_JESPRESSO','jespresso.sql'],['ALLIANCE_MATERIALS','materials.sql']];
const backup=new URL('../.tools/shared-consistency-backup/'+new Date().toISOString().replace(/[:.]/g,'-')+'/',import.meta.url);
const rows=async(sql:string)=>(await executeSql(sql)).flatMap(item=>item.resultSet?.items||[]) as Record<string,any>[];
if(!process.argv.includes('--apply'))throw Error('Usa --apply para compilar los paquetes revisados.');
await mkdir(backup,{recursive:true});
for(const [name]of packages)for(const type of ['PACKAGE','PACKAGE BODY']){
  const source=await rows(`SELECT text FROM user_source WHERE name='${name}' AND type='${type}' ORDER BY line`);
  if(!source.length)throw Error('No se encontró el paquete publicado '+name);
  await writeFile(new URL(name+'-'+type.replace(' ','_')+'.sql',backup),'CREATE OR REPLACE '+source.map(row=>row.text).join(''));
}
for(const [,file]of packages){
  for(const statement of (await readFile(new URL('../database/ords/'+file,import.meta.url),'utf8')).split(/^\/\s*$/m).filter(s=>s.trim()))await executeSql(statement.trim());
  console.log('Compilado '+file);
}
for(let pass=0;pass<4;pass++){
  const invalid=await rows("SELECT object_name,object_type FROM user_objects WHERE object_name LIKE 'ALLIANCE_%' AND status='INVALID' AND object_type IN('PACKAGE','PACKAGE BODY') ORDER BY object_type,object_name");
  if(!invalid.length)break;
  for(const row of invalid){if(!/^ALLIANCE_[A-Z_]+$/.test(row.object_name))throw Error('Nombre de paquete inválido.');await executeSql('ALTER PACKAGE '+row.object_name+' COMPILE '+(row.object_type==='PACKAGE BODY'?'BODY':'SPECIFICATION'));}
}
const errors=await rows("SELECT name,line,position,text FROM user_errors WHERE name LIKE 'ALLIANCE_%' ORDER BY name,sequence");
if(errors.length)throw Error(JSON.stringify(errors));
console.log('Oracle: paquetes actualizados y sin errores de compilación. Respaldo privado en .tools/shared-consistency-backup/.');
