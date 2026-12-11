import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';

const magic=Buffer.from('ALLIANCE-BACKUP-1\0');
export const digest=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
export function encryptionKey(value:string){const key=Buffer.from(value,'base64');if(key.length!==32||key.toString('base64')!==value)throw new Error('BACKUP_ENCRYPTION_KEY_BASE64 debe contener 32 bytes en base64.');return key;}
export function encryptBackup(document:unknown,key:Buffer){
  if(key.length!==32)throw new Error('La clave de respaldo debe tener 32 bytes.');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(magic);
  const ciphertext=Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(document)))),cipher.final()]);
  return Buffer.concat([magic,iv,cipher.getAuthTag(),ciphertext]);
}
export function decryptBackup(archive:Buffer,key:Buffer):any{
  if(archive.length<magic.length+29||!archive.subarray(0,magic.length).equals(magic))throw new Error('Formato de respaldo inválido.');
  const offset=magic.length,decipher=createDecipheriv('aes-256-gcm',key,archive.subarray(offset,offset+12));
  decipher.setAAD(magic);decipher.setAuthTag(archive.subarray(offset+12,offset+28));
  const compressed=Buffer.concat([decipher.update(archive.subarray(offset+28)),decipher.final()]);
  return JSON.parse(gunzipSync(compressed,{maxOutputLength:256*1024*1024}).toString('utf8'));
}
export async function materializeBackup(document:any,key:Buffer,load:(object:string)=>Promise<Buffer>,depth=0):Promise<any>{
 if(document.format!=='alliance-oracle-backup/v1'||!Array.isArray(document.tables)||depth>100)throw new Error('Cadena de respaldo inválida.');
 if(!document.parent)return document;
 const parent=document.parent;if(!/^archives\/[\w./-]+\.alliance-backup$/.test(parent.object)||parent.object.includes('..')||!/^[a-f0-9]{64}$/.test(parent.checksum))throw new Error('Referencia de respaldo inválida.');
 const archive=await load(parent.object);if(digest(archive)!==parent.checksum)throw new Error('La copia anterior no coincide.');
 const previous=await materializeBackup(decryptBackup(archive,key),key,load,depth+1);
 if(previous.database!==document.database||previous.schema!==document.schema||BigInt(previous.scn)>BigInt(document.scn))throw new Error('Los puntos de recuperación no pertenecen a la misma base.');
 const tables=new Map<string,any>(previous.tables.map((table:any)=>[table.name,table]));
 for(const table of document.tables)tables.set(table.name,table);
 const names=document.tableNames;if(!Array.isArray(names)||names.some((name:string)=>!tables.has(name)))throw new Error('Faltan tablas de la cadena.');
 return {...document,tables:names.map((name:string)=>tables.get(name)),sources:document.sources??previous.sources};
}
export function identifier(value:string){if(!/^[A-Z][A-Z0-9_]{0,127}$/.test(value))throw new Error('Identificador Oracle inválido.');return '"'+value+'"';}
export const literal=(value:string)=>"'"+value.replace(/'/g,"''")+"'";
export function clobLiteral(value:string){
  const parts:string[]=[];let part='',bytes=0;
  for(const character of value){const next=Buffer.byteLength(character.replace(/'/g,"''"));if(bytes+next>12000){parts.push('TO_CLOB('+literal(part)+')');part='';bytes=0;}part+=character;bytes+=next;}
  if(part||!parts.length)parts.push('TO_CLOB('+literal(part)+')');return parts.join('||');
}
export interface BackupColumn {column_name:string;data_type:string;column_id:number;data_length:number;char_length:number;}
export function restorationOrder<T extends {name:string;dependencies:string[]}>(tables:T[]):T[]{
 const names=new Set(tables.map(table=>table.name)),done=new Set<string>(),result:T[]=[];
 while(result.length<tables.length){const next=tables.find(table=>!done.has(table.name)&&table.dependencies.every(parent=>!names.has(parent)||done.has(parent)||parent===table.name));if(!next)throw new Error('Dependencias circulares en el respaldo.');done.add(next.name);result.push(next);}
 return result;
}
export function jsonExpression(column:BackupColumn,prefix=''){
  const name=prefix+identifier(column.column_name),type=column.data_type;
  if(type==='DATE')return `TO_CHAR(${name},'YYYY-MM-DD"T"HH24:MI:SS')`;
  if(type.startsWith('TIMESTAMP'))return type.includes('TIME ZONE')?`TO_CHAR(${name} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.FF9"Z"')`:`TO_CHAR(${name},'YYYY-MM-DD"T"HH24:MI:SS.FF9')`;
  if(type==='RAW')return `RAWTOHEX(${name})`;
  if(type==='BLOB')return `alliance_backup.blob_hex(${name})`;
  if(type==='CLOB'||type==='NCLOB')return `alliance_backup.plain_text(${name})`;
  if(!/^(NUMBER|FLOAT|BINARY_FLOAT|BINARY_DOUBLE|VARCHAR2|NVARCHAR2|CHAR|NCHAR|CLOB|NCLOB)$/.test(type))throw new Error('Tipo sin respaldo verificado: '+type);
  return name;
}
export function rowExpression(columns:BackupColumn[],prefix=''){
  return 'JSON_OBJECT('+columns.map(column=>literal(column.column_name)+' VALUE '+jsonExpression(column,prefix)).join(',')+' NULL ON NULL RETURNING CLOB)';
}
export function snapshotSql(table:string,columns:BackupColumn[],scn:string,where='',keyColumns:string[]=[]){
  if(!/^\d+$/.test(scn))throw new Error('SCN inválido.');
  return `SELECT JSON_ARRAYAGG(${rowExpression(columns)}${keyColumns.length?' ORDER BY '+keyColumns.map(identifier).join(','):''} RETURNING CLOB) data_json,COUNT(*) row_count FROM ${identifier(table)} AS OF SCN ${scn}${where?' WHERE '+where:''}`;
}
export function restoreTableSql(table:string,columns:BackupColumn[],data:string){
  if(!data.startsWith('['))throw new Error('El respaldo debe contener un arreglo de filas.');
  const definitions=columns.map(column=>{
    const type=/^(NUMBER|FLOAT|BINARY_FLOAT|BINARY_DOUBLE)$/.test(column.data_type)?'NUMBER':column.data_type==='RAW'?'VARCHAR2(4000)':column.data_type==='DATE'||column.data_type.startsWith('TIMESTAMP')?'VARCHAR2(80)':'CLOB';
    return `${identifier(column.column_name)} ${type} PATH '$."${column.column_name}"' ERROR ON ERROR`;
  });
  const values=columns.map(column=>{
    const name='r.'+identifier(column.column_name),type=column.data_type;
    if(type==='RAW')return `HEXTORAW(${name})`;
    if(type==='BLOB')return `alliance_backup.hex_blob(${name})`;
    if(type==='DATE')return `TO_DATE(${name},'YYYY-MM-DD"T"HH24:MI:SS')`;
    if(type.startsWith('TIMESTAMP'))return type.includes('TIME ZONE')?`FROM_TZ(TO_TIMESTAMP(${name},'YYYY-MM-DD"T"HH24:MI:SS.FF9"Z"'),'UTC')`:`TO_TIMESTAMP(${name},'YYYY-MM-DD"T"HH24:MI:SS.FF9')`;
    return name;
  });
  // Keep the original JSON text: large NUMBER values must never pass through JS numbers.
  return `DECLARE payload CLOB:=${clobLiteral(data)};BEGIN INSERT INTO ${identifier(table)}(${columns.map(c=>identifier(c.column_name)).join(',')}) SELECT ${values.join(',')} FROM JSON_TABLE(payload,'$[*]' COLUMNS(${definitions.join(',')})) r;END;`;
}
