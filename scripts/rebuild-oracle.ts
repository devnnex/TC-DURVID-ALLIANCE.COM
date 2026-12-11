import {readFile,readdir,appendFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {executeSql} from './ords-sql.js';
import {prepareMigration} from './sql-migration.js';

if(!process.argv.includes('--initialize-empty'))throw new Error('Usa --initialize-empty para reconstruir únicamente una base vacía.');
const rows=async(sql:string)=>(await executeSql(sql)).flatMap(result=>result.resultSet?.items||[]) as Record<string,any>[];
const [identity]=await rows("SELECT SYS_CONTEXT('USERENV','DB_NAME') database_name FROM dual");
if(!String(identity?.database_name).endsWith('_JOLIVIA'))throw new Error('El destino no es JOLIVIA.');
const [exists]=await rows("SELECT COUNT(*) n FROM user_tables WHERE table_name='BUSINESSES'");
if(exists.n){const [data]=await rows('SELECT COUNT(*) n FROM businesses');if(data.n)throw new Error('La base ya contiene negocios. No se permite reconstruir sobre datos existentes.');}
await executeSql("BEGIN EXECUTE IMMEDIATE 'CREATE TABLE schema_migrations(filename VARCHAR2(160) PRIMARY KEY,checksum VARCHAR2(64) NOT NULL,applied_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL)';EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-955 THEN RAISE;END IF;END;");
const folder=new URL('../database/migrations/',import.meta.url);
for(const file of (await readdir(folder)).filter(name=>/^00[1-7]_.*\.sql$/.test(name)).sort()){
  const migration=prepareMigration(await readFile(new URL(file,folder),'utf8'));
  const [done]=await rows(`SELECT checksum FROM schema_migrations WHERE filename='${file}'`);
  if(done){if(![migration.checksum,migration.previousChecksum].includes(done.checksum))throw new Error('La migración registrada cambió: '+file);continue;}
  await executeSql(migration.sql);
  await executeSql(`BEGIN INSERT INTO schema_migrations(filename,checksum) VALUES('${file}','${migration.checksum}');COMMIT;END;`);
  console.log('Esquema base: '+file);
}
if(!process.env.SETUP_TOKEN){process.env.SETUP_TOKEN=randomBytes(32).toString('hex');await appendFile(new URL('../.env',import.meta.url),'\nSETUP_TOKEN='+process.env.SETUP_TOKEN+'\n');}
if(!process.argv.includes('--apply'))process.argv.push('--apply');
await import('./install-ords.js');
console.log('Estructura JOLIVIA reconstruida. Los negocios y datos se restauran por separado.');
