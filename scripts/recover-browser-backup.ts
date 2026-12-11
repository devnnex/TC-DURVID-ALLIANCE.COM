import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID,randomBytes} from 'node:crypto';
import {executeSql} from './ords-sql.js';
import {restoreTableSql,type BackupColumn} from './backup-format.js';

const input=process.argv[process.argv.indexOf('--source')+1],identitiesFile=process.argv[process.argv.indexOf('--identities')+1];
if(!process.argv.includes('--source')||!process.argv.includes('--identities'))throw new Error('Indica --source y --identities privados.');
const recovered=JSON.parse(await readFile(input,'utf8')),identity=JSON.parse(await readFile(identitiesFile,'utf8'));
const cached=recovered.databases.flatMap((db:any)=>db.stores.snapshots||[]),business=identity.businessId;
const tables=new Map<string,Map<string,Record<string,any>>>();
function add(table:string,key:string,row:Record<string,any>){if(!tables.has(table))tables.set(table,new Map());tables.get(table)!.set(key,row);}
const knownUsers=new Set<string>();
for(const user of identity.users){knownUsers.add(user.id);add('USERS',user.id,{ID:user.id,BUSINESS_ID:business,USERNAME:user.username,FULL_NAME:user.name,PASSWORD_HASH:user.password_hash,ACTIVE:1,DELETED_AT:null});for(const location of user.locations)add('USER_LOCATION_ROLES',user.id+':'+location,{BUSINESS_ID:business,USER_ID:user.id,LOCATION_ID:location,ROLE_CODE:user.role});}
// Historical actors retain their IDs without acquiring access to the rebuilt system.
for(const record of cached)if(record.context?.user?.business_id===business&&!knownUsers.has(record.context.user.id)){
 const user=record.context.user;knownUsers.add(user.id);add('USERS',user.id,{ID:user.id,BUSINESS_ID:business,USERNAME:user.username,FULL_NAME:user.name,PASSWORD_HASH:'disabled-recovery-'+randomBytes(32).toString('hex'),ACTIVE:0,DELETED_AT:'2026-12-11T00:00:00.000Z'});
}
function actor(id:string|undefined){if(!id)return identity.users[0].id;if(!knownUsers.has(id)){knownUsers.add(id);add('USERS',id,{ID:id,BUSINESS_ID:business,USERNAME:'archived-'+id,FULL_NAME:'Actor histórico recuperado',PASSWORD_HASH:'disabled-recovery-'+randomBytes(32).toString('hex'),ACTIVE:0,DELETED_AT:'2026-12-11T00:00:00.000Z'});}return id;}
add('BUSINESSES',business,{ID:business,SLUG:identity.slug,NAME:'TC-DURVID Alliance',CURRENCY:'COP',LOCALE:'es-CO'});
for(const location of identity.locations)add('LOCATIONS',location.id,{ID:location.id,BUSINESS_ID:business,SLUG:location.slug,NAME:location.name,COLOR:location.color,ACTIVE:1,CHANGE_CURSOR:0});
const categoryByName=new Map<string,string>();
function category(id:string|undefined,name:string){if(categoryByName.has(name))return categoryByName.get(name)!;const key=id||randomUUID();categoryByName.set(name,key);add('PRODUCT_CATEGORIES',key,{ID:key,BUSINESS_ID:business,NAME:name});return key;}
const scopeReports:any[]=[];
for(const location of identity.locations){
 const candidates=cached.filter((row:any)=>row.state&&row.context?.is_owner&&row.context.user.business_id===business&&row.scope.split(':').at(-2)===location.id).sort((a:any,b:any)=>String(b.state.lastSync).localeCompare(String(a.state.lastSync)));
 const selected=candidates[0];if(!selected){scopeReports.push({branch:location.slug,recovered:false});continue;}
 const state=selected.state,operations=state.operations,at=state.lastSync,base={BUSINESS_ID:business,LOCATION_ID:location.id};
 const document=(entity:string,id:string,value:any,version=1)=>{
  const item=structuredClone(value);delete item.sharedProof;
  for(const name of ['restaurant_tables','session_items','menu_categories'])if(!['restaurant_tables','session_items','menu_categories'].includes(entity))delete item[name];
  add('ALLIANCE_POS_DOCUMENTS',location.id+':'+entity+':'+id,{...base,ENTITY:entity,ID:id,DATA_JSON:JSON.stringify(item),VERSION:version,CREATED_AT:item.created_at||item.createdAt||item.at||at});
 };
 for(const [entity,records]of Object.entries(state.docs) as [string,any[]][])for(const record of records)document(entity,String(record.id),record,state.docVersions?.[entity]?.[record.id]||1);
 for(const record of state.docs.menu_categories)category(record.id,record.name);
 const currentProducts=new Map<string,any>(state.docs.menu_items.map((item:any)=>[item.id,item]));
 const product=(id:string,facts:any={})=>{
  if(!id||tables.get('PRODUCTS')?.has(id))return;
  const item=currentProducts.get(id),name=item?.name||facts.name||facts.product||id;
  const categoryName=state.docs.menu_categories.find((c:any)=>c.id===item?.category_id)?.name||'Otros';
  add('PRODUCTS',id,{ID:id,BUSINESS_ID:business,SKU:id,NAME:name,CATEGORY_ID:category(item?.category_id,categoryName),PRICE_MINOR:Math.round((item?.price||facts.salePrice||0)*100),KIND:'SIMPLE',UNIT_ID:'u',ACTIVE:item&&item.is_available!==false?1:0,VERSION:Math.max(1,facts.version||1),UPDATED_AT:facts.updatedAt||at});
 };
 for(const item of state.docs.menu_items)product(item.id,item);
 for(const stock of Object.values(state.stock) as any[]){product(stock.productId,stock);add('ALLIANCE_POS_STOCK',location.id+':'+stock.productId,{...base,PRODUCT_ID:stock.productId,STOCK:stock.stock,COST_MINOR:Math.round(stock.costPrice*100),MIN_STOCK:stock.minStock||0,CODE:stock.code||null,UNIT_NAME:stock.unit||'unidad',UPDATED_AT:stock.updatedAt||at,VERSION:stock.version||1,ALLOW_NEGATIVE:stock.stock<0?1:0,ALERT_PERCENT:stock.alertPercent??null,ALERT_BASE_QUANTITY:stock.alertBaseQuantity||Math.max(0,stock.stock)});}
 for(const item of operations.ingredients){
  add('ALLIANCE_RAW_STOCK',location.id+':'+item.id,{...base,ID:item.id,NAME:item.name,UNIT_ID:item.unit==='unit'?'u':item.unit,QUANTITY:item.quantity,UNIT_COST:item.unitCost,MIN_STOCK:item.minStock||0,VERSION:item.revision||1,ALLOW_NEGATIVE:item.quantity<0?1:0,STOCK_STAGE:item.stage||'raw',SOURCE_ID:item.sourceId||null,ALERT_PERCENT:item.alertPercent??null,ALERT_BASE_QUANTITY:item.alertBaseQuantity||Math.max(0,item.quantity)});
  if(item.archived)document('op_archivedingredients',item.id,{id:item.id,recovered:true});
 }
 for(const movement of operations.materialMovements)add('ALLIANCE_RAW_MOVEMENTS',location.id+':'+movement.id,{...base,ID:movement.id,INGREDIENT_ID:movement.ingredientId,ACTOR_USER_ID:actor(movement.actorId),DELTA:movement.delta,STOCK_BEFORE:movement.before,STOCK_AFTER:movement.after,UNIT_COST:movement.unitCost,KIND:movement.kind,REFERENCE:movement.reference||null,CREATED_AT:movement.at,ALLOW_NEGATIVE:movement.after<0?1:0});
 const collections=['suppliers','purchases','recipes','customers','debts','settlements','cashSessions','cashMovements','tickets','cashReviews','customerPayments','deliveryHolds','productions','preparations','recipeSupplies','materialHistory','devices'];
 for(const name of collections)for(const record of operations[name]||[])document('op_'+name.toLowerCase(),String(record.id),record);
 document('op_settings','primary',operations.settings);
 if(state.incomeCutoff)document('configuration','history',{income_cutoff:state.incomeCutoff});
 if(state.costing?.model){const {history,approved,productionReports,sharedProof,...primary}=state.costing;document('costing','primary',primary);for(const record of productionReports||[])document('op_productionreports',String(record.id),record);}
 for(const movement of state.movements){
  product(movement.productId,movement);const byName=identity.users.find((user:any)=>user.name===movement.user||user.username===movement.user);
  add('ALLIANCE_POS_MOVEMENTS',location.id+':'+movement.movementId,{...base,ID:movement.movementId,PRODUCT_ID:movement.productId,ACTOR_USER_ID:actor(byName?.id),DELTA:movement.delta,STOCK_BEFORE:movement.before??0,STOCK_AFTER:movement.after??0,COST_MINOR:Math.round((movement.unitCost||0)*100),KIND:movement.type,REFERENCE:movement.reference||null,SESSION_ID:movement.sessionId||null,CREATED_AT:movement.date,ALLOW_NEGATIVE:movement.after<0?1:0});
 }
 for(const sale of state.sales){
  const cost=(sale.items||[]).reduce((total:number,item:any)=>total+Math.round((item.unit_cost||0)*100*(item.quantity||0)),0);
  add('ALLIANCE_POS_SALES',location.id+':'+sale.id,{...base,ID:sale.id,SESSION_ID:sale.sessionId,ACTOR_USER_ID:actor(sale.soldByUserId),INVOICE_JSON:JSON.stringify(sale),SUBTOTAL_MINOR:Math.round(sale.totals.subtotal*100),TOTAL_MINOR:Math.round(sale.totals.total*100),COST_MINOR:cost,VOIDED:sale.voided?1:0,CREATED_AT:sale.createdAt});
 }
 for(const item of operations.materialLedger||[])add('ALLIANCE_MATERIAL_ENTRIES',location.id+':'+item.id,{...base,ID:item.id,MOVEMENT_ID:item.movementId||null,INGREDIENT_ID:item.ingredientId,NAME:item.name,UNIT_ID:item.unit==='unit'?'u':item.unit,QUANTITY_DELTA:item.delta,STOCK_BEFORE:item.before,STOCK_AFTER:item.after,COST_BEFORE:item.costBefore,COST_AFTER:item.costAfter,UNIT_COST:item.unitCost,TOTAL_COST:item.totalCost,SOURCE:item.source,KIND:item.kind,ESTIMATED:item.estimated?1:0,REFERENCE:item.reference||null,ACTOR_ID:item.actorId||null,ACTOR_NAME:item.actorName||null,OCCURRED_AT:item.at});
 scopeReports.push({branch:location.slug,recovered:true,asOf:at,sales:state.sales.length,materials:operations.ingredients.length,rawMovements:operations.materialMovements.length,recipes:operations.recipes.length,customers:operations.customers.length,partialSales:!!state.salesHistoryPartial,partialMovements:!!state.movementsHistoryPartial,partialMaterialLedger:!!operations.materialLedgerPartial});
}
const report={business,branches:scopeReports,tables:Object.fromEntries([...tables].map(([name,rows])=>[name,rows.size])),limitations:['Datos posteriores al último guardado local no disponibles.','Cafetería conserva su identidad, sin snapshot operativo recuperado.','Sesiones antiguas y contraseñas desconocidas no se reactivan.','Los actores históricos sin identidad completa se conservan deshabilitados.','El historial de versiones de costeo no contiene todos los modelos antiguos.']};
await writeFile(input.replace(/\.json$/,'.recovery-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
if(process.argv.includes('--apply')){
 const [check]=(await executeSql('SELECT COUNT(*) n FROM businesses')).flatMap(r=>r.resultSet?.items||[]) as any[];if(check.n)throw new Error('La recuperación requiere una base sin negocios.');
 const columns=(await executeSql('SELECT table_name,column_name,data_type,column_id,data_length,char_length FROM user_tab_columns ORDER BY table_name,column_id')).flatMap(r=>r.resultSet?.items||[]) as (BackupColumn&{table_name:string})[];
 const order=['BUSINESSES','LOCATIONS','USERS','USER_LOCATION_ROLES','PRODUCT_CATEGORIES','PRODUCTS','ALLIANCE_POS_DOCUMENTS','ALLIANCE_POS_STOCK','ALLIANCE_RAW_STOCK','ALLIANCE_RAW_MOVEMENTS','ALLIANCE_POS_MOVEMENTS','ALLIANCE_POS_SALES','ALLIANCE_MATERIAL_ENTRIES'];
 const statements:string[]=[];
 for(const table of order){const records=[...(tables.get(table)?.values()||[])];if(!records.length)continue;const keys=new Set(records.flatMap(row=>Object.keys(row))),fields=columns.filter(c=>c.table_name===table&&keys.has(c.column_name));for(let start=0;start<records.length;start+=100)statements.push(restoreTableSql(table,fields,JSON.stringify(records.slice(start,start+100))));}
 // One transaction: a missing FK, unsupported value or overflow restores nothing.
 await executeSql('BEGIN\n'+statements.join('\n')+'\nCOMMIT;EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;END;');
 console.log('Identidades y datos recuperables restaurados en una transacción.');
}
