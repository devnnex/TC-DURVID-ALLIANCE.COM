-- GCoBarF uses its normal macro. Preserve total material value and finished
-- batches; only current recipe/preparation links change. Retired items stay retired.
DECLARE
 pairs JSON_OBJECT_T;doc JSON_OBJECT_T;marker JSON_OBJECT_T;value_json CLOB;quantity_value NUMBER;cost_value NUMBER;source_id VARCHAR2(80);shadow_id VARCHAR2(80);previous_revision NUMBER;before_value NUMBER;after_value NUMBER;
 FUNCTION remap(e JSON_ELEMENT_T) RETURN JSON_ELEMENT_T IS o JSON_OBJECT_T;a JSON_ARRAY_T;keys_value JSON_KEY_LIST;k VARCHAR2(100);v VARCHAR2(80);
 BEGIN
  IF e IS NULL THEN RETURN e;END IF;
  IF e.is_object THEN o:=TREAT(e AS JSON_OBJECT_T);keys_value:=o.get_keys;
   FOR j IN 1..keys_value.COUNT LOOP k:=keys_value(j);
    IF k IN('stockId','ingredientId') AND o.get(k).is_string THEN v:=o.get_string(k);IF pairs.has(v) THEN o.put(k,pairs.get_string(v));END IF;
    ELSE o.put(k,remap(o.get(k)));END IF;
   END LOOP;RETURN o;
  ELSIF e.is_array THEN a:=TREAT(e AS JSON_ARRAY_T);FOR j IN 0..a.get_size-1 LOOP a.put(j,remap(a.get(j)),TRUE);END LOOP;RETURN a;
  END IF;RETURN e;
 END;
BEGIN
 FOR scope IN(SELECT business_id,id FROM locations WHERE slug='gcobarf') LOOP
  alliance_pos_store.lock_scope(scope.business_id,scope.id);
  IF alliance_pos_store.document(scope.business_id,scope.id,'op_migrations','gcobarf-raw-v1') IS NOT NULL THEN CONTINUE;END IF;
  SELECT NVL(SUM(quantity*unit_cost),0) INTO before_value FROM alliance_raw_stock WHERE business_id=scope.business_id AND location_id=scope.id;
  pairs:=JSON_OBJECT_T();
  FOR x IN(SELECT s.id,s.source_id,s.quantity,s.unit_cost,s.unit_id,r.unit_id raw_unit FROM alliance_raw_stock s JOIN alliance_raw_stock r ON r.business_id=s.business_id AND r.location_id=s.location_id AND r.id=s.source_id WHERE s.business_id=scope.business_id AND s.location_id=scope.id AND s.stock_stage='seasoned' AND r.stock_stage='raw' AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents d WHERE d.business_id=s.business_id AND d.location_id=s.location_id AND d.entity='op_archivedingredients' AND d.id IN(s.id,r.id))) LOOP
   source_id:=x.source_id;shadow_id:=x.id;pairs.put(shadow_id,source_id);
   IF x.quantity>0 THEN
    quantity_value:=alliance_operations.convert_quantity(x.quantity,x.unit_id,x.raw_unit);cost_value:=x.quantity*x.unit_cost;
    UPDATE alliance_raw_stock SET unit_cost=(quantity*unit_cost+cost_value)/(quantity+quantity_value),quantity=quantity+quantity_value,version=version+1 WHERE business_id=scope.business_id AND location_id=scope.id AND id=source_id;
    UPDATE alliance_raw_stock SET quantity=0,version=version+1 WHERE business_id=scope.business_id AND location_id=scope.id AND id=shadow_id;
   END IF;
  END LOOP;
  FOR x IN(SELECT entity,id,data_json FROM alliance_pos_documents WHERE business_id=scope.business_id AND location_id=scope.id AND (entity='op_recipes' OR entity='costing' AND id='primary' OR entity='op_preparations' AND JSON_VALUE(data_json,'$.status')='active')) LOOP
   doc:=TREAT(remap(JSON_OBJECT_T(x.data_json)) AS JSON_OBJECT_T);value_json:=doc.to_clob;
   IF DBMS_LOB.COMPARE(value_json,x.data_json)<>0 THEN
    IF x.entity='costing' THEN previous_revision:=doc.get_number('revision');IF alliance_pos_store.document(scope.business_id,scope.id,'costing_history',TO_CHAR(previous_revision)) IS NULL THEN alliance_pos_store.put_document(scope.business_id,scope.id,'costing_history',TO_CHAR(previous_revision),JSON_OBJECT_T(x.data_json));END IF;doc.put('revision',previous_revision+1);doc.put('updatedAt',alliance_pos_store.stamp);END IF;
    alliance_pos_store.put_document(scope.business_id,scope.id,x.entity,x.id,doc);
   END IF;
  END LOOP;
  SELECT NVL(SUM(quantity*unit_cost),0) INTO after_value FROM alliance_raw_stock WHERE business_id=scope.business_id AND location_id=scope.id;
  IF ABS(after_value-before_value)>GREATEST(0.01,ABS(before_value)*0.00000001) THEN RAISE_APPLICATION_ERROR(-20002,'La reorganizacion debe conservar el valor total de insumos.');END IF;
  marker:=JSON_OBJECT_T();marker.put('completedAt',alliance_pos_store.stamp);marker.put('mapping',pairs);alliance_pos_store.put_document(scope.business_id,scope.id,'op_migrations','gcobarf-raw-v1',marker);
 END LOOP;
END;
/
