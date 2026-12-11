import {randomUUID} from 'node:crypto';
import {executeSql} from './ords-sql.js';
const b=randomUUID(),boss=randomUUID(),worker=randomUUID();
await executeSql(`DECLARE
 b VARCHAR2(36):='${b}';boss VARCHAR2(36):='${boss}';worker VARCHAR2(36):='${worker}';l VARCHAR2(36);other_l VARCHAR2(36);job VARCHAR2(36);n NUMBER;raw JSON_OBJECT_T;p JSON_OBJECT_T;cmd JSON_OBJECT_T;req JSON_OBJECT_T;r JSON_OBJECT_T;settings JSON_OBJECT_T;wire CLOB;failed BOOLEAN;
 PROCEDURE verify(ok BOOLEAN,label_value VARCHAR2) IS BEGIN IF ok IS NULL OR NOT ok THEN RAISE_APPLICATION_ERROR(-20998,label_value);END IF;END;
 PROCEDURE denied(actor VARCHAR2,payload JSON_OBJECT_T,error_value VARCHAR2) IS failed BOOLEAN:=FALSE;BEGIN BEGIN r:=alliance_materials.run_action(actor,b,l,'materials_history_clear',payload,alliance_security.new_id);EXCEPTION WHEN OTHERS THEN IF alliance_security.error_code<>error_value THEN RAISE;END IF;failed:=TRUE;END;verify(failed,'Permiso o confirmacion incorrectos');END;
BEGIN
 INSERT INTO businesses(id,slug,name)VALUES(b,'history-test-'||SUBSTR(b,1,8),'Prueba historial');
 INSERT INTO users(id,business_id,username,full_name,password_hash)VALUES(boss,b,'chief','Jefe de prueba','disabled-test');
 INSERT INTO users(id,business_id,username,full_name,password_hash)VALUES(worker,b,'worker','Trabajador de prueba','disabled-test');
 FOR loc IN(SELECT 'gcobarf' slug FROM dual UNION ALL SELECT 'cafeteria' FROM dual UNION ALL SELECT 'cocteleria' FROM dual)LOOP
  l:=alliance_security.new_id;INSERT INTO locations(id,business_id,slug,name,color)VALUES(l,b,loc.slug,'Prueba '||loc.slug,'#a47a47');
  INSERT INTO user_location_roles VALUES(b,boss,l,'OWNER');INSERT INTO user_location_roles VALUES(b,worker,l,'WORKER');INSERT INTO user_location_permissions VALUES(b,worker,l,'inventory.write','ALLOW');
  INSERT INTO alliance_raw_stock(business_id,location_id,id,name,unit_id,quantity,unit_cost,stock_stage)VALUES(b,l,'raw','Pollo','g',950,12,'raw');
  INSERT INTO alliance_raw_movements(business_id,location_id,id,ingredient_id,actor_user_id,delta,stock_before,stock_after,unit_cost,kind)VALUES(b,l,'old-move','raw',boss,950,0,950,12,'in');
  p:=JSON_OBJECT_T('{"ingredientId":"raw","name":"Pollo","unit":"g","action":"in","before":{"quantity":0},"after":{"quantity":950}}');alliance_operations.put_row(boss,b,l,'materialHistory','old',p);
  p:=JSON_OBJECT_T('{"confirmation":"ELIMINAR HISTORIAL"}');
  IF loc.slug<>'gcobarf' THEN denied(boss,p,'FORBIDDEN');SELECT COUNT(*) INTO n FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_materialhistory';verify(n=1,'Cambio historial de otro negocio');
  ELSE
   denied(worker,p,'FORBIDDEN');denied(boss,JSON_OBJECT_T('{"confirmation":"no"}'),'INVALID_INPUT');
   other_l:=alliance_security.new_id;INSERT INTO locations(id,business_id,slug,name,color)VALUES(other_l,b,'scope-test','Otra sede','#a47a47');r:=JSON_OBJECT_T('{"name":"Historial de otra sede"}');alliance_operations.put_row(boss,b,other_l,'materialHistory','other',r);
   settings:=JSON_OBJECT_T('{"preservedSetting":true}');alliance_operations.put_row(boss,b,l,'settings','primary',settings);
   job:=alliance_security.new_id;cmd:=JSON_OBJECT_T();cmd.put('id',job);cmd.put('command','materials_history_clear');cmd.put('payload',p);req:=JSON_OBJECT_T();req.put('action','operations_apply');req.put('payload',cmd);req.put('operation_id',job);wire:=req.to_clob;r:=alliance_pos.dispatch(boss,b,l,JSON_OBJECT_T(wire));
   SELECT COUNT(*) INTO n FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_materialhistory';verify(n=0,'No elimino historial');
   raw:=alliance_operations.raw_item(b,l,'raw');verify(raw.get_number('quantity')=950 AND raw.get_number('unitCost')=12,'Alteracion de stock o costos');
   SELECT COUNT(*) INTO n FROM alliance_raw_movements WHERE business_id=b AND location_id=l;verify(n=1,'Perdida del movimiento contable');
   SELECT COUNT(*) INTO n FROM alliance_pos_documents WHERE business_id=b AND location_id=other_l AND entity='op_materialhistory';verify(n=1,'Cambio otra sede');
   settings:=alliance_operations.get_row(b,l,'settings','primary');verify(settings.has('materialHistoryClearedAt') AND settings.get_boolean('preservedSetting'),'Perdida de configuracion');
   SELECT COUNT(*) INTO n FROM administration_audit WHERE business_id=b AND action='MATERIALS_HISTORY_CLEAR';verify(n=1,'Falta auditoria del borrado');
   p:=JSON_OBJECT_T('{"name":"Nuevo movimiento"}');alliance_operations.put_row(boss,b,l,'materialHistory','new',p);r:=alliance_pos.dispatch(boss,b,l,JSON_OBJECT_T(wire));
   SELECT COUNT(*) INTO n FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_materialhistory';verify(n=1,'Un reintento elimino movimientos nuevos');
   SELECT COUNT(*) INTO n FROM administration_audit WHERE business_id=b AND action='MATERIALS_HISTORY_CLEAR';verify(n=1,'Auditoria duplicada por reintento');
  END IF;
 END LOOP;
 ROLLBACK;
EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;END;`);
console.log('Oracle: historial, permisos, aislamiento por sede, stock, costos, trazabilidad y reintentos verificados. Datos de prueba revertidos.');
