import {randomUUID} from 'node:crypto';
import {executeSql} from './ords-sql.js';

const b=randomUUID(),boss=randomUUID(),worker=randomUUID();
const locations=['gcobarf','cafeteria','cocteleria'].map(slug=>({slug,id:randomUUID()}));
await executeSql(`DECLARE
 b VARCHAR2(36):='${b}';boss VARCHAR2(36):='${boss}';worker VARCHAR2(36):='${worker}';l VARCHAR2(36);actor VARCHAR2(36);raw_id VARCHAR2(80);p JSON_OBJECT_T;r JSON_OBJECT_T;cmd JSON_OBJECT_T;purchase JSON_OBJECT_T;raw JSON_OBJECT_T;archived JSON_OBJECT_T;ledger_total NUMBER;estimated_count NUMBER;before_movements NUMBER;n NUMBER;
 PROCEDURE verify(ok BOOLEAN,message VARCHAR2) IS BEGIN IF ok IS NULL OR NOT ok THEN RAISE_APPLICATION_ERROR(-20020,message);END IF;END;
 PROCEDURE buy(command_name VARCHAR2,payload JSON_OBJECT_T) IS BEGIN cmd:=JSON_OBJECT_T();cmd.put('id',alliance_security.new_id);cmd.put('command',command_name);cmd.put('payload',payload);r:=alliance_operations_commands.run_action(actor,b,l,'operations_apply',cmd);END;
 PROCEDURE denied(command_name VARCHAR2,payload JSON_OBJECT_T,code VARCHAR2) IS failed BOOLEAN:=FALSE;BEGIN BEGIN buy(command_name,payload);EXCEPTION WHEN OTHERS THEN IF alliance_security.error_code<>code THEN RAISE;END IF;failed:=TRUE;END;verify(failed,'Se permitio indebidamente '||command_name||' '||code);END;
BEGIN
 INSERT INTO businesses(id,slug,name)VALUES(b,'purchase-test-'||SUBSTR(b,1,8),'Prueba compras transaccional');
 INSERT INTO users(id,business_id,username,full_name,password_hash)VALUES(boss,b,'boss','Jefe de prueba','disabled-test');
 INSERT INTO users(id,business_id,username,full_name,password_hash)VALUES(worker,b,'worker','Trabajador de prueba','disabled-test');
 ${locations.map(x=>`INSERT INTO locations(id,business_id,slug,name,color)VALUES('${x.id}',b,'${x.slug}','Prueba ${x.slug}','#a47a47');INSERT INTO user_location_roles VALUES(b,boss,'${x.id}','OWNER');INSERT INTO user_location_roles VALUES(b,worker,'${x.id}','WORKER');INSERT INTO user_location_permissions VALUES(b,worker,'${x.id}','supplies.write','ALLOW');`).join('\n')}
 FOR loc IN(SELECT id,slug FROM locations WHERE business_id=b)LOOP
  l:=loc.id;actor:=worker;
  p:=JSON_OBJECT_T('{"id":"first","name":"Cafe de prueba","invoiceNumber":"FV-1","quantity":1000,"unit":"g","total":10000}');buy('purchase_record',p);
  purchase:=alliance_operations.get_row(b,l,'purchases','first');raw_id:=purchase.get_object('stockReceipt').get_string('ingredientId');raw:=alliance_operations.raw_item(b,l,raw_id);
  verify(raw.get_number('quantity')=1000 AND raw.get_number('unitCost')=10,'Compra no abastecio macro');verify(purchase.get_string('createdAt') IS NOT NULL,'Compra sin fecha de registro');
  p:=JSON_OBJECT_T('{"id":"first","revision":1}');denied('purchase_delete',p,'CHIEF_ONLY');
  p:=JSON_OBJECT_T('{"id":"first","revision":1,"name":"Cafe de prueba","invoiceNumber":"FV-OTRA","quantity":1000,"unit":"g","total":10000}');denied('purchase_update',p,'CHIEF_ONLY');
  actor:=boss;p:=JSON_OBJECT_T('{"id":"second","name":"  CAFE DE PRUEBA  ","invoiceNumber":"FV-2","quantity":1,"unit":"kg","total":20000}');buy('purchase_record',p);
  purchase:=alliance_operations.get_row(b,l,'purchases','second');verify(purchase.get_object('stockReceipt').get_string('ingredientId')=raw_id,'Nombre/unidad compatibles duplicaron insumo');
  raw:=alliance_operations.raw_item(b,l,raw_id);verify(raw.get_number('quantity')=2000 AND raw.get_number('unitCost')=15,'Costo promedio incorrecto');
  IF loc.slug IN('cafeteria','cocteleria') THEN SELECT SUM(total_cost),SUM(estimated) INTO ledger_total,estimated_count FROM alliance_material_entries WHERE business_id=b AND location_id=l AND ingredient_id=raw_id;verify(ledger_total=30000 AND estimated_count=0,'Compras no conservaron costos exactos en estadisticas');END IF;
  p.put('revision',1);p.put('quantity',2);p.put('total',40000);p.put('ingredientId',raw_id);buy('purchase_update',p);raw:=alliance_operations.raw_item(b,l,raw_id);verify(raw.get_number('quantity')=3000,'Editar duplico ingreso de inventario');
  p:=JSON_OBJECT_T('{"id":"second","revision":2}');buy('purchase_delete',p);raw:=alliance_operations.raw_item(b,l,raw_id);verify(raw.get_number('quantity')=1000 AND ABS(raw.get_number('unitCost')-10)<.000001,'Eliminar no revirtio la compra exacta');
  archived:=JSON_OBJECT_T('{"archived":true}');alliance_operations.put_row(boss,b,l,'archivedingredients',raw_id,archived);SELECT COUNT(*) INTO before_movements FROM alliance_raw_movements WHERE business_id=b AND location_id=l;
  p:=JSON_OBJECT_T('{"id":"first","revision":1,"name":"Cafe de prueba","invoiceNumber":"FV-CORREGIDA","quantity":1000,"unit":"g","total":10000}');buy('purchase_update',p);
  raw:=alliance_operations.raw_item(b,l,raw_id);verify(raw.get_boolean('archived') AND raw.get_number('quantity')=1000,'Corregir factura reactivo retirado');SELECT COUNT(*) INTO n FROM alliance_raw_movements WHERE business_id=b AND location_id=l;verify(n=before_movements,'Corregir factura movio existencias');
  p.put('revision',2);p.put('quantity',2000);p.put('total',20000);denied('purchase_update',p,'MATERIALS_MISSING');
  UPDATE alliance_raw_stock SET quantity=500 WHERE business_id=b AND location_id=l AND id=raw_id;p:=JSON_OBJECT_T('{"id":"first","revision":2}');denied('purchase_delete',p,'PURCHASE_STOCK_USED');
  UPDATE alliance_raw_stock SET quantity=1000 WHERE business_id=b AND location_id=l AND id=raw_id;buy('purchase_delete',p);raw:=alliance_operations.raw_item(b,l,raw_id);verify(raw.get_boolean('archived') AND raw.get_number('quantity')=0,'Eliminar reactivo el insumo retirado');
  p:=JSON_OBJECT_T('{"id":"third","name":"Cafe de prueba","invoiceNumber":"FV-3","quantity":500,"unit":"g","total":5000}');buy('purchase_record',p);purchase:=alliance_operations.get_row(b,l,'purchases','third');verify(purchase.get_object('stockReceipt').get_string('ingredientId')<>raw_id,'Compra nueva reactivo retirado');
  p:=JSON_OBJECT_T('{"id":"legacy","kind":"simple","name":"Compra historica","quantityText":"una caja","total":1000,"revision":1}');alliance_operations.put_row(boss,b,l,'purchases','legacy',p);SELECT COUNT(*) INTO before_movements FROM alliance_raw_movements WHERE business_id=b AND location_id=l;
  p:=JSON_OBJECT_T('{"id":"legacy","revision":1,"name":"Compra historica","invoiceNumber":"FV-HISTORICA","quantityText":"dos cajas","total":2000}');buy('purchase_update',p);purchase:=alliance_operations.get_row(b,l,'purchases','legacy');verify(NOT purchase.has('stockReceipt'),'Historia genero recepcion retrospectiva');SELECT COUNT(*) INTO n FROM alliance_raw_movements WHERE business_id=b AND location_id=l;verify(n=before_movements,'Editar historia duplico inventario');
 END LOOP;
 ROLLBACK;
EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;END;`);
console.log('Oracle: compras de GCoBarF, cafetería y coctelería abastecen macro con conversión, costo exacto, permisos, correcciones, protección del consumo y retirados conservados. Todos los datos de prueba revertidos.');
