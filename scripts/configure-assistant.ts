import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { executeSql } from './ords-sql.js';
import { buildAssistantKnowledge } from './assistant-knowledge.js';
const root=new URL('../',import.meta.url);
const knowledge=await buildAssistantKnowledge();
const sectionCount=Object.keys(knowledge.businesses).reduce((total,key)=>total+Object.keys(knowledge.businesses[key].sections).length,0);
const literal=(s:string)=>"'"+s.replace(/'/g,"''")+"'";
function clob(s:string){
 const chunks:string[]=[];let chunk='',size=0;
 for(const ch of s){const bytes=Buffer.byteLength(ch.replace(/'/g,"''"));if(size+bytes>16000){chunks.push(chunk);chunk='';size=0;}chunk+=ch;size+=bytes;}
 if(chunk)chunks.push(chunk);return chunks.map(p=>'TO_CLOB('+literal(p)+')').join('||');
}
if(!process.argv.includes('--apply')){
 console.log(`Olivia preparada: 3 negocios, ${sectionCount} guías de secciones y ${knowledge.documents.length} manuales. --apply instala únicamente su configuración, paquete y ruta privada en Oracle.`);
}else{
 const key=process.env.OPENROUTER_API_KEY||'',model=process.env.OPENROUTER_MODEL||'openai/gpt-4.1';
 if(!/^sk-or-v1-[a-f0-9]{64}$/.test(key))throw Error('Configura OPENROUTER_API_KEY en .env privado.');
 if(!/^[a-z0-9._/-]{3,120}$/i.test(model))throw Error('OPENROUTER_MODEL no es válido.');
 const credentialCheck=await fetch('https://openrouter.ai/api/v1/key',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(15000)});
 if(!credentialCheck.ok)throw Error('OpenRouter no aceptó la clave privada. Revisa su estado antes de publicar.');
 const models=await fetch('https://openrouter.ai/api/v1/models',{signal:AbortSignal.timeout(15000)}).then(r=>r.json()) as {data:Array<{id:string;supported_parameters?:string[];reasoning?:{mandatory?:boolean}}>};
 if(!models.data.some(m=>m.id===model))throw Error('El modelo configurado no está disponible en OpenRouter.');
 const fallback=process.env.OPENROUTER_FALLBACK_MODEL||'nvidia/nemotron-3.5-super-vl:free';
 const fallbackInfo=models.data.find(m=>m.id===fallback);
 if(!fallback.endsWith(':free')||!fallbackInfo?.supported_parameters?.includes('structured_outputs')||fallbackInfo.reasoning?.mandatory)throw Error('El respaldo debe ser un modelo gratuito disponible, con salida estructurada y razonamiento opcional.');
 knowledge.fallbackModel=fallback;
 const backup=(await executeSql("SELECT text FROM user_source WHERE name='ALLIANCE_API' AND type='PACKAGE BODY' ORDER BY line")).flatMap(r=>r.resultSet?.items||[]).map(r=>(r as {text:string}).text).join('');
 if(!backup.startsWith('PACKAGE BODY alliance_api'))throw Error('No fue posible respaldar la API publicada.');
 const source=await readFile(new URL('database/ords/api.sql',root),'utf8');
 const expected=source.replace(/^.*path_value='\/assistant\/chat'.*\r?\n/m,'').split(/CREATE OR REPLACE PACKAGE BODY /i)[1].replace(/\s*\/\s*$/,'');
 const normalize=(s:string)=>s.replace(/\r\n/g,'\n').trim();
 const current=source.split(/CREATE OR REPLACE PACKAGE BODY /i)[1].replace(/\s*\/\s*$/,'');
 if(![expected,current].some(body=>normalize(backup)===normalize('PACKAGE BODY '+body)))throw Error('La API publicada difiere de la versión revisada. Compara el origen antes de reemplazarla.');
 await mkdir(new URL('.tools/assistant-backup/',root),{recursive:true});
 await writeFile(new URL('.tools/assistant-backup/api-before.sql',root),'CREATE OR REPLACE '+backup+'\n/\n');
 for(const sql of (await readFile(new URL('database/ords/025_assistant.sql',root),'utf8')).split(/^\/\s*$/m).filter(s=>s.trim()))await executeSql(sql.trim());
 let errors=(await executeSql("SELECT name,line,text FROM user_errors WHERE name='ALLIANCE_ASSISTANT' ORDER BY sequence")).flatMap(r=>r.resultSet?.items||[]);
 if(errors.length)throw Error(JSON.stringify(errors));
 // Never save a SQL file with the credential or echo a secret-bearing SQL statement.
 try{await executeSql(`BEGIN UPDATE alliance_ai_settings SET api_key=${literal(key)},model=${literal(model)},knowledge=${clob(JSON.stringify(knowledge))},enabled=1 WHERE id=1;COMMIT;END;`);}catch{throw Error('No se pudo guardar la configuración privada de Olivia. La API anterior permanece intacta.');}
 try{
  const body=source.split(/CREATE OR REPLACE PACKAGE BODY /i)[1].replace(/\s*\/\s*$/,'');
  await executeSql('CREATE OR REPLACE PACKAGE BODY '+body);
  errors=(await executeSql("SELECT name,line,text FROM user_errors WHERE name IN('ALLIANCE_API','ALLIANCE_ASSISTANT') ORDER BY name,sequence")).flatMap(r=>r.resultSet?.items||[]);
  if(errors.length)throw Error(JSON.stringify(errors));
 }catch(error){await executeSql('CREATE OR REPLACE '+backup);throw error;}
 console.log(`Olivia instalada en Oracle: ${knowledge.documents.length} manuales, catálogo por negocio y acceso autenticado. Clave privada protegida; API compilada sin errores.`);
}
