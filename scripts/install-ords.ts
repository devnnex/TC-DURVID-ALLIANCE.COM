import { readFile,writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { executeSql } from './ords-sql.js';
const files=['008_ords_schema.sql','009_operational_schema.sql','010_activity_schema.sql','011_operations_schema.sql','012_offline_review_schema.sql','013_fast_auth_schema.sql','014_team_roles.sql','015_flexible_usernames.sql','016_receipt_storage.sql','017_scoped_users.sql','019_stock_notifications.sql','020_material_ledger.sql','021_event_notifications.sql','022_ingredient_transfers.sql','023_seasoned_stock.sql','028_percentage_stock.sql','security.sql','gcobarf_access_spec.sql','auth_proof.sql','activity.sql','ingredient_yield.sql','materials_spec.sql','material_units_spec.sql','sales_gate_spec.sql','production_spec.sql','pos_store.sql','material_ledger_spec.sql','material_ledger.sql','operations.sql','tips.sql','production.sql','customer_crm.sql','orders.sql','customer_schedule.sql','operations_commands.sql','operations_sales.sql','customer_payments.sql','pos_sales.sql','jespresso.sql','costing.sql','materials.sql','seasoned_stock.sql','024_seasoned_upgrade.sql','029_gcobarf_raw.sql','event_notifications_spec.sql','stock_notifications.sql','event_notifications.sql','ingredient_transfers.sql','material_units.sql','sales_gate.sql','gcobarf_access.sql','pos_api.sql','pos_batch.sql','administration.sql','catalog.sql','gcobarf_orders.sql','api.sql','018_release_usernames.sql','027_sales_gate_timer.sql','publish.sql'];
files.splice(files.indexOf('api.sql'),0,'assistant_context.sql','025_assistant.sql');
files.splice(files.indexOf('publish.sql'),0,'030_change_backups.sql');
const root=new URL('../database/ords/',import.meta.url);
const pieces:string[]=[],publishPieces:string[]=[];
for(const name of files){
  if(name==='018_release_usernames.sql')pieces.push("  EXECUTE IMMEDIATE 'BEGIN DBMS_UTILITY.COMPILE_SCHEMA(USER,FALSE);END;';");
  const sql=await readFile(new URL(name,root),'utf8');
  for(const statement of sql.split(/^\/\s*$/m).filter(s=>s.trim())){
    if(statement.includes("!'"))throw new Error('Revisa el delimitador del bloque '+name);
    const text=statement.trim(),chunks:string[]=[];let chunk='',bytes=0;
    for(const character of text){const size=Buffer.byteLength(character);if(bytes+size>24000){chunks.push(chunk);chunk='';bytes=0;}chunk+=character;bytes+=size;}if(chunk)chunks.push(chunk);
    const literal=chunks.length===1?`q'!${text}!'`:chunks.map(part=>`TO_CLOB(q'!${part}!')`).join(' || ');
    (name==='publish.sql'?publishPieces:pieces).push(`  EXECUTE IMMEDIATE ${literal};`);
  }
}
const source=`-- API ORDS: copiar TODO y pulsar el boton verde una sola vez.\n-- Conserva las tablas y datos de 001-007. Reejecutable para actualizar la API.\nDECLARE\n  invalid_count NUMBER;\nBEGIN\n${pieces.join('\n')}\n  SELECT COUNT(*) INTO invalid_count FROM user_errors WHERE name LIKE 'ALLIANCE_%';\n  IF invalid_count>0 THEN RAISE_APPLICATION_ERROR(-20002,'Hay errores de compilacion: consultar USER_ERRORS para ALLIANCE_%');END IF;\n${publishPieces.join('\n')}\n  COMMIT;\nEXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;\nEND;\n`;
await writeFile(new URL('install.sql',root),source);
if(process.argv.includes('--apply')){
  // Compile first; publish only after every package is valid.
  for(const name of files.filter(n=>n!=='publish.sql')){
    if(name==='018_release_usernames.sql')await executeSql('BEGIN DBMS_UTILITY.COMPILE_SCHEMA(USER,FALSE);END;');
    console.log('Compilando '+name);
    const sql=await readFile(new URL(name,root),'utf8');
    for(const statement of sql.split(/^\/\s*$/m).filter(s=>s.trim())){
      await executeSql(statement.trim());
    }
  }
  const checks=await executeSql("SELECT name,line,position,text FROM user_errors WHERE name LIKE 'ALLIANCE_%' ORDER BY name,sequence");
  const errors=checks.flatMap(x=>x.resultSet?.items||[]);if(errors.length)throw new Error(JSON.stringify(errors));
  const token=process.env.SETUP_TOKEN||'';if(token.length<32)throw new Error('Falta SETUP_TOKEN privado de 32+ caracteres.');
  const hash=createHash('sha256').update(token).digest('hex');
  await executeSql(`BEGIN MERGE INTO alliance_api_settings t USING(SELECT 1 id FROM dual) s ON(t.id=s.id) WHEN NOT MATCHED THEN INSERT(id,setup_hash) VALUES(1,'${hash}');COMMIT;END;`);
  await import('./install-backups.js');
  await executeSql(await readFile(new URL('publish.sql',root),'utf8'));
  console.log('API ORDS instalada y publicada. No se crearon negocios ni usuarios.');
}else console.log('database/ords/install.sql generado. Para instalar desde esta estación: npm run ords:install.');
