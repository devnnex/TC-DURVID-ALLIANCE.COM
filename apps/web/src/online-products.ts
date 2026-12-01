import {operationSchema,productInput,DomainError,type Ack,type Operation,type ProductInput} from '../../../packages/shared/domain';
import type {LocalDatabase} from '../../../packages/sync/local';
// Persist only an in-flight identifier. The catalog changes after Oracle confirms it.
export async function saveOnlineProduct(db:LocalDatabase,input:ProductInput,id:string=crypto.randomUUID(),send:(operations:Operation[])=>Promise<Ack[]>){
 if(typeof navigator!=='undefined'&&navigator.onLine===false)throw new DomainError('ONLINE_REQUIRED','Recupera la conexión para guardar el producto.');
 const payload=productInput.parse(input),device_id=await db.deviceId();
 const work=async()=>{
  if((await db.queue.where('entity_id').equals(id).toArray()).some(q=>q.status!=='SYNCED'&&!q.resolution))throw new DomainError('SYNC_CONFLICT','Confirma el cambio pendiente de este producto antes de editarlo.');
  const current=await db.central.get(id),operation_id=crypto.randomUUID();
  const op=operationSchema.parse({operation_id,idempotency_key:operation_id,device_id,business_id:db.scope.business_id,location_id:db.scope.location_id,entity_type:'PRODUCT',entity_id:id,operation_type:'PRODUCT_UPSERT',payload,base_version:current?.version||0,client_created_at:new Date().toISOString()});
  await db.transaction('rw',[db.events,db.queue],async()=>{await db.events.add(op);await db.queue.add({operation_id,entity_id:id,status:'SYNCING',retry_count:0,next_attempt:0,lease_until:Date.now()+60000});});
  try{const acks=await send([op]);if(acks.length!==1||acks[0].operation_id!==operation_id||!['SYNCED','CONFLICT','REQUIRES_REVIEW'].includes(acks[0].status))throw new Error('No se recibió una confirmación válida. Conservamos el identificador para verificarlo.');const ack=acks[0];if(ack.status==='SYNCED'&&(!ack.product||ack.product.id!==id||ack.product.business_id!==db.scope.business_id))throw new Error('La confirmación no corresponde a este producto.');await db.acknowledge(ack);if(ack.status!=='SYNCED')throw new Error(ack.message||'Revisa el cambio con los datos actuales del servidor.');return ack.product!;}
  catch(error){await db.release([operation_id],error instanceof Error?error.message:'No se pudo confirmar.');throw error;}
 };
 return typeof navigator!=='undefined'&&navigator.locks?navigator.locks.request(db.name,work):work();
}
