import {executeSql} from './ords-sql.js';

// Exercise each current GCoBarF sheet, even with a missing historical stock
// link, inside one transaction that is always rolled back.
await executeSql(`DECLARE
 b VARCHAR2(36);l VARCHAR2(36);u VARCHAR2(36);saved JSON_OBJECT_T;m JSON_OBJECT_T;recipes JSON_ARRAY_T;ingredients JSON_ARRAY_T;item JSON_OBJECT_T;p JSON_OBJECT_T;r JSON_OBJECT_T;envelope JSON_OBJECT_T;
 q NUMBER;after_q NUMBER;batch_count NUMBER;after_batch NUMBER;rev VARCHAR2(80);before_revision VARCHAR2(80);
BEGIN
 SELECT business_id,id INTO b,l FROM locations WHERE slug='gcobarf' AND active=1;
 SELECT MIN(r.user_id) INTO u FROM user_location_roles r JOIN users v ON v.business_id=r.business_id AND v.id=r.user_id AND v.active=1 WHERE r.business_id=b AND (r.role_code='OWNER' OR r.role_code='BOSS' AND r.location_id=l);
 saved:=alliance_pos_store.document(b,l,'costing','primary');m:=saved.get_object('model');recipes:=m.get_array('recipes');ingredients:=m.get_array('ingredients');
 SELECT NVL(SUM(quantity),0) INTO q FROM alliance_raw_stock WHERE business_id=b AND location_id=l;
 SELECT COUNT(*) INTO batch_count FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_productions';
 before_revision:=alliance_pos_store.report_revision(b,l);
 FOR i IN 0..ingredients.get_size-1 LOOP item:=TREAT(ingredients.get(i) AS JSON_OBJECT_T);item.remove('stockId');ingredients.put(i,item,TRUE);END LOOP;m.put('ingredients',ingredients);saved.put('model',m);alliance_pos_store.put_document(b,l,'costing','primary',saved);
 FOR i IN 0..recipes.get_size-1 LOOP
   item:=TREAT(recipes.get(i) AS JSON_OBJECT_T);p:=JSON_OBJECT_T();p.put('recipeId',item.get_string('id'));p.put('revision',saved.get_number('revision'));
   envelope:=JSON_OBJECT_T();envelope.put('action','costing_recipe_delete');envelope.put('payload',p);envelope.put('operation_id',alliance_security.new_id);
   r:=alliance_pos.dispatch(u,b,l,envelope);r:=alliance_pos.dispatch(u,b,l,envelope);saved:=alliance_pos_store.document(b,l,'costing','primary');
 END LOOP;
 IF saved.get_object('model').get_array('recipes').get_size<>0 THEN RAISE_APPLICATION_ERROR(-20001,'No se eliminaron las hojas.');END IF;
 SELECT NVL(SUM(quantity),0) INTO after_q FROM alliance_raw_stock WHERE business_id=b AND location_id=l;
 SELECT COUNT(*) INTO after_batch FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_productions';
 IF q<>after_q OR batch_count<>after_batch THEN RAISE_APPLICATION_ERROR(-20002,'Eliminar altero inventario o producciones historicas.');END IF;
 envelope:=JSON_OBJECT_T('{"action":"operations_revision","payload":{}}');r:=alliance_pos.dispatch(u,b,l,envelope);rev:=r.get_object('value').get_string('revision');
 IF recipes.get_size>0 AND rev=before_revision THEN RAISE_APPLICATION_ERROR(-20003,'No se publico la revision compartida.');END IF;
 ROLLBACK;
EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;
END;`);
console.log('Oracle: eliminacion de todas las hojas actuales con vinculos ausentes, historial conservado y revision compartida verificados. Prueba revertida.');

const rows=(await executeSql("SELECT l.slug,COUNT(d.id) purchases FROM locations l LEFT JOIN alliance_pos_documents d ON d.business_id=l.business_id AND d.location_id=l.id AND d.entity='op_purchases' WHERE l.slug IN('gcobarf','cafeteria','cocteleria') GROUP BY l.slug ORDER BY l.slug")).flatMap(x=>x.resultSet?.items||[]);
console.log('Compras actualmente confirmadas en Oracle:',JSON.stringify(rows));
