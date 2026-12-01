import {randomUUID} from 'node:crypto';
import {executeSql} from './ords-sql.js';
const b=randomUUID(),u=randomUUID(),locations=['cafeteria','cocteleria','gcobarf'].map(slug=>({id:randomUUID(),slug}));
await executeSql(`DECLARE
 b VARCHAR2(36):='${b}';u VARCHAR2(36):='${u}';l VARCHAR2(36);req JSON_OBJECT_T;p JSON_OBJECT_T;body JSON_OBJECT_T;r JSON_OBJECT_T;value_json JSON_OBJECT_T;stamp JSON_OBJECT_T;old_stamp JSON_OBJECT_T;wire CLOB;stored CLOB;z BLOB;job VARCHAR2(80);q NUMBER;size_value NUMBER;
 PROCEDURE verify(ok BOOLEAN,label_value VARCHAR2) IS BEGIN IF ok IS NULL OR NOT ok THEN RAISE_APPLICATION_ERROR(-20998,label_value);END IF;END;
BEGIN
 INSERT INTO businesses(id,slug,name)VALUES(b,'performance-test-'||SUBSTR(b,1,8),'Prueba de fluidez');INSERT INTO users(id,business_id,username,full_name,password_hash)VALUES(u,b,'chief','Jefe de prueba','disabled-test');
 FOR loc IN(SELECT '${locations[0].id}' id,'cafeteria' slug FROM dual UNION ALL SELECT '${locations[1].id}','cocteleria' FROM dual UNION ALL SELECT '${locations[2].id}','gcobarf' FROM dual) LOOP
  l:=loc.id;INSERT INTO locations(id,business_id,slug,name,color)VALUES(l,b,loc.slug,'Prueba','#a47a47');INSERT INTO user_location_roles VALUES(b,u,l,'BOSS');
  old_stamp:=alliance_operations.revision(u,b,l);job:=alliance_security.new_id;
  body:=JSON_OBJECT_T('{"invoiceNumber":"FV-TEST","name":"Compra de prueba","quantity":1,"unit":"u","total":73123}');body.put('id',alliance_security.new_id);
  p:=JSON_OBJECT_T();p.put('id',job);p.put('command','purchase_record');p.put('payload',body);req:=JSON_OBJECT_T();req.put('action','operations_apply');req.put('payload',p);req.put('operation_id',job);wire:=req.to_clob;
  r:=alliance_pos.dispatch(u,b,l,JSON_OBJECT_T(wire));value_json:=r.get_object('value');
  verify(value_json.has('docs') AND value_json.has('model'),'El guardado no devolvio la vista confirmada.');verify(value_json.get_string('revision')<>old_stamp.get_string('revision'),'No avanzo la revision de datos.');
  SELECT result_json,result_compressed INTO stored,z FROM alliance_pos_receipts WHERE business_id=b AND location_id=l AND id=job;stored:=alliance_receipt_storage.expand_result(stored,z);size_value:=DBMS_LOB.GETLENGTH(stored);
  verify(size_value<1500,'Se guardo una copia completa de la sucursal en el comprobante.');verify(NOT JSON_OBJECT_T(stored).get_object('value').has('model'),'El comprobante contiene una copia del modelo.');verify(DBMS_LOB.GETLENGTH(value_json.to_clob)>size_value,'La respuesta no contiene el estado actual.');
  r:=alliance_pos.dispatch(u,b,l,JSON_OBJECT_T(wire));verify(r.get_object('value').get_string('revision')=value_json.get_string('revision'),'Reintentar repitio la compra.');
  SELECT COUNT(*) INTO q FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_purchases';verify(q=1,'Se duplico la compra.');
  stamp:=alliance_operations.revision(u,b,l);verify(stamp.get_string('accessRevision')=value_json.get_string('accessRevision'),'La prueba de acceso no coincide con la vista.');
  IF loc.slug='gcobarf' THEN
    UPDATE user_location_roles SET role_code='WORKER' WHERE business_id=b AND user_id=u AND location_id=l;
    FOR perm IN(SELECT code FROM permissions)LOOP INSERT INTO user_location_permissions(business_id,user_id,location_id,permission_code,effect)VALUES(b,u,l,perm.code,'ALLOW');END LOOP;
    old_stamp:=alliance_operations.revision(u,b,l);verify(old_stamp.get_string('accessRevision')<>stamp.get_string('accessRevision'),'Cambiar el rol no invalido la vista anterior.');
    r:=alliance_pos.dispatch(u,b,l,JSON_OBJECT_T(wire));verify(INSTR(r.to_clob,'73123')=0,'El reintento entrego valores confidenciales del acceso anterior.');
  END IF;
 END LOOP;
 ROLLBACK;
EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;
END;`);
console.log('Oracle: respuestas confirmadas en una peticion; comprobantes menores a 1500 bytes, reintentos sin duplicados y cambios de acceso sin datos privados. Todas las pruebas revertidas.');
