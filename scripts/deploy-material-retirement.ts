import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {executeSql} from './ords-sql.js';

if (!process.argv.includes('--apply')) throw Error('Usa --apply para compilar los paquetes de retiro de insumos.');
const packages = [['ALLIANCE_MATERIALS', 'materials.sql'], ['ALLIANCE_OPERATIONS_SALES', 'operations_sales.sql']];
const backup = new URL('../.tools/material-retirement-backup/' + new Date().toISOString().replace(/[:.]/g, '-') + '/', import.meta.url);
const rows = async (sql: string) => (await executeSql(sql)).flatMap(item => item.resultSet?.items || []) as Record<string, any>[];
await mkdir(backup, {recursive: true});
for (const [name] of packages) for (const type of ['PACKAGE', 'PACKAGE BODY']) {
  const source = await rows(`SELECT text FROM user_source WHERE name='${name}' AND type='${type}' ORDER BY line`);
  if (!source.length) throw Error('No se encontró el paquete publicado ' + name);
  await writeFile(new URL(name + '-' + type.replace(' ', '_') + '.sql', backup), 'CREATE OR REPLACE ' + source.map(row => row.text).join(''));
}
// Package compilation only: no migrations and no business rows are modified.
for (const [, file] of packages) {
  const source = await readFile(new URL('../database/ords/' + file, import.meta.url), 'utf8');
  for (const statement of source.split(/^\/\s*$/m).filter(value => value.trim())) await executeSql(statement.trim());
}
for (let pass = 0; pass < 4; pass++) {
  const invalid = await rows("SELECT object_name,object_type FROM user_objects WHERE object_name LIKE 'ALLIANCE_%' AND status='INVALID' AND object_type IN('PACKAGE','PACKAGE BODY') ORDER BY object_type,object_name");
  if (!invalid.length) break;
  for (const row of invalid) {
    if (!/^ALLIANCE_[A-Z_]+$/.test(row.object_name)) throw Error('Nombre de paquete inválido.');
    await executeSql('ALTER PACKAGE ' + row.object_name + ' COMPILE ' + (row.object_type === 'PACKAGE BODY' ? 'BODY' : 'SPECIFICATION'));
  }
}
const errors = await rows("SELECT name,line,position,text FROM user_errors WHERE name LIKE 'ALLIANCE_%' ORDER BY name,sequence");
if (errors.length) throw Error(JSON.stringify(errors));
console.log('Oracle: retiro de insumos y validación de ventas compilados sin errores. Respaldo privado en .tools/material-retirement-backup/.');
