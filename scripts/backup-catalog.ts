import {executeSql} from './ords-sql.js';
import type {BackupColumn} from './backup-format.js';
export const baseTables=['BUSINESSES','SETUP_LOCK','LOCATIONS','USERS','ROLES','PERMISSIONS','ROLE_PERMISSIONS','USER_LOCATION_ROLES','USER_LOCATION_PERMISSIONS','AUTH_SESSIONS','DEVICES','UNITS_OF_MEASURE','PRODUCT_CATEGORIES','PRODUCTS','INGREDIENTS','SYNC_OPERATIONS','AUDIT_LOG','CHANGE_FEED','ADMINISTRATION_AUDIT','SCHEMA_MIGRATIONS'];
export const applicationFilter="(SUBSTR(table_name,1,9)='ALLIANCE_' OR table_name IN("+baseTables.map(name=>"'"+name+"'").join(',')+")) AND SUBSTR(table_name,1,16)<>'ALLIANCE_BACKUP_'";
export const sqlRows=async(sql:string)=>(await executeSql(sql)).flatMap(result=>result.resultSet?.items||[]) as Record<string,any>[];
export async function backupCatalog(){
 const tables=await sqlRows('SELECT table_name FROM user_tables WHERE '+applicationFilter+' ORDER BY table_name');
 const columns=await sqlRows('SELECT table_name,column_name,data_type,column_id,data_length,char_length FROM user_tab_columns WHERE '+applicationFilter+' ORDER BY table_name,column_id');
 const keys=await sqlRows("SELECT cc.table_name,cc.column_name,cc.position FROM user_constraints c JOIN user_cons_columns cc ON cc.constraint_name=c.constraint_name WHERE c.constraint_type='P' ORDER BY cc.table_name,cc.position");
 return tables.map(table=>({name:table.table_name as string,columns:columns.filter(column=>column.table_name===table.table_name) as unknown as BackupColumn[],keyColumns:keys.filter(key=>key.table_name===table.table_name).map(key=>key.column_name as string)}));
}
