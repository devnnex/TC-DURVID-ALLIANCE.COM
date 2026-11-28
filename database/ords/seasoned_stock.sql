CREATE OR REPLACE PACKAGE BODY alliance_seasoned AS
  FUNCTION enabled(b VARCHAR2,l VARCHAR2) RETURN BOOLEAN IS n NUMBER;BEGIN
    SELECT COUNT(*) INTO n FROM locations WHERE business_id=b AND id=l AND slug IN('cafeteria','cocteleria','gcobarf');RETURN n=1;
  END;
  FUNCTION prepared_id(raw_id VARCHAR2) RETURN VARCHAR2 DETERMINISTIC IS h NUMBER:=0;BEGIN
    FOR i IN 1..LENGTH(raw_id) LOOP h:=MOD(h*31+ASCII(SUBSTR(raw_id,i,1)),4294967296);END LOOP;
    RETURN 'ali_'||SUBSTR(raw_id,1,60)||'_'||TO_CHAR(h,'FM9999999990');
  END;
  FUNCTION ensure_pair(b VARCHAR2,l VARCHAR2,raw_id VARCHAR2) RETURN VARCHAR2 IS
    source_row alliance_raw_stock%ROWTYPE;target VARCHAR2(80);n NUMBER;
  BEGIN
    SELECT * INTO source_row FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND id=raw_id;
    IF source_row.stock_stage='seasoned' OR NOT enabled(b,l) THEN RETURN raw_id;END IF;target:=prepared_id(raw_id);
    SELECT COUNT(*) INTO n FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND id=target AND (stock_stage<>'seasoned' OR NVL(source_id,'-')<>raw_id);
    IF n>0 THEN alliance_security.fail(409,'VERSION_CONFLICT','El vínculo del insumo aliñado necesita revisión.');END IF;
    MERGE INTO alliance_raw_stock t USING(SELECT target id FROM dual)s ON(t.business_id=b AND t.location_id=l AND t.id=s.id)
    WHEN MATCHED THEN UPDATE SET name=source_row.name
    WHEN NOT MATCHED THEN INSERT(business_id,location_id,id,name,unit_id,quantity,unit_cost,min_stock,stock_stage,source_id)VALUES(b,l,target,source_row.name,source_row.unit_id,0,source_row.unit_cost,0,'seasoned',raw_id);
    RETURN target;
  END;
  PROCEDURE transfer_stock(u VARCHAR2,b VARCHAR2,l VARCHAR2,p JSON_OBJECT_T,job VARCHAR2) IS
    raw_id VARCHAR2(80);target_id VARCHAR2(80);from_id VARCHAR2(80);to_id VARCHAR2(80);direction_value VARCHAR2(20);reason VARCHAR2(80);q NUMBER;held NUMBER;value NUMBER;raw JSON_OBJECT_T;target JSON_OBJECT_T;from_row JSON_OBJECT_T;to_row JSON_OBJECT_T;history JSON_OBJECT_T:=JSON_OBJECT_T();slug_value VARCHAR2(80);
  BEGIN
    IF NOT enabled(b,l) THEN alliance_security.fail(400,'INVALID_INPUT','Insumos aliñados no disponibles en esta sucursal.');END IF;
    alliance_security.require_location(u,b,l,'inventory.write');SELECT slug INTO slug_value FROM locations WHERE business_id=b AND id=l;
    IF slug_value='gcobarf' AND NOT alliance_security.location_owner(u,b,l) THEN alliance_security.fail(403,'FORBIDDEN','Solo el jefe puede modificar los insumos de GCOBARF.');END IF;
    alliance_security.keys_only(p,'ingredientId,direction,quantity,unit,expectedRawRevision,expectedPreparedRevision');
    raw_id:=alliance_security.text_value(p,'ingredientId',80);raw:=alliance_operations.raw_item(b,l,raw_id);
    IF raw.get_string('stage')<>'raw' OR raw.get_boolean('archived') THEN alliance_security.fail(409,'MATERIALS_MISSING','Insumo no disponible en la macro.');END IF;
    target_id:=ensure_pair(b,l,raw_id);target:=alliance_operations.raw_item(b,l,target_id);
    IF target.get_boolean('archived') THEN alliance_security.fail(409,'MATERIALS_MISSING','Insumo aliñado no disponible.');END IF;
    IF alliance_operations.numeric_value(p,'expectedRawRevision')<>raw.get_number('revision') OR alliance_operations.numeric_value(p,'expectedPreparedRevision')<>target.get_number('revision') THEN alliance_security.fail(409,'VERSION_CONFLICT','Las existencias cambiaron. Actualiza antes de trasladar.');END IF;
    direction_value:=p.get_string('direction');IF direction_value IS NULL OR direction_value NOT IN('prepare','return') THEN alliance_security.fail(400,'INVALID_INPUT','Elige traer a aliñados o devolver a la macro.');END IF;
    q:=ROUND(alliance_operations.convert_quantity(alliance_operations.numeric_value(p,'quantity',0.00000001),p.get_string('unit'),raw.get_string('unit')),8);
    IF q<0.00000001 THEN alliance_security.fail(400,'INVALID_INPUT','La cantidad a trasladar es demasiado pequeña.');END IF;
    IF direction_value='prepare' THEN from_row:=raw;to_row:=target;reason:='Traslado a insumos aliñados';ELSE from_row:=target;to_row:=raw;reason:='Devolución a macro de insumos';END IF;
    from_id:=from_row.get_string('id');to_id:=to_row.get_string('id');held:=alliance_materials.held_quantity(b,l,from_id);
    IF q>from_row.get_number('quantity')-held+0.00000001 THEN alliance_security.fail(409,'MATERIALS_INSUFFICIENT','No alcanza '||raw.get_string('name')||' para trasladar. Revisa el saldo disponible.');END IF;
    value:=q*from_row.get_number('unitCost');
    UPDATE alliance_raw_stock SET unit_cost=(quantity*unit_cost+value)/(quantity+q) WHERE business_id=b AND location_id=l AND id=to_id;
    alliance_operations.raw_move(u,b,l,alliance_security.hash_text(job||':out'),from_id,-q,'season_out',reason);
    alliance_operations.raw_move(u,b,l,alliance_security.hash_text(job||':in'),to_id,q,'season_in',reason);
    history.put('ingredientId',raw_id);history.put('name',raw.get_string('name'));history.put('unit',raw.get_string('unit'));history.put('action',CASE WHEN direction_value='prepare' THEN 'season' ELSE 'unseason' END);history.put('quantity',q);history.put('totalCost',value);history.put('reference',reason);history.put('before',from_row);history.put('after',alliance_operations.raw_item(b,l,from_id));alliance_operations.put_row(u,b,l,'materialHistory',job,history);
  END;
  PROCEDURE upgrade_scope(b VARCHAR2,l VARCHAR2) IS
    row_json JSON_OBJECT_T;parts JSON_ARRAY_T;part JSON_OBJECT_T;maps JSON_ARRAY_T;mapping JSON_OBJECT_T;source_id VARCHAR2(80);target VARCHAR2(80);marker JSON_OBJECT_T:=JSON_OBJECT_T();
  BEGIN
    IF NOT enabled(b,l) THEN RETURN;END IF;alliance_pos_store.lock_scope(b,l);
    IF alliance_pos_store.document(b,l,'op_seasonedmigration','primary') IS NOT NULL THEN RETURN;END IF;
    FOR x IN(SELECT id FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND stock_stage='raw' AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents d WHERE d.business_id=b AND d.location_id=l AND d.entity='op_archivedingredients' AND d.id=alliance_raw_stock.id)) LOOP target:=ensure_pair(b,l,x.id);END LOOP;
    -- Historical productions, preparations and invoices retain their original references and costs.
    FOR x IN(SELECT id,data_json FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_recipes' AND JSON_VALUE(data_json,'$.managed')='true') LOOP
      row_json:=JSON_OBJECT_T(x.data_json);parts:=row_json.get_array('lines');maps:=row_json.get_array('mappings');
      FOR i IN 0..parts.get_size-1 LOOP part:=TREAT(parts.get(i) AS JSON_OBJECT_T);target:=ensure_pair(b,l,part.get_string('ingredientId'));part.put('ingredientId',target);parts.put(i,part,TRUE);END LOOP;row_json.put('lines',parts);
      IF maps IS NOT NULL THEN FOR i IN 0..maps.get_size-1 LOOP mapping:=TREAT(maps.get(i) AS JSON_OBJECT_T);target:=ensure_pair(b,l,mapping.get_string('stockId'));mapping.put('stockId',target);maps.put(i,mapping,TRUE);END LOOP;row_json.put('mappings',maps);END IF;
      alliance_pos_store.put_document(b,l,'op_recipes',x.id,row_json);
    END LOOP;
    -- Active consumptions have already left the physical stock. Their prepared
    -- ingredients return to the seasoned balance if the account is cancelled.
    FOR x IN(SELECT id,data_json FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_preparations' AND JSON_VALUE(data_json,'$.status')='active') LOOP
      row_json:=JSON_OBJECT_T(x.data_json);parts:=row_json.get_array('parts');
      FOR i IN 0..parts.get_size-1 LOOP part:=TREAT(parts.get(i) AS JSON_OBJECT_T);target:=ensure_pair(b,l,part.get_string('ingredientId'));part.put('ingredientId',target);parts.put(i,part,TRUE);END LOOP;
      row_json.put('parts',parts);alliance_pos_store.put_document(b,l,'op_preparations',x.id,row_json);
    END LOOP;
    marker.put('version',1);marker.put('at',alliance_pos_store.stamp);alliance_pos_store.put_document(b,l,'op_seasonedmigration','primary',marker);
  END;
END;
/
