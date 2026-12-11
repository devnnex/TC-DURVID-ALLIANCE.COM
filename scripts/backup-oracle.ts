import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {executeSql} from './ords-sql.js';
import {backupCatalog,sqlRows,applicationFilter} from './backup-catalog.js';
import {digest,encryptionKey,encryptBackup,decryptBackup,snapshotSql,literal,type BackupColumn} from './backup-format.js';

const repository=process.env.BACKUP_REPOSITORY||'devnnex/TC-DURVID-ALLIANCE-BACKUPS';
if(!/^devnnex\/[A-Za-z0-9_.-]+$/.test(repository))throw new Error('Repositorio de respaldo no permitido.');
const key=encryptionKey(process.env.BACKUP_ENCRYPTION_KEY_BASE64||'');
let token=process.env.ALLIANCE_BACKUP_GITHUB_TOKEN||'';
if(!token){const executable=process.env.ALLIANCE_GH_PATH||'gh';token=execFileSync(executable,['auth','token','--hostname','github.com'],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();}
const root='https://api.github.com/repos/'+repository;
async function github(path:string,options:RequestInit={},accept='application/vnd.github+json'){
 const response=await fetch(root+path,{...options,headers:{Authorization:'Bearer '+token,Accept:accept,'X-GitHub-Api-Version':'2022-11-28','User-Agent':'Alliance-Backups',...options.headers},signal:AbortSignal.timeout(90000)});
 if(!response.ok)throw new Error('El almacén de respaldos respondió HTTP '+response.status+'. No se confirmó el respaldo en Oracle.');return response;
}
async function previousPointer(){const response=await fetch(root+'/contents/latest.json',{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(15000)});if(response.status===404)return null;if(!response.ok)throw new Error('No se pudo leer el último respaldo.');return response.json() as Promise<any>;}
const repo=await (await github('')).json() as {private:boolean};if(!repo.private)throw new Error('Los respaldos requieren un repositorio privado.');
const previous=await previousPointer();const previousValue=previous?JSON.parse(Buffer.from(previous.content,'base64').toString('utf8')):null;
const [identity]=await sqlRows("SELECT SYS_CONTEXT('USERENV','DB_NAME') database_name,SYS_CONTEXT('USERENV','CURRENT_SCHEMA') schema_name FROM dual");
if(!String(identity.database_name).endsWith('_JOLIVIA'))throw new Error('El destino no es JOLIVIA.');
const catalog=await backupCatalog();
const covered=await sqlRows("SELECT table_name FROM user_triggers WHERE SUBSTR(trigger_name,1,4)='ABK_' AND status='ENABLED'");
const invalid=await sqlRows("SELECT name,line,text FROM user_errors WHERE SUBSTR(name,1,4)='ABK_' OR SUBSTR(name,1,15)='ALLIANCE_BACKUP'");
if(invalid.length||catalog.some(table=>!covered.some(row=>row.table_name===table.name)))throw new Error('La cobertura del diario requiere mantenimiento. Ejecuta backups:install; no se confirmó un respaldo incompleto.');
const [usage]=await sqlRows('SELECT ROUND(NVL(SUM(bytes),0)/POWER(1024,3),3) used_gib FROM user_segments');
console.log(JSON.stringify({healthy:true,protectedTables:catalog.length,applicationStorageGiB:usage.used_gib}));
if(usage.used_gib>=16)console.log('::warning::El esquema supera 16 GiB; revisar capacidad antes de llegar al límite gratuito.');
const [pending]=await sqlRows('SELECT COUNT(*) n FROM alliance_backup_events WHERE archived_at IS NULL');
const [control]=await sqlRows("SELECT CASE WHEN last_backup_at>SYSTIMESTAMP-INTERVAL '1' DAY THEN 1 ELSE 0 END recent FROM alliance_backup_control WHERE id=1");
if(!pending.n&&control.recent===1&&!process.argv.includes('--force')){console.log(JSON.stringify({healthy:true,changed:false,externalBackupRecent:true}));process.exit(0);}
const [point]=await sqlRows('SELECT TO_CHAR(DBMS_FLASHBACK.GET_SYSTEM_CHANGE_NUMBER) scn FROM dual'),scn=String(point.scn);
const ddlRows=await sqlRows(`SELECT table_name,DBMS_METADATA.GET_DDL('TABLE',table_name) ddl FROM user_tables WHERE ${applicationFilter}`);
if(ddlRows.length!==catalog.length||ddlRows.some(row=>!row.ddl))throw new Error('La definición de tablas está incompleta. No se confirmó ningún cambio.');
const dependencies=await sqlRows("SELECT c.table_name,r.table_name parent_table FROM user_constraints c JOIN user_constraints r ON r.constraint_name=c.r_constraint_name WHERE c.constraint_type='R'");
const indexes=await sqlRows("SELECT i.table_name,i.index_name,DBMS_METADATA.GET_DDL('INDEX',i.index_name) ddl FROM user_indexes i WHERE i.generated='N' AND NOT EXISTS(SELECT 1 FROM user_constraints c WHERE c.index_name=i.index_name AND c.constraint_type IN('P','U'))");
const jobs=await sqlRows("SELECT job_name,job_type,job_action,repeat_interval,enabled,comments FROM user_scheduler_jobs WHERE SUBSTR(job_name,1,9)='ALLIANCE_'");
const tables:any[]=[];
for(const table of catalog){
 const [data]=await sqlRows(snapshotSql(table.name,table.columns,scn,'',table.keyColumns));const text=data.data_json||'[]';
 if(typeof text!=='string')throw new Error('El servidor no devolvió el JSON completo de '+table.name);
 tables.push({...table,data:text,rowCount:data.row_count,checksum:digest(text),ddl:ddlRows.find(row=>row.table_name===table.name)?.ddl,indexes:indexes.filter(row=>row.table_name===table.name).map(row=>({name:row.index_name,ddl:row.ddl})),dependencies:dependencies.filter(row=>row.table_name===table.name).map(row=>row.parent_table)});
 if(tables.length%10===0)console.log(JSON.stringify({exportedTables:tables.length,totalTables:catalog.length}));
}
const eventColumns=(await sqlRows("SELECT column_name,data_type,column_id,data_length,char_length FROM user_tab_columns WHERE table_name='ALLIANCE_BACKUP_EVENTS' ORDER BY column_id")) as BackupColumn[];
const [events]=await sqlRows(snapshotSql('ALLIANCE_BACKUP_EVENTS',eventColumns,scn,'archived_at IS NULL',['EVENT_ORDER']));
const [sources]=await sqlRows("SELECT JSON_ARRAYAGG(JSON_OBJECT('name' VALUE name,'type' VALUE type,'line' VALUE line,'text' VALUE text RETURNING CLOB) ORDER BY name,type,line RETURNING CLOB) data_json FROM user_source WHERE name LIKE 'ALLIANCE_%' OR name LIKE 'ABK_%'");
const capturedAt=new Date().toISOString(),sourceRevision=process.env.GITHUB_SHA||execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',windowsHide:true}).trim();
const full=process.argv.includes('--force')||!previousValue?.tableChecksums||previousValue.fullDate!==capturedAt.slice(0,10)||previousValue.depth>=99;
const tableChecksums=Object.fromEntries(tables.map(table=>[table.name,digest(table.checksum+'\n'+table.ddl+'\n'+JSON.stringify(table.columns)+'\n'+JSON.stringify(table.indexes))]));
const sourceText=sources.data_json||'[]',sourceChecksum=digest(sourceText);
const changedTables=full?tables:tables.filter(table=>previousValue.tableChecksums[table.name]!==tableChecksums[table.name]);
const [afterExport]=await sqlRows('SELECT COUNT(*) n FROM alliance_backup_events WHERE archived_at IS NULL AND operation=\'DDL\'');
// DDL during a SCN export could invalidate the definition/data pairing. Retry
// after migrations finish rather than acknowledging such a recovery point.
if(afterExport.n!==JSON.parse(events.data_json||'[]').filter((event:any)=>event.OPERATION==='DDL').length||digest(JSON.stringify(catalog))!==digest(JSON.stringify(await backupCatalog())))throw new Error('La estructura cambió durante el respaldo. Se reintentará sin confirmar eventos.');
const document={format:'alliance-oracle-backup/v1',capturedAt,scn,database:identity.database_name,schema:identity.schema_name,sourceRevision,tables:changedTables,tableNames:tables.map(table=>table.name),jobs,parent:full?null:{object:previousValue.object,checksum:previousValue.checksum},events:{data:events.data_json||'[]',rowCount:events.row_count,checksum:digest(events.data_json||'[]')},sources:full||sourceChecksum!==previousValue.sourceChecksum?sourceText:null};
const archive=encryptBackup(document,key);if(archive.length>80*1024*1024)throw new Error('El respaldo excede el límite configurado de 80 MB; no se descartan cambios.');
const object='archives/'+capturedAt.slice(0,7)+'/'+capturedAt.replace(/[:.]/g,'-')+'-'+randomUUID()+'.alliance-backup',checksum=digest(archive);
const created=await (await github('/contents/'+object,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'Encrypted Oracle recovery snapshot '+capturedAt,content:archive.toString('base64')})})).json() as any;
const downloaded=Buffer.from(await (await github('/contents/'+object,{},'application/vnd.github.raw+json')).arrayBuffer());
if(digest(downloaded)!==checksum)throw new Error('La copia remota no coincide. No se descartan cambios.');
const checked=decryptBackup(downloaded,key);if(checked.scn!==scn||checked.tables.length!==changedTables.length)throw new Error('No se pudo verificar el respaldo remoto.');
const pointer={format:document.format,capturedAt,object,checksum,scn,sourceRevision,tableCount:tables.length,eventCount:events.row_count,tableChecksums,sourceChecksum,fullDate:full?capturedAt.slice(0,10):previousValue.fullDate,depth:full?0:previousValue.depth+1};
await github('/contents/latest.json',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'Verified recovery point '+capturedAt,content:Buffer.from(JSON.stringify(pointer,null,2)+'\n').toString('base64'),...(previous?{sha:previous.sha}:{})})});
// Acknowledge exact committed event IDs, never MAX(sequence): earlier uncommitted
// transactions may commit after this snapshot and must remain pending.
const ids=(JSON.parse(document.events.data) as any[]).map(event=>event.EVENT_ID as string);
if(ids.some(id=>!(/^[a-f0-9]{32}$/.test(id))))throw new Error('Identificador de evento inválido.');
const updates=[];for(let offset=0;offset<ids.length;offset+=500)updates.push('UPDATE alliance_backup_events SET archived_at=SYSTIMESTAMP,archive_object='+literal(object)+' WHERE archived_at IS NULL AND event_id IN('+ids.slice(offset,offset+500).map(literal).join(',')+');');
await executeSql('BEGIN '+updates.join('\n')+`UPDATE alliance_backup_control SET last_backup_at=SYSTIMESTAMP,last_object=${literal(object)},last_checksum=${literal(checksum)} WHERE id=1;DELETE FROM alliance_backup_events WHERE archived_at<SYSTIMESTAMP-INTERVAL '7' DAY;COMMIT;END;`);
if(!process.env.GITHUB_ACTIONS){const folder=new URL('../.tools/recovery-2026-12-11/external-backups/',import.meta.url);await mkdir(folder,{recursive:true});await writeFile(new URL(object.split('/').at(-1)!,folder),archive);await writeFile(new URL('latest.json',folder),JSON.stringify(pointer,null,2));}
console.log(JSON.stringify({verified:true,encrypted:true,full,tables:tables.length,changedTables:changedTables.length,rows:tables.reduce((sum,table)=>sum+table.rowCount,0),committedChanges:ids.length,bytes:archive.length,commit:created.commit.sha}));
token='';key.fill(0);
