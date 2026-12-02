import {readFile,mkdir,writeFile} from 'node:fs/promises';import {executeSql} from './ords-sql.js';import {buildAssistantKnowledge} from './assistant-knowledge.js';
const knowledge=await buildAssistantKnowledge(),files=['assistant_context.sql','025_assistant.sql'];
if(!process.argv.includes('--apply')){console.log('Actualizar guías y contexto verificado de Olivia, conservando modelo, clave y cuota. Usa --apply para publicar.');process.exit(0);}
const backup=new URL('../.tools/assistant-context-backup/'+Date.now()+'/',import.meta.url);await mkdir(backup,{recursive:true});const previous:{name:string,body:string}[]=[];
for(const name of ['ALLIANCE_ASSISTANT_CONTEXT','ALLIANCE_ASSISTANT'])for(const type of ['PACKAGE','PACKAGE BODY']){
 const rows=(await executeSql(`SELECT text FROM user_source WHERE name='${name}' AND type='${type}' ORDER BY line`)).flatMap(r=>r.resultSet?.items||[]) as {text:string}[];
 if(rows.length){const body='CREATE OR REPLACE '+rows.map(r=>r.text).join('');previous.push({name,body});await writeFile(new URL(name+'-'+type.replace(' ','_')+'.sql',backup),body+'\n/\n');}
}
try{
 for(const file of files)for(const sql of (await readFile(new URL('../database/ords/'+file,import.meta.url),'utf8')).split(/^\/\s*$/m).filter(s=>s.trim()))await executeSql(sql.trim());
 const errors=(await executeSql("SELECT name,line,text FROM user_errors WHERE name IN('ALLIANCE_ASSISTANT_CONTEXT','ALLIANCE_ASSISTANT') ORDER BY name,sequence")).flatMap(r=>r.resultSet?.items||[]);if(errors.length)throw Error(JSON.stringify(errors));
 const parts:string[]=[];let part='';for(const char of JSON.stringify(knowledge)){const next=char.replace(/'/g,"''");if(Buffer.byteLength(part+next)>15000){parts.push("TO_CLOB('"+part+"')");part='';}part+=next;}if(part)parts.push("TO_CLOB('"+part+"')");
 await executeSql('BEGIN UPDATE alliance_ai_settings SET knowledge='+parts.join('||')+' WHERE id=1;IF SQL%ROWCOUNT<>1 THEN RAISE_APPLICATION_ERROR(-20088,\'Falta la configuración de Olivia.\');END IF;COMMIT;END;');
 console.log('Olivia: guías vigentes y consulta operativa por permiso instaladas sin errores. Modelo, clave, cuota y registros del negocio conservados.');
}catch(error){for(const source of previous)await executeSql(source.body);throw error;}
