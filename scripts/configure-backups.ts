import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {executeSql} from './ords-sql.js';
import {literal,encryptionKey} from './backup-format.js';

const gh=process.env.ALLIANCE_GH_PATH||'gh',repository='devnnex/TC-DURVID-ALLIANCE.COM',backupRepository='devnnex/TC-DURVID-ALLIANCE-BACKUPS';
let token=execFileSync(gh,['auth','token','--hostname','github.com'],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
const key=process.env.BACKUP_ENCRYPTION_KEY_BASE64||'';encryptionKey(key).fill(0);
const password=process.env.ORACLE_PASSWORD_BASE64||Buffer.from(process.env.ORACLE_PASSWORD||'').toString('base64');if(!password)throw new Error('Falta la credencial privada de Oracle.');
for(const [name,value]of Object.entries({ORACLE_USER:process.env.ORACLE_USER||'ADMIN',ORACLE_PASSWORD_BASE64:password,BACKUP_ENCRYPTION_KEY_BASE64:key,ALLIANCE_BACKUP_GITHUB_TOKEN:token}))execFileSync(gh,['secret','set',name,'--repo',repository],{input:value,windowsHide:true,stdio:['pipe','pipe','pipe']});
execFileSync(gh,['secret','set','ALLIANCE_DISPATCH_TOKEN','--repo',backupRepository],{input:token,windowsHide:true,stdio:['pipe','pipe','pipe']});
const path='.github/workflows/keepalive.yml',url='https://api.github.com/repos/'+backupRepository+'/contents/'+path;
const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json'};
const previous=await fetch(url,{headers,signal:AbortSignal.timeout(15000)});if(!previous.ok&&previous.status!==404)throw new Error('No se pudo revisar la verificación independiente.');
const existing=previous.ok?await previous.json() as {sha:string}:null;
const response=await fetch(url,{method:'PUT',headers,body:JSON.stringify({message:'Independent database health dispatch without public repository inactivity suspension',content:Buffer.from(await readFile(new URL('../infrastructure/backups/keepalive.yml',import.meta.url))).toString('base64'),...(existing?{sha:existing.sha}:{})}),signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error('No se pudo instalar la verificación independiente.');
const folder=new URL('../.tools/recovery-2026-12-11/',import.meta.url);await mkdir(folder,{recursive:true});await writeFile(new URL('backup-recovery-key.txt',folder),'Alliance Oracle backup recovery key (AES-256-GCM)\nKeep this file private and outside the database.\nBACKUP_ENCRYPTION_KEY_BASE64='+key+'\n',{mode:0o600});
await executeSql(`BEGIN UPDATE alliance_backup_control SET dispatch_url='https://api.github.com/repos/${repository}/actions/workflows/oracle-backups.yml/dispatches',dispatch_token=${literal(token)},enabled=0 WHERE id=1;COMMIT;END;`);
await executeSql("BEGIN DBMS_NETWORK_ACL_ADMIN.APPEND_HOST_ACE(host=>'api.github.com',lower_port=>443,upper_port=>443,ace=>xs$ace_type(privilege_list=>xs$name_list('http'),principal_name=>SYS_CONTEXT('USERENV','CURRENT_SCHEMA'),principal_type=>xs_acl.ptype_db));END;");
if(process.argv.includes('--enable')){
 execFileSync(gh,['variable','set','ALLIANCE_BACKUPS_ENABLED','--repo',repository,'--body','true'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 await executeSql("DECLARE n NUMBER;BEGIN UPDATE alliance_backup_control SET enabled=1 WHERE id=1;SELECT COUNT(*) INTO n FROM user_scheduler_jobs WHERE job_name='ALLIANCE_BACKUP_DISPATCH' AND enabled='FALSE';IF n>0 THEN DBMS_SCHEDULER.ENABLE('ALLIANCE_BACKUP_DISPATCH');END IF;COMMIT;END;");
}
token='';console.log(JSON.stringify({secretsConfigured:true,privateHealthSchedule:true,enabled:process.argv.includes('--enable'),recoveryKeySavedLocally:true}));
