import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join,basename} from 'node:path';
import {execFileSync} from 'node:child_process';
import {executeSql} from './ords-sql.js';
import {sqlRows,applicationFilter} from './backup-catalog.js';
import {decryptBackup,encryptionKey,digest,identifier,restorationOrder,restoreTableSql,snapshotSql,materializeBackup} from './backup-format.js';

export async function restoreBackup(file:string,target:string,withPrograms=true){
 identifier(target);
 const key=encryptionKey(process.env.BACKUP_ENCRYPTION_KEY_BASE64||'');
 const document=await materializeBackup(decryptBackup(await readFile(file),key),key,async object=>{
  try{return await readFile(join(dirname(file),basename(object)));}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  const repository=process.env.BACKUP_REPOSITORY||'devnnex/TC-DURVID-ALLIANCE-BACKUPS';if(repository!=='devnnex/TC-DURVID-ALLIANCE-BACKUPS')throw new Error('Repositorio de recuperación no permitido.');
  const token=process.env.ALLIANCE_BACKUP_GITHUB_TOKEN||execFileSync(process.env.ALLIANCE_GH_PATH||'gh',['auth','token','--hostname','github.com'],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
  const response=await fetch('https://api.github.com/repos/'+repository+'/contents/'+object,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github.raw+json'},signal:AbortSignal.timeout(90000)});if(!response.ok)throw new Error('No se pudo descargar una parte de la recuperación.');return Buffer.from(await response.arrayBuffer());
 });key.fill(0);
 if(document.format!=='alliance-oracle-backup/v1'||!Array.isArray(document.tables))throw new Error('Respaldo no compatible.');
 for(const table of document.tables){identifier(table.name);if(digest(table.data)!==table.checksum||!table.ddl)throw new Error('Integridad de tabla inválida: '+table.name);}
 if(digest(document.events.data)!==document.events.checksum)throw new Error('Integridad del registro de cambios inválida.');
 const [identity]=await sqlRows("SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') schema_name FROM dual");if(identity.schema_name!==target)throw new Error('El esquema conectado no coincide con el destino solicitado.');
 const [existing]=await sqlRows('SELECT COUNT(*) n FROM user_tables WHERE '+applicationFilter);if(existing.n)throw new Error('La restauración requiere un esquema vacío. No se borraron tablas ni datos.');
 const [helper]=await sqlRows("SELECT COUNT(*) n FROM user_objects WHERE object_name='ALLIANCE_BACKUP' AND object_type IN('PACKAGE','SYNONYM')");
 if(!helper.n)for(const statement of (await readFile(new URL('../database/ords/030_change_backups.sql',import.meta.url),'utf8')).split(/^\/\s*$/m).filter(value=>value.trim()))await executeSql(statement.trim());
 const ordered=restorationOrder<any>(document.tables);
 for(const table of ordered){
  const ddl=table.ddl.split(identifier(document.schema)+'.').join(identifier(target)+'.');
  await executeSql(ddl.trim().replace(/;\s*$/,''));
 }
 const inserts=ordered.filter(table=>table.rowCount).map(table=>restoreTableSql(table.name,table.columns,table.data));
 await executeSql('BEGIN\n'+inserts.join('\n')+'\nCOMMIT;EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;END;');
 for(const table of ordered)for(const index of table.indexes||[]){identifier(index.name);const ddl=String(index.ddl).split(identifier(document.schema)+'.').join(identifier(target)+'.');if(!/^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(ddl))throw new Error('Definición de índice no válida.');await executeSql(ddl.trim().replace(/;\s*$/,''));}
 const [restoredPoint]=await sqlRows('SELECT TO_CHAR(DBMS_FLASHBACK.GET_SYSTEM_CHANGE_NUMBER) scn FROM dual');
 for(const table of ordered){
  const [count]=await sqlRows('SELECT COUNT(*) n FROM '+identifier(table.name));if(count.n!==table.rowCount)throw new Error('No coincide el número de filas: '+table.name);
  if(table.keyColumns?.length){const [actual]=await sqlRows(snapshotSql(table.name,table.columns,String(restoredPoint.scn),'',table.keyColumns));if(digest(actual.data_json||'[]')!==table.checksum)throw new Error('No coincide el contenido restaurado: '+table.name);}
 }
 if(withPrograms){
  const sources=JSON.parse(document.sources) as {name:string;type:string;line:number;text:string}[],objects=new Map<string,{name:string;type:string;text:string}>();
  for(const line of sources){if(line.name.startsWith('ALLIANCE_BACKUP')||line.name.startsWith('ABK_'))continue;const key=line.name+':'+line.type;if(!objects.has(key))objects.set(key,{name:line.name,type:line.type,text:''});objects.get(key)!.text+=line.text;}
  for(const type of ['PACKAGE','PACKAGE BODY','FUNCTION','PROCEDURE','TRIGGER'])for(const object of objects.values())if(object.type===type)await executeSql('CREATE OR REPLACE '+object.text);
  await executeSql('BEGIN DBMS_UTILITY.COMPILE_SCHEMA(USER,FALSE);END;');
  const errors=await sqlRows("SELECT name,line,text FROM user_errors WHERE name LIKE 'ALLIANCE_%' ORDER BY name,sequence");if(errors.length)throw new Error(JSON.stringify(errors));
 }
 // Restoring an old recovery point must never reactivate a stolen or expired session.
 await executeSql('BEGIN UPDATE auth_sessions SET revoked=1;UPDATE alliance_api_sessions SET revoked=1;DELETE FROM alliance_auth_challenges;COMMIT;END;');
 return {restored:true,tables:ordered.length,rows:ordered.reduce((sum,table)=>sum+table.rowCount,0),asOf:document.capturedAt,programsRestored:withPrograms};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const position=process.argv.indexOf('--archive'),schemaPosition=process.argv.indexOf('--into-empty-schema');
 if(position<0||schemaPosition<0)throw new Error('Indica --archive archivo y --into-empty-schema NOMBRE.');
 console.log(JSON.stringify(await restoreBackup(process.argv[position+1],process.argv[schemaPosition+1])));
}
