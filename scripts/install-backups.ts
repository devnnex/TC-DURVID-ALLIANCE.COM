import {readFile,appendFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {executeSql} from './ords-sql.js';
import {backupCatalog,sqlRows} from './backup-catalog.js';
import {identifier,literal,rowExpression,digest} from './backup-format.js';

if(!process.argv.includes('--apply'))throw new Error('Usa --apply para instalar el registro transaccional de respaldos.');
const [schemaTrigger]=await sqlRows("SELECT COUNT(*) n FROM user_triggers WHERE trigger_name='ALLIANCE_BACKUP_SCHEMA'");
if(schemaTrigger.n)await executeSql('ALTER TRIGGER alliance_backup_schema DISABLE');
for(const statement of (await readFile(new URL('../database/ords/030_change_backups.sql',import.meta.url),'utf8')).split(/^\/\s*$/m).filter(value=>value.trim()))await executeSql(statement.trim());
const catalog=await backupCatalog();
for(const table of catalog){
 const name='ABK_'+digest(table.name).slice(0,20).toUpperCase();
 const source=`CREATE OR REPLACE TRIGGER ${identifier(name)} AFTER INSERT OR UPDATE OR DELETE ON ${identifier(table.name)} FOR EACH ROW DISABLE DECLARE old_value CLOB;new_value CLOB;operation_value VARCHAR2(10);BEGIN IF INSERTING THEN operation_value:='INSERT';ELSIF UPDATING THEN operation_value:='UPDATE';ELSE operation_value:='DELETE';END IF;IF NOT INSERTING THEN SELECT ${rowExpression(table.columns,':OLD.')} INTO old_value FROM dual;END IF;IF NOT DELETING THEN SELECT ${rowExpression(table.columns,':NEW.')} INTO new_value FROM dual;END IF;alliance_backup.capture_change(${literal(table.name)},operation_value,old_value,new_value);END;`;
 const previous=(await sqlRows(`SELECT text FROM user_source WHERE name=${literal(name)} AND type='TRIGGER' ORDER BY line`)).map(line=>line.text).join('');
 if(previous.replace(/^TRIGGER /,'').replace(/\s+/g,'').trim()!==source.replace(/^CREATE OR REPLACE TRIGGER /,'').replace(/\s+/g,'').trim())await executeSql(source);
}
await executeSql(`CREATE OR REPLACE TRIGGER alliance_backup_schema AFTER CREATE OR ALTER OR DROP OR TRUNCATE ON SCHEMA DISABLE DECLARE payload CLOB;BEGIN IF SUBSTR(ORA_DICT_OBJ_NAME,1,15)<>'ALLIANCE_BACKUP' AND SUBSTR(ORA_DICT_OBJ_NAME,1,4)<>'ABK_' THEN SELECT JSON_OBJECT('event' VALUE ORA_SYSEVENT,'type' VALUE ORA_DICT_OBJ_TYPE RETURNING CLOB) INTO payload FROM dual;alliance_backup.capture_change(ORA_DICT_OBJ_NAME,'DDL',NULL,payload);END IF;END;`);
const errors=await sqlRows("SELECT name,line,text FROM user_errors WHERE name LIKE 'ABK_%' OR name LIKE 'ALLIANCE_BACKUP%' ORDER BY name,sequence");if(errors.length)throw new Error(JSON.stringify(errors));
for(const table of catalog)await executeSql('ALTER TRIGGER '+identifier('ABK_'+digest(table.name).slice(0,20).toUpperCase())+' ENABLE');
await executeSql('ALTER TRIGGER alliance_backup_schema ENABLE');
await executeSql("DECLARE n NUMBER;BEGIN SELECT COUNT(*) INTO n FROM user_scheduler_jobs WHERE job_name='ALLIANCE_BACKUP_DISPATCH';IF n=0 THEN DBMS_SCHEDULER.CREATE_JOB(job_name=>'ALLIANCE_BACKUP_DISPATCH',job_type=>'PLSQL_BLOCK',job_action=>'BEGIN alliance_backup.dispatch_pending; END;',start_date=>SYSTIMESTAMP,repeat_interval=>'FREQ=MINUTELY;INTERVAL=1',enabled=>FALSE,auto_drop=>FALSE,comments=>'Dispatch committed changes to encrypted external backups.');END IF;END;");
if(!process.env.BACKUP_ENCRYPTION_KEY_BASE64){process.env.BACKUP_ENCRYPTION_KEY_BASE64=randomBytes(32).toString('base64');await appendFile(new URL('../.env',import.meta.url),'\nBACKUP_ENCRYPTION_KEY_BASE64='+process.env.BACKUP_ENCRYPTION_KEY_BASE64+'\nBACKUP_REPOSITORY=devnnex/TC-DURVID-ALLIANCE-BACKUPS\n');}
console.log(JSON.stringify({protectedTables:catalog.length,transactionalJournal:true,dispatchEnabled:false}));
