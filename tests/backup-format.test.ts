import {describe,it,expect} from 'vitest';
import {randomBytes} from 'node:crypto';
import {encryptBackup,decryptBackup,encryptionKey,identifier,restorationOrder,clobLiteral,snapshotSql,restoreTableSql,materializeBackup,digest,type BackupColumn} from '../scripts/backup-format';

describe('Respaldos cifrados de Oracle',()=>{
 it('recompone solo las tablas cambiadas y conserva las eliminaciones del catálogo',async()=>{
  const key=randomBytes(32),parent={format:'alliance-oracle-backup/v1',database:'JOLIVIA',schema:'ADMIN',scn:'10',tables:[{name:'A',data:'old'},{name:'B',data:'keep'},{name:'C',data:'deleted'}],sources:'programs'};
  const archive=encryptBackup(parent,key),document={...parent,scn:'11',tables:[{name:'A',data:'new'}],tableNames:['A','B'],sources:null,parent:{object:'archives/2026-12/sample.alliance-backup',checksum:digest(archive)}};
  const result=await materializeBackup(document,key,async()=>archive);expect(result.tables).toEqual([{name:'A',data:'new'},{name:'B',data:'keep'}]);expect(result.sources).toBe('programs');
  await expect(materializeBackup({...document,parent:{...document.parent,checksum:'0'.repeat(64)}},key,async()=>archive)).rejects.toThrow('no coincide');
 });
 it('restaura Unicode, documentos largos y valores numéricos sin reinterpretarlos',()=>{
  const key=randomBytes(32),document={data:'[{"VALUE":999999999999999999999999,"TEXT":"Olivia · Cafetería"}]',long:'dato privado ñ'.repeat(5000)};
  const archive=encryptBackup(document,key);expect(archive.includes(Buffer.from('dato privado'))).toBe(false);expect(decryptBackup(archive,key)).toEqual(document);
  expect(encryptBackup(document,key)).not.toEqual(archive);
 });
 it('rechaza cambios en el archivo y una clave equivocada',()=>{
  const key=randomBytes(32),archive=encryptBackup({business:'private'},key),tampered=Buffer.from(archive);tampered[tampered.length-1]^=1;
  expect(()=>decryptBackup(tampered,key)).toThrow();expect(()=>decryptBackup(archive,randomBytes(32))).toThrow();expect(()=>decryptBackup(Buffer.from('incomplete'),key)).toThrow();
 });
 it('exige una clave de 256 bits y rechaza identificadores inyectados',()=>{
  expect(()=>encryptionKey('bad')).toThrow();expect(encryptionKey(Buffer.alloc(32).toString('base64'))).toHaveLength(32);expect(()=>identifier('USERS; DROP TABLE USERS')).toThrow();
 });
 it('ordena las claves foráneas y detecta ciclos antes de crear tablas',()=>{
  expect(restorationOrder([{name:'CHILD',dependencies:['PARENT']},{name:'PARENT',dependencies:[]}]).map(t=>t.name)).toEqual(['PARENT','CHILD']);
  expect(()=>restorationOrder([{name:'A',dependencies:['B']},{name:'B',dependencies:['A']}])).toThrow('circulares');
 });
 it('escapa comillas y divide CLOB por bytes conservando Unicode',()=>{
  const source="Línea 'privada' 👋".repeat(2000),sql=clobLiteral(source),parts=[...sql.matchAll(/TO_CLOB\('((?:''|[^'])*)'\)/g)].map(match=>match[1]);
  expect(parts.length).toBeGreaterThan(1);expect(parts.every(part=>Buffer.byteLength(part)<=12000)).toBe(true);expect(parts.map(part=>part.replace(/''/g,"'")).join('')).toBe(source);
 });
 it('conserva el punto consistente y UTC sin convertir NUMBER a números de JavaScript',()=>{
  const columns=[{column_name:'ID',data_type:'NUMBER'},{column_name:'STAMP',data_type:'TIMESTAMP(6) WITH TIME ZONE'}] as BackupColumn[];
  expect(snapshotSql('USERS',columns,'123','','ID'.split(','))).toContain('AS OF SCN 123');
  const sql=restoreTableSql('USERS',columns,'[{"ID":999999999999999999999999,"STAMP":"2026-12-11T20:00:00.000000000Z"}]');
  expect(sql).toContain('999999999999999999999999');expect(sql).toContain('FROM_TZ');expect(sql).toContain("'UTC'");
 });
});
