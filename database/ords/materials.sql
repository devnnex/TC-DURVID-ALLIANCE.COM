CREATE OR REPLACE PACKAGE BODY alliance_materials AS
  PROCEDURE guard_open(b VARCHAR2,l VARCHAR2,exclude_session VARCHAR2 DEFAULT NULL) IS
  BEGIN
    FOR x IN(
      SELECT p.ingredient_id,MAX(NVL(rs.name,p.ingredient_id)) name,MAX(NVL(rs.quantity,0)) available,SUM(p.quantity*JSON_VALUE(d.data_json,'$.quantity' RETURNING NUMBER)) needed
      FROM alliance_pos_documents d JOIN alliance_pos_documents s ON s.business_id=d.business_id AND s.location_id=d.location_id AND s.entity='table_sessions' AND s.id=JSON_VALUE(d.data_json,'$.session_id')
      JOIN alliance_pos_documents r ON r.business_id=d.business_id AND r.location_id=d.location_id AND r.entity='op_recipes' AND r.id=JSON_VALUE(d.data_json,'$.menu_item_id')
      CROSS APPLY JSON_TABLE(r.data_json,'$.lines[*]' COLUMNS(ingredient_id VARCHAR2(80) PATH '$.ingredientId',quantity NUMBER PATH '$.quantity')) p
      LEFT JOIN alliance_raw_stock rs ON rs.business_id=b AND rs.location_id=l AND rs.id=p.ingredient_id
      WHERE d.business_id=b AND d.location_id=l AND d.entity='session_items' AND NVL(JSON_VALUE(d.data_json,'$.status'),'confirmed')<>'cancelled' AND JSON_VALUE(s.data_json,'$.status')='open' AND JSON_VALUE(r.data_json,'$.managed')='true' AND NOT EXISTS(SELECT 1 FROM locations loc JOIN alliance_pos_documents batch ON batch.business_id=loc.business_id AND batch.location_id=loc.id AND batch.entity='op_productions' AND JSON_VALUE(batch.data_json,'$.productId')=r.id AND JSON_VALUE(batch.data_json,'$.output' RETURNING NUMBER)>0 WHERE loc.business_id=b AND loc.id=l AND loc.slug='gcobarf') AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents prep WHERE prep.business_id=b AND prep.location_id=l AND prep.entity='op_preparations' AND prep.id=d.id AND JSON_VALUE(prep.data_json,'$.status')='active') AND (exclude_session IS NULL OR s.id<>exclude_session)
      GROUP BY p.ingredient_id HAVING SUM(p.quantity*JSON_VALUE(d.data_json,'$.quantity' RETURNING NUMBER))>MAX(NVL(rs.quantity,0))+0.00000001
    ) LOOP alliance_security.fail(409,'MATERIALS_INSUFFICIENT','No alcanza '||x.name||'. Faltan insumos aliñados para preparación. Traslada existencias desde la macro.');END LOOP;
  END;
  FUNCTION held_quantity(b VARCHAR2,l VARCHAR2,raw_id VARCHAR2) RETURN NUMBER IS held NUMBER;
  BEGIN
    SELECT NVL(SUM(p.quantity*JSON_VALUE(d.data_json,'$.quantity' RETURNING NUMBER)),0) INTO held
    FROM alliance_pos_documents d JOIN alliance_pos_documents s ON s.business_id=d.business_id AND s.location_id=d.location_id AND s.entity='table_sessions' AND s.id=JSON_VALUE(d.data_json,'$.session_id')
    JOIN alliance_pos_documents r ON r.business_id=d.business_id AND r.location_id=d.location_id AND r.entity='op_recipes' AND r.id=JSON_VALUE(d.data_json,'$.menu_item_id')
    CROSS APPLY JSON_TABLE(r.data_json,'$.lines[*]' COLUMNS(ingredient_id VARCHAR2(80) PATH '$.ingredientId',quantity NUMBER PATH '$.quantity')) p
    WHERE d.business_id=b AND d.location_id=l AND d.entity='session_items' AND NVL(JSON_VALUE(d.data_json,'$.status'),'confirmed')<>'cancelled' AND JSON_VALUE(s.data_json,'$.status')='open' AND JSON_VALUE(r.data_json,'$.managed')='true' AND NOT EXISTS(SELECT 1 FROM locations loc JOIN alliance_pos_documents batch ON batch.business_id=loc.business_id AND batch.location_id=loc.id AND batch.entity='op_productions' AND JSON_VALUE(batch.data_json,'$.productId')=r.id AND JSON_VALUE(batch.data_json,'$.output' RETURNING NUMBER)>0 WHERE loc.business_id=b AND loc.id=l AND loc.slug='gcobarf') AND p.ingredient_id=raw_id
    AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents prep WHERE prep.business_id=b AND prep.location_id=l AND prep.entity='op_preparations' AND prep.id=d.id AND JSON_VALUE(prep.data_json,'$.status')='active');
    RETURN held;
  END;
  FUNCTION recipe_capacity(b VARCHAR2,l VARCHAR2,recipe JSON_OBJECT_T) RETURN NUMBER IS
    parts JSON_ARRAY_T;part JSON_OBJECT_T;raw JSON_OBJECT_T;value NUMBER:=1e30;per_unit NUMBER;
  BEGIN
    IF recipe IS NULL THEN RETURN 0;END IF;parts:=recipe.get_array('lines');IF parts IS NULL OR parts.get_size=0 THEN RETURN 0;END IF;
    FOR i IN 0..parts.get_size-1 LOOP part:=TREAT(parts.get(i) AS JSON_OBJECT_T);raw:=alliance_operations.raw_item(b,l,part.get_string('ingredientId'));IF raw.get_boolean('archived') THEN RETURN 0;END IF;per_unit:=alliance_operations.convert_quantity(part.get_number('quantity'),part.get_string('unit'),raw.get_string('unit'));IF per_unit>0 THEN value:=LEAST(value,FLOOR((GREATEST(0,raw.get_number('quantity')-held_quantity(b,l,raw.get_string('id')))+0.00000001)/per_unit));END IF;END LOOP;
    RETURN CASE WHEN value=1e30 THEN 0 ELSE value END;
  END;
  PROCEDURE refresh_alerts(b VARCHAR2,l VARCHAR2,ingredient VARCHAR2,before_quantity NUMBER) IS
    recipe JSON_OBJECT_T;parts JSON_ARRAY_T;part JSON_OBJECT_T;raw JSON_OBJECT_T;product_id VARCHAR2(36);prior_capacity NUMBER;current_value NUMBER;per_unit NUMBER;balance NUMBER;affected BOOLEAN;
  BEGIN
    FOR x IN(SELECT data_json FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_recipes' AND JSON_VALUE(data_json,'$.managed')='true') LOOP
      recipe:=JSON_OBJECT_T(x.data_json);parts:=recipe.get_array('lines');prior_capacity:=1e30;affected:=FALSE;product_id:=recipe.get_string('productId');
      FOR j IN 0..parts.get_size-1 LOOP part:=TREAT(parts.get(j) AS JSON_OBJECT_T);raw:=alliance_operations.raw_item(b,l,part.get_string('ingredientId'));per_unit:=alliance_operations.convert_quantity(part.get_number('quantity'),part.get_string('unit'),raw.get_string('unit'));
        IF raw.get_string('id')=ingredient THEN balance:=before_quantity;affected:=TRUE;ELSE balance:=raw.get_number('quantity');END IF;
        IF per_unit>0 THEN prior_capacity:=LEAST(prior_capacity,FLOOR((GREATEST(0,balance-held_quantity(b,l,raw.get_string('id')))+0.00000001)/per_unit));END IF;
      END LOOP;
      IF affected THEN current_value:=recipe_capacity(b,l,recipe);IF current_value>prior_capacity THEN UPDATE alliance_pos_stock SET alert_base_quantity=current_value,alert_percent=alert_percent WHERE business_id=b AND location_id=l AND product_id=refresh_alerts.product_id;END IF;END IF;
    END LOOP;
  END;
  PROCEDURE capacity_entry(u VARCHAR2,b VARCHAR2,l VARCHAR2,product_id VARCHAR2,job VARCHAR2,before_capacity NUMBER,recipe JSON_OBJECT_T) IS
    details JSON_OBJECT_T:=JSON_OBJECT_T();items JSON_ARRAY_T:=JSON_ARRAY_T();parts JSON_ARRAY_T:=recipe.get_array('lines');part JSON_OBJECT_T;raw JSON_OBJECT_T;o JSON_OBJECT_T;after_capacity NUMBER:=recipe_capacity(b,l,recipe);event_value VARCHAR2(160):='RECIPE-'||alliance_security.hash_text(job);
  BEGIN
    IF after_capacity>before_capacity THEN UPDATE alliance_pos_stock SET alert_base_quantity=after_capacity,alert_percent=alert_percent WHERE business_id=b AND location_id=l AND product_id=capacity_entry.product_id;END IF;
    FOR i IN 0..parts.get_size-1 LOOP part:=TREAT(parts.get(i) AS JSON_OBJECT_T);raw:=alliance_operations.raw_item(b,l,part.get_string('ingredientId'));o:=JSON_OBJECT_T();o.put('ingredientId',raw.get_string('id'));o.put('name',raw.get_string('name'));o.put('unit',raw.get_string('unit'));o.put('available',GREATEST(0,raw.get_number('quantity')-held_quantity(b,l,raw.get_string('id'))));o.put('perPreparation',alliance_operations.convert_quantity(part.get_number('quantity'),part.get_string('unit'),raw.get_string('unit')));items.append(o);END LOOP;
    details.put('stockBasis','capacity');details.put('capacityBefore',before_capacity);details.put('capacityAfter',after_capacity);details.put('ingredients',items);details.put('recipeId',recipe.get_string('recipeId'));
    INSERT INTO alliance_pos_movements(business_id,location_id,id,product_id,actor_user_id,delta,stock_before,stock_after,cost_minor,kind,reference,allow_negative)VALUES(b,l,event_value,product_id,u,0,0,0,0,'CAPACIDAD_RECETA','Registro desde costeo',0);
    alliance_pos_store.put_document(b,l,'op_movementdetail',alliance_security.hash_text(event_value),details);
  END;
  PROCEDURE increase_capacity(u VARCHAR2,b VARCHAR2,l VARCHAR2,p JSON_OBJECT_T) IS
    recipe JSON_OBJECT_T;production_row JSON_OBJECT_T;raw JSON_OBJECT_T;source_row JSON_OBJECT_T;transfer_payload JSON_OBJECT_T;part JSON_OBJECT_T;old JSON_OBJECT_T;ledger JSON_OBJECT_T;entry JSON_OBJECT_T;covered JSON_OBJECT_T:=JSON_OBJECT_T();lines JSON_ARRAY_T;old_parts JSON_ARRAY_T;parts JSON_ARRAY_T:=JSON_ARRAY_T();keys_value JSON_KEY_LIST;
    slug_value VARCHAR2(80);product_id VARCHAR2(80);recipe_id VARCHAR2(80);raw_id VARCHAR2(80);target NUMBER;expected NUMBER;current_value NUMBER:=1e30;per_unit NUMBER;delta NUMBER;q NUMBER;n NUMBER:=0;
  BEGIN
    SELECT slug INTO slug_value FROM locations WHERE business_id=b AND id=l;IF slug_value NOT IN('gcobarf','cafeteria','cocteleria') THEN alliance_security.fail(400,'RECIPE_SUPPLY_SCOPE','Este negocio no admite aumentos de capacidad.');END IF;IF slug_value='gcobarf' AND NOT alliance_security.location_owner(u,b,l) THEN alliance_security.fail(403,'FORBIDDEN','Solo el jefe puede modificar los insumos de GCOBARF.');END IF;
    alliance_security.keys_only(p,'productId,quantity,expectedCapacity');product_id:=alliance_security.text_value(p,'productId',80);target:=alliance_operations.numeric_value(p,'quantity',0,1e9);expected:=alliance_operations.numeric_value(p,'expectedCapacity',0,1e9);
    IF target<>TRUNC(target) OR expected<>TRUNC(expected) THEN alliance_security.fail(400,'INVALID_INPUT','Escribe un número entero de preparaciones.');END IF;
    recipe:=alliance_operations.get_row(b,l,'recipes',product_id);
    IF recipe IS NULL AND slug_value='gcobarf' THEN
      FOR x IN(SELECT data_json FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_productions' AND JSON_VALUE(data_json,'$.productId')=product_id) LOOP production_row:=JSON_OBJECT_T(x.data_json);END LOOP;
      IF production_row IS NOT NULL AND production_row.get_number('output')>0 THEN
        recipe:=JSON_OBJECT_T();recipe.put('managed',TRUE);recipe.put('recipeId',production_row.get_string('recipeId'));recipe.put('name','Producción adicional');
        lines:=production_row.get_array('parts');FOR i IN 0..lines.get_size-1 LOOP part:=TREAT(lines.get(i) AS JSON_OBJECT_T);part.put('quantity',part.get_number('quantity')/production_row.get_number('output'));lines.put(i,part);END LOOP;recipe.put('lines',lines);
      END IF;
    END IF;
    IF recipe IS NULL OR NOT recipe.get_boolean('managed') THEN alliance_security.fail(409,'RECIPE_MISSING','Vincula el producto con su receta antes de aumentar la capacidad.');END IF;
    lines:=recipe.get_array('lines');FOR i IN 0..lines.get_size-1 LOOP part:=TREAT(lines.get(i) AS JSON_OBJECT_T);raw_id:=part.get_string('ingredientId');raw:=alliance_operations.raw_item(b,l,raw_id);IF raw.get_boolean('archived') THEN alliance_security.fail(409,'MATERIALS_MISSING','Un insumo de la receta ya no está disponible.');END IF;per_unit:=alliance_operations.convert_quantity(part.get_number('quantity'),part.get_string('unit'),raw.get_string('unit'));IF per_unit>0 THEN current_value:=LEAST(current_value,(raw.get_number('quantity')-held_quantity(b,l,raw_id))/per_unit);n:=n+1;END IF;END LOOP;
    IF n=0 THEN alliance_security.fail(400,'INVALID_INPUT','La receta necesita cantidades mayores que cero.');END IF;current_value:=GREATEST(0,FLOOR(current_value+1e-8));
    IF production_row IS NOT NULL THEN SELECT s.stock INTO current_value FROM alliance_pos_stock s WHERE s.business_id=b AND s.location_id=l AND s.product_id=increase_capacity.product_id;END IF;
    IF current_value<>expected THEN alliance_security.fail(409,'VERSION_CONFLICT','La capacidad cambió en otro equipo. Actualiza antes de guardar.');END IF;IF target<current_value THEN alliance_security.fail(400,'INVALID_INPUT','Para retirar insumos, registra la salida desde la macro.');END IF;
    delta:=target-current_value;IF delta=0 THEN RETURN;END IF;recipe_id:=recipe.get_string('recipeId');old:=alliance_operations.get_row(b,l,'recipeSupplies',recipe_id);
    IF old IS NOT NULL THEN old_parts:=old.get_array('parts');FOR i IN 0..old_parts.get_size-1 LOOP entry:=TREAT(old_parts.get(i) AS JSON_OBJECT_T);covered.put(entry.get_string('ingredientId'),entry);END LOOP;END IF;
    FOR i IN 0..lines.get_size-1 LOOP
      part:=TREAT(lines.get(i) AS JSON_OBJECT_T);raw_id:=part.get_string('ingredientId');raw:=alliance_operations.raw_item(b,l,raw_id);
      q:=ROUND(alliance_operations.convert_quantity(part.get_number('quantity'),part.get_string('unit'),raw.get_string('unit'))*delta,8);
      IF q>0 THEN
        IF alliance_seasoned.enabled(b,l) AND raw.get_string('stage')='seasoned' THEN
          source_row:=alliance_operations.raw_item(b,l,raw.get_string('sourceId'));
          IF source_row.get_boolean('archived') THEN alliance_security.fail(409,'MATERIALS_MISSING','La fuente del insumo aliñado ya no está disponible.');END IF;
          alliance_operations.raw_move(u,b,l,alliance_security.new_id,source_row.get_string('id'),alliance_operations.convert_quantity(q,raw.get_string('unit'),source_row.get_string('unit')),'in','Capacidad de preparación · '||recipe.get_string('name'));
          source_row:=alliance_operations.raw_item(b,l,source_row.get_string('id'));transfer_payload:=JSON_OBJECT_T();
          transfer_payload.put('ingredientId',source_row.get_string('id'));transfer_payload.put('direction','prepare');transfer_payload.put('quantity',q);transfer_payload.put('unit',raw.get_string('unit'));
          transfer_payload.put('expectedRawRevision',source_row.get_number('revision'));transfer_payload.put('expectedPreparedRevision',raw.get_number('revision'));
          alliance_seasoned.transfer_stock(u,b,l,transfer_payload,alliance_security.new_id);
        ELSE alliance_operations.raw_move(u,b,l,alliance_security.new_id,raw_id,q,'in','Capacidad de preparación · '||recipe.get_string('name'));END IF;
      END IF;
      IF production_row IS NOT NULL AND q>0 THEN alliance_operations.raw_move(u,b,l,alliance_security.new_id,raw_id,-q,'production','Producción adicional · '||recipe.get_string('recipeId'));END IF;
      entry:=covered.get_object(raw_id);q:=q+CASE WHEN entry IS NULL THEN 0 ELSE entry.get_number('quantity') END;entry:=JSON_OBJECT_T();entry.put('ingredientId',raw_id);entry.put('unit',raw.get_string('unit'));entry.put('quantity',q);covered.put(raw_id,entry);
    END LOOP;
    keys_value:=covered.get_keys;FOR i IN 1..keys_value.COUNT LOOP parts.append(covered.get_object(keys_value(i)));END LOOP;ledger:=JSON_OBJECT_T();ledger.put('recipeId',recipe_id);ledger.put('output',CASE WHEN old IS NULL THEN 0 ELSE old.get_number('output') END);ledger.put('parts',parts);alliance_operations.put_row(u,b,l,'recipeSupplies',recipe_id,ledger);
    IF production_row IS NOT NULL THEN alliance_pos_store.movement(u,b,l,alliance_security.new_id,product_id,delta,'ENTRADA_PRODUCCION','Producción adicional · '||recipe_id,NULL);END IF;
  END;
  -- Initial recipe supply is tracked separately from sales so re-saving never refills consumed stock.
  PROCEDURE supply_recipe(u VARCHAR2,b VARCHAR2,l VARCHAR2,recipe JSON_OBJECT_T,parts JSON_ARRAY_T,sale_portions NUMBER) IS
    old JSON_OBJECT_T;ledger JSON_OBJECT_T;part JSON_OBJECT_T;raw JSON_OBJECT_T;source_row JSON_OBJECT_T;transfer_payload JSON_OBJECT_T;row_json JSON_OBJECT_T;covered JSON_OBJECT_T:=JSON_OBJECT_T();previous_parts JSON_ARRAY_T;stored_parts JSON_ARRAY_T:=JSON_ARRAY_T();keys_value JSON_KEY_LIST;
    recipe_id VARCHAR2(80):=recipe.get_string('id');raw_id VARCHAR2(80);slug_value VARCHAR2(80);needed NUMBER;covered_quantity NUMBER;held NUMBER;delta NUMBER;
  BEGIN
    SELECT slug INTO slug_value FROM locations WHERE business_id=b AND id=l;
    IF slug_value NOT IN('cafeteria','cocteleria') THEN alliance_security.fail(400,'RECIPE_SUPPLY_SCOPE','Este abastecimiento pertenece a Jesspreso Olivia y Coctelería.');END IF;
    old:=alliance_operations.get_row(b,l,'recipeSupplies',recipe_id);
    IF old IS NOT NULL THEN previous_parts:=old.get_array('parts');FOR i IN 0..previous_parts.get_size-1 LOOP row_json:=TREAT(previous_parts.get(i) AS JSON_OBJECT_T);covered.put(row_json.get_string('ingredientId'),row_json);END LOOP;END IF;
    FOR i IN 0..parts.get_size-1 LOOP
      part:=TREAT(parts.get(i) AS JSON_OBJECT_T);raw_id:=part.get_string('ingredientId');raw:=alliance_operations.raw_item(b,l,raw_id);
      needed:=ROUND(alliance_operations.convert_quantity(part.get_number('quantity'),part.get_string('unit'),raw.get_string('unit'))*recipe.get_number('output')/sale_portions,8);row_json:=covered.get_object(raw_id);covered_quantity:=CASE WHEN row_json IS NULL THEN 0 ELSE row_json.get_number('quantity') END;
      SELECT NVL(SUM(p.quantity*JSON_VALUE(d.data_json,'$.quantity' RETURNING NUMBER)),0) INTO held
      FROM alliance_pos_documents d JOIN alliance_pos_documents s ON s.business_id=d.business_id AND s.location_id=d.location_id AND s.entity='table_sessions' AND s.id=JSON_VALUE(d.data_json,'$.session_id')
      JOIN alliance_pos_documents r ON r.business_id=d.business_id AND r.location_id=d.location_id AND r.entity='op_recipes' AND r.id=JSON_VALUE(d.data_json,'$.menu_item_id')
      CROSS APPLY JSON_TABLE(r.data_json,'$.lines[*]' COLUMNS(ingredient_id VARCHAR2(80) PATH '$.ingredientId',quantity NUMBER PATH '$.quantity')) p
      WHERE d.business_id=b AND d.location_id=l AND d.entity='session_items' AND NVL(JSON_VALUE(d.data_json,'$.status'),'confirmed')<>'cancelled' AND JSON_VALUE(s.data_json,'$.status')='open' AND JSON_VALUE(r.data_json,'$.managed')='true' AND NOT EXISTS(SELECT 1 FROM locations loc JOIN alliance_pos_documents batch ON batch.business_id=loc.business_id AND batch.location_id=loc.id AND batch.entity='op_productions' AND JSON_VALUE(batch.data_json,'$.productId')=r.id AND JSON_VALUE(batch.data_json,'$.output' RETURNING NUMBER)>0 WHERE loc.business_id=b AND loc.id=l AND loc.slug='gcobarf') AND p.ingredient_id=raw_id
      AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents prep WHERE prep.business_id=b AND prep.location_id=l AND prep.entity='op_preparations' AND prep.id=d.id AND JSON_VALUE(prep.data_json,'$.status')='active');
      delta:=ROUND(GREATEST(0,needed-GREATEST(raw.get_number('quantity')-held,covered_quantity)),8);
      IF delta>0 THEN
        IF alliance_seasoned.enabled(b,l) AND raw.get_string('stage')='seasoned' THEN
          source_row:=alliance_operations.raw_item(b,l,raw.get_string('sourceId'));transfer_payload:=JSON_OBJECT_T();transfer_payload.put('ingredientId',source_row.get_string('id'));transfer_payload.put('direction','prepare');transfer_payload.put('quantity',delta);transfer_payload.put('unit',raw.get_string('unit'));transfer_payload.put('expectedRawRevision',source_row.get_number('revision'));transfer_payload.put('expectedPreparedRevision',raw.get_number('revision'));alliance_seasoned.transfer_stock(u,b,l,transfer_payload,alliance_security.new_id);
        ELSE alliance_operations.raw_move(u,b,l,alliance_security.new_id,raw_id,delta,'in','Abastecimiento de receta · '||recipe.get_string('name'));END IF;
      END IF;
      row_json:=JSON_OBJECT_T();row_json.put('ingredientId',raw_id);row_json.put('unit',raw.get_string('unit'));row_json.put('quantity',GREATEST(needed,covered_quantity));covered.put(raw_id,row_json);
    END LOOP;
    keys_value:=covered.get_keys;FOR i IN 1..keys_value.COUNT LOOP stored_parts.append(covered.get_object(keys_value(i)));END LOOP;
    ledger:=JSON_OBJECT_T();ledger.put('recipeId',recipe_id);ledger.put('output',recipe.get_number('output'));ledger.put('parts',stored_parts);alliance_operations.put_row(u,b,l,'recipeSupplies',recipe_id,ledger);
  END;
  PROCEDURE change_unit(b VARCHAR2,l VARCHAR2,raw_id VARCHAR2,from_unit VARCHAR2,to_unit VARCHAR2) IS
    multiplier NUMBER;row_json JSON_OBJECT_T;part JSON_OBJECT_T;parts JSON_ARRAY_T;key_value VARCHAR2(12);changed BOOLEAN;
  BEGIN
    multiplier:=alliance_operations.convert_quantity(1,from_unit,to_unit);
    FOR x IN(SELECT id,entity,data_json FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity IN('op_recipes','op_productions','op_preparations','op_recipesupplies')) LOOP
      row_json:=JSON_OBJECT_T(x.data_json);key_value:=CASE WHEN x.entity='op_recipes' THEN 'lines' ELSE 'parts' END;parts:=row_json.get_array(key_value);changed:=FALSE;
      IF parts IS NOT NULL THEN FOR i IN 0..parts.get_size-1 LOOP part:=TREAT(parts.get(i) AS JSON_OBJECT_T);IF part.get_string('ingredientId')=raw_id THEN part.put('quantity',alliance_operations.convert_quantity(part.get_number('quantity'),part.get_string('unit'),to_unit));part.put('unit',to_unit);parts.put(i,part,TRUE);changed:=TRUE;END IF;END LOOP;END IF;
      IF changed THEN row_json.put(key_value,parts);alliance_pos_store.put_document(b,l,x.entity,x.id,row_json);END IF;
    END LOOP;
    UPDATE alliance_raw_stock SET quantity=ROUND(quantity*multiplier,8),unit_cost=unit_cost/multiplier,min_stock=min_stock*multiplier,unit_id=to_unit WHERE business_id=b AND location_id=l AND id=raw_id;
  END;
  FUNCTION retirement_target(b VARCHAR2,l VARCHAR2,p JSON_OBJECT_T,require_revision BOOLEAN DEFAULT FALSE) RETURN JSON_OBJECT_T IS
    raw_id VARCHAR2(80);raw JSON_OBJECT_T;rev NUMBER;
  BEGIN
    alliance_security.keys_only(p,'ingredientId,expectedRevision');raw_id:=alliance_security.text_value(p,'ingredientId',80,'^[a-zA-Z0-9_-]+$');raw:=alliance_operations.raw_item(b,l,raw_id);
    IF raw.get_boolean('archived') THEN alliance_security.fail(409,'MATERIALS_MISSING','El insumo ya esta retirado de esta sucursal. Actualiza la seleccion.');END IF;
    IF require_revision OR p.has('expectedRevision') THEN rev:=alliance_operations.numeric_value(p,'expectedRevision',1);IF rev<>TRUNC(rev) OR rev<>raw.get_number('revision') THEN alliance_security.fail(409,'VERSION_CONFLICT','Un insumo cambio en otro equipo. Actualiza antes de eliminar los seleccionados.');END IF;END IF;
    RETURN raw;
  END;
  PROCEDURE retire_ingredient(u VARCHAR2,b VARCHAR2,l VARCHAR2,raw JSON_OBJECT_T,job VARCHAR2) IS
    raw_id VARCHAR2(80):=raw.get_string('id');after_row JSON_OBJECT_T;marker JSON_OBJECT_T:=JSON_OBJECT_T();history_row JSON_OBJECT_T:=JSON_OBJECT_T();payload JSON_OBJECT_T:=JSON_OBJECT_T();
  BEGIN
    -- Retirement keeps the physical stock and every historical link. A prepared
    -- ingredient remains usable when only its raw source is retired.
    marker.put('archived',TRUE);alliance_operations.put_row(u,b,l,'archivedingredients',raw_id,marker);
    UPDATE alliance_raw_stock SET version=version+1 WHERE business_id=b AND location_id=l AND id=raw_id;
    after_row:=alliance_operations.raw_item(b,l,raw_id);history_row.put('ingredientId',raw_id);history_row.put('name',raw.get_string('name'));history_row.put('unit',raw.get_string('unit'));history_row.put('action','delete');history_row.put('before',raw);history_row.put('after',after_row);alliance_operations.put_row(u,b,l,'materialHistory',job,history_row);
    payload.put('ingredientId',raw_id);alliance_material_ledger.annotate(u,b,l,job,'materials_delete',payload,raw);alliance_pos_store.audit(u,b,'MATERIALS_MATERIALS_DELETE',raw_id,NULL,payload.to_clob);
  END;
  FUNCTION run_action(u VARCHAR2,b VARCHAR2,l VARCHAR2,command_value VARCHAR2,p JSON_OBJECT_T,job VARCHAR2,sync_mode BOOLEAN DEFAULT FALSE) RETURN JSON_OBJECT_T IS
    history_before JSON_OBJECT_T;history_after JSON_OBJECT_T;history_row JSON_OBJECT_T;
    v JSON_OBJECT_T;old JSON_OBJECT_T;r JSON_OBJECT_T;m JSON_OBJECT_T;wrapper JSON_OBJECT_T;ing JSON_OBJECT_T;raw JSON_OBJECT_T;part JSON_OBJECT_T;mapping JSON_OBJECT_T;row_json JSON_OBJECT_T;result_json JSON_OBJECT_T:=JSON_OBJECT_T();lines JSON_ARRAY_T;ings JSON_ARRAY_T;recipes JSON_ARRAY_T;maps JSON_ARRAY_T;parts JSON_ARRAY_T:=JSON_ARRAY_T();merged JSON_OBJECT_T:=JSON_OBJECT_T();keys_value JSON_KEY_LIST;s JSON_OBJECT_T;man JSON_ARRAY_T;
    id_value VARCHAR2(80);raw_id VARCHAR2(80);name_value VARCHAR2(1200);unit_value VARCHAR2(12);source_unit VARCHAR2(12);slug_value VARCHAR2(80);n NUMBER;rev NUMBER;q NUMBER;target_quantity NUMBER;delta_quantity NUMBER;portions NUMBER;batch NUMBER:=0;overhead NUMBER;percent_value NUMBER:=0;cost_value NUMBER;found BOOLEAN;capacity_before NUMBER:=0;retirements JSON_ARRAY_T;seen_retirements VARCHAR2(32767):='|';
  BEGIN
    SELECT slug INTO slug_value FROM locations WHERE business_id=b AND id=l;
    alliance_security.require_location(u,b,l,CASE WHEN sync_mode THEN 'products.write' ELSE 'inventory.write' END);alliance_pos_store.lock_scope(b,l);
    IF command_value='materials_history_clear' THEN
      alliance_security.keys_only(p,'confirmation');
      IF slug_value<>'gcobarf' OR NOT alliance_security.location_owner(u,b,l) THEN alliance_security.fail(403,'FORBIDDEN','Solo el jefe de GCoBarF puede eliminar este historial.');END IF;
      IF NVL(p.get_string('confirmation'),'-')<>'ELIMINAR HISTORIAL' THEN alliance_security.fail(400,'INVALID_INPUT','Confirma la eliminacion del historial.');END IF;
      old:=alliance_operations.get_row(b,l,'settings','primary');IF old IS NULL THEN old:=JSON_OBJECT_T();END IF;
      SELECT COUNT(*) INTO n FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_materialhistory';
      DELETE FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_materialhistory';
      name_value:=alliance_pos_store.stamp;old.put('materialHistoryClearedAt',name_value);retirements:=JSON_ARRAY_T();
      FOR boundary_row IN(SELECT id FROM alliance_raw_movements WHERE business_id=b AND location_id=l AND TO_CHAR(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.FF3"Z"')=name_value)LOOP retirements.append(boundary_row.id);END LOOP;
      old.put('materialHistoryBoundaryIds',retirements);alliance_operations.put_row(u,b,l,'settings','primary',old);
      history_row:=JSON_OBJECT_T();history_row.put('removedRecords',n);history_row.put('clearedAt',name_value);alliance_pos_store.audit(u,b,'MATERIALS_HISTORY_CLEAR',l,NULL,history_row.to_clob);
      IF sync_mode THEN RETURN JSON_OBJECT_T('{"ok":true}');END IF;RETURN alliance_operations.snapshot(u,b,l);
    END IF;
    IF command_value IN('materials_delete','materials_delete_many') THEN
      IF NOT alliance_security.location_owner(u,b,l) THEN alliance_security.fail(403,'FORBIDDEN','Solo un jefe puede eliminar insumos.');END IF;
      IF command_value='materials_delete' THEN raw:=retirement_target(b,l,p);retire_ingredient(u,b,l,raw,job);
      ELSE
        alliance_security.keys_only(p,'ingredients');retirements:=p.get_array('ingredients');IF retirements IS NULL OR retirements.get_size<1 OR retirements.get_size>200 THEN alliance_security.fail(400,'INVALID_INPUT','Selecciona entre 1 y 200 insumos para eliminar.');END IF;
        -- Validate the whole selection under one scope lock before changing it.
        FOR i IN 0..retirements.get_size-1 LOOP
          IF NOT retirements.get(i).is_object THEN alliance_security.fail(400,'INVALID_INPUT','Revisa los insumos seleccionados.');END IF;row_json:=TREAT(retirements.get(i) AS JSON_OBJECT_T);raw:=retirement_target(b,l,row_json,TRUE);raw_id:=raw.get_string('id');IF INSTR(seen_retirements,'|'||raw_id||'|')>0 THEN alliance_security.fail(400,'INVALID_INPUT','Hay un insumo repetido en la seleccion.');END IF;seen_retirements:=seen_retirements||raw_id||'|';
        END LOOP;
        FOR i IN 0..retirements.get_size-1 LOOP row_json:=TREAT(retirements.get(i) AS JSON_OBJECT_T);raw:=alliance_operations.raw_item(b,l,row_json.get_string('ingredientId'));retire_ingredient(u,b,l,raw,alliance_security.hash_text('retire:'||job||':'||raw.get_string('id')));END LOOP;
        alliance_pos_store.audit(u,b,'MATERIALS_DELETE_MANY',l,NULL,p.to_clob);
      END IF;
      IF sync_mode THEN RETURN JSON_OBJECT_T('{"ok":true}');END IF;RETURN alliance_operations.snapshot(u,b,l);
    END IF;
    IF slug_value IN('gcobarf','cafeteria','cocteleria') AND command_value IN('materials_save','materials_adjust','materials_delete') THEN
      IF slug_value='gcobarf' AND NOT alliance_security.location_owner(u,b,l) THEN alliance_security.fail(403,'FORBIDDEN','Solo el jefe puede modificar los insumos de GCOBARF.');END IF;
      id_value:=CASE WHEN command_value='materials_save' THEN p.get_string('id') ELSE p.get_string('ingredientId') END;
      SELECT COUNT(*) INTO n FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND id=id_value;IF n>0 THEN history_before:=alliance_operations.raw_item(b,l,id_value);END IF;
    END IF;
    IF slug_value IN('cafeteria','cocteleria') AND command_value IN('materials_save','materials_adjust','materials_delete') THEN SELECT COUNT(*) INTO n FROM alliance_material_entries WHERE business_id=b AND location_id=l AND id=alliance_security.hash_text('movement:'||job);IF n>0 THEN alliance_security.fail(409,'DUPLICATE_OPERATION','El movimiento ya fue registrado.');END IF;END IF;
    IF slug_value IN('cafeteria','cocteleria') AND command_value IN('materials_save','materials_adjust') AND p.has('totalCost') AND NOT alliance_material_ledger.allowed(u,b,l) THEN alliance_security.fail(403,'FORBIDDEN','Solo los jefes pueden registrar o cambiar costos de insumos.');END IF;
    IF command_value='materials_season' THEN alliance_seasoned.transfer_stock(u,b,l,p,job);RETURN alliance_operations.snapshot(u,b,l);ELSIF command_value='materials_empty' THEN id_value:=l;
      alliance_security.keys_only(p,'confirmation,expectedRevision');
      IF slug_value NOT IN('cafeteria','cocteleria') OR NOT alliance_security.location_owner(u,b,l) THEN alliance_security.fail(403,'FORBIDDEN','Solo un jefe de cafetería o coctelería puede vaciar los insumos.');END IF;
      IF p.get_string('confirmation')<>'VACIAR' OR p.get_string('confirmation') IS NULL THEN alliance_security.fail(400,'INVALID_INPUT','Escribe VACIAR para confirmar.');END IF;
      IF NVL(p.get_string('expectedRevision'),'-')<>alliance_pos_store.report_revision(b,l) THEN alliance_security.fail(409,'VERSION_CONFLICT','Las existencias cambiaron. Actualiza antes de vaciar.');END IF;
      SELECT COUNT(*) INTO n FROM alliance_pos_documents d JOIN alliance_pos_documents s ON s.business_id=d.business_id AND s.location_id=d.location_id AND s.entity='table_sessions' AND s.id=JSON_VALUE(d.data_json,'$.session_id') JOIN alliance_pos_documents r ON r.business_id=d.business_id AND r.location_id=d.location_id AND r.entity='op_recipes' AND r.id=JSON_VALUE(d.data_json,'$.menu_item_id') WHERE d.business_id=b AND d.location_id=l AND d.entity='session_items' AND NVL(JSON_VALUE(d.data_json,'$.status'),'confirmed')<>'cancelled' AND JSON_VALUE(s.data_json,'$.status')='open' AND JSON_VALUE(r.data_json,'$.managed')='true' AND NOT EXISTS(SELECT 1 FROM locations loc JOIN alliance_pos_documents batch ON batch.business_id=loc.business_id AND batch.location_id=loc.id AND batch.entity='op_productions' AND JSON_VALUE(batch.data_json,'$.productId')=r.id AND JSON_VALUE(batch.data_json,'$.output' RETURNING NUMBER)>0 WHERE loc.business_id=b AND loc.id=l AND loc.slug='gcobarf');
      IF n>0 THEN alliance_security.fail(409,'OPEN_CONSUMPTION','Cobra o retira los consumos abiertos antes de vaciar los insumos.');END IF;
      FOR x IN(SELECT id,quantity FROM alliance_raw_stock rs WHERE business_id=b AND location_id=l AND stock_stage='raw' AND quantity<>0 AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents d WHERE d.business_id=b AND d.location_id=l AND d.entity='op_archivedingredients' AND d.id=rs.id)) LOOP alliance_operations.raw_move(u,b,l,alliance_security.hash_text('empty:'||job||':'||x.id),x.id,-x.quantity,'out','Vaciado de macro confirmado por el jefe');END LOOP;
      guard_open(b,l);
      DELETE FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_recipesupplies';
    ELSIF command_value='materials_capacity' THEN id_value:=alliance_security.text_value(p,'productId',80);increase_capacity(u,b,l,p);
    ELSIF command_value='materials_transfer_production' THEN result_json:=alliance_production.transfer_batch(u,b,l,p);RETURN alliance_operations.snapshot(u,b,l);ELSIF command_value='materials_link' THEN
      alliance_security.require_location(u,b,l,'products.write');alliance_security.keys_only(p,'productId,recipeId,revision,salePortions,mappings,available,supplyRecipe');capacity_before:=recipe_capacity(b,l,alliance_operations.get_row(b,l,'recipes',p.get_string('productId')));
      id_value:=alliance_security.text_value(p,'productId',80);v:=alliance_pos_store.document(b,l,'menu_items',id_value);IF v IS NULL THEN alliance_security.fail(404,'NOT_FOUND','Producto no disponible.');END IF;
      SELECT COUNT(*) INTO n FROM alliance_pos_documents d JOIN alliance_pos_documents a ON a.business_id=d.business_id AND a.location_id=d.location_id AND a.entity='table_sessions' AND a.id=JSON_VALUE(d.data_json,'$.session_id') WHERE d.business_id=b AND d.location_id=l AND d.entity='session_items' AND JSON_VALUE(d.data_json,'$.menu_item_id')=id_value AND NVL(JSON_VALUE(d.data_json,'$.status'),'served')<>'cancelled' AND JSON_VALUE(a.data_json,'$.status')='open';IF n>0 THEN alliance_security.fail(409,'OPEN_RECIPE','Cobra o retira los consumos de este producto antes de cambiar su receta.');END IF;
      wrapper:=alliance_pos_store.document(b,l,'costing','primary');IF wrapper IS NULL OR wrapper.get_number('revision')<>alliance_operations.numeric_value(p,'revision') THEN alliance_security.fail(409,'VERSION_CONFLICT','La hoja cambio. Guarda y vuelve a abrir el vinculo.');END IF;
      m:=wrapper.get_object('model');recipes:=m.get_array('recipes');r:=NULL;FOR i IN 0..recipes.get_size-1 LOOP row_json:=TREAT(recipes.get(i) AS JSON_OBJECT_T);IF row_json.get_string('id')=p.get_string('recipeId') THEN r:=row_json;EXIT;END IF;END LOOP;
      IF r IS NULL THEN alliance_security.fail(400,'INVALID_INPUT','Elige una receta guardada.');END IF;
      portions:=alliance_operations.numeric_value(p,'salePortions',0.000001,1e6);maps:=p.get_array('mappings');IF maps IS NULL OR maps.get_size>100 THEN alliance_security.fail(400,'INVALID_INPUT','Revisa los vinculos.');END IF;lines:=r.get_array('lines');ings:=m.get_array('ingredients');
      FOR i IN 0..lines.get_size-1 LOOP
        part:=TREAT(lines.get(i) AS JSON_OBJECT_T);ing:=NULL;FOR j IN 0..ings.get_size-1 LOOP row_json:=TREAT(ings.get(j) AS JSON_OBJECT_T);IF row_json.get_string('id')=part.get_string('ingredientId') THEN ing:=row_json;EXIT;END IF;END LOOP;
        raw_id:=NULL;n:=0;FOR j IN 0..maps.get_size-1 LOOP mapping:=TREAT(maps.get(j) AS JSON_OBJECT_T);alliance_security.keys_only(mapping,'ingredientId,stockId');IF mapping.get_string('ingredientId')=part.get_string('ingredientId') THEN raw_id:=alliance_security.text_value(mapping,'stockId',80,'^[a-zA-Z0-9_-]+$');n:=n+1;END IF;END LOOP;
        IF raw_id IS NULL OR n<>1 THEN alliance_security.fail(400,'INVALID_INPUT','Selecciona el insumo de '||ing.get_string('name'));END IF;
        SELECT COUNT(*) INTO n FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND id=raw_id;
        source_unit:=CASE WHEN ing.get_string('unit') IN('g','kg','lb') THEN 'g' WHEN ing.get_string('unit') IN('ml','l') THEN 'ml' ELSE 'u' END;
        IF n=0 THEN
          name_value:=ing.get_string('name');SELECT COUNT(*) INTO n FROM alliance_raw_stock x WHERE x.business_id=b AND x.location_id=l AND LOWER(TRIM(x.name))=LOWER(TRIM(name_value)) AND x.unit_id=source_unit AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents a WHERE a.business_id=b AND a.location_id=l AND a.entity='op_archivedingredients' AND a.id=x.id);
          IF n>0 THEN alliance_security.fail(409,'VERSION_CONFLICT','Ya existe '||ing.get_string('name')||' en la macro. Seleccionalo para compartir sus existencias.');END IF;
          cost_value:=ing.get_number('purchasePrice');IF ing.get_boolean('recoverableTax') THEN cost_value:=cost_value/(1+ing.get_number('purchaseTaxRate')/100);END IF;cost_value:=cost_value/ing.get_number('quantity')*alliance_operations.convert_quantity(1,source_unit,ing.get_string('unit'));INSERT INTO alliance_raw_stock(business_id,location_id,id,name,unit_id,unit_cost) VALUES(b,l,raw_id,name_value,source_unit,cost_value);
        END IF;
        IF alliance_operations.get_row(b,l,'archivedingredients',raw_id) IS NOT NULL THEN alliance_security.fail(409,'MATERIALS_MISSING','El insumo esta retirado de la macro.');END IF;
        IF alliance_seasoned.enabled(b,l) THEN raw_id:=alliance_seasoned.ensure_pair(b,l,raw_id);mapping:=JSON_OBJECT_T();mapping.put('ingredientId',ing.get_string('id'));mapping.put('stockId',raw_id);FOR mi IN 0..maps.get_size-1 LOOP row_json:=TREAT(maps.get(mi) AS JSON_OBJECT_T);IF row_json.get_string('ingredientId')=ing.get_string('id') THEN maps.put(mi,mapping,TRUE);END IF;END LOOP;END IF;raw:=alliance_operations.raw_item(b,l,raw_id);q:=alliance_operations.convert_quantity((alliance_yield.stock_quantity(part)),part.get_string('unit'),raw.get_string('unit'))*portions/CASE WHEN part.get_string('stage')='portion' THEN 1 ELSE r.get_number('output') END;
        IF q>0 THEN row_json:=merged.get_object(raw_id);IF row_json IS NULL THEN row_json:=JSON_OBJECT_T();row_json.put('ingredientId',raw_id);row_json.put('name',raw.get_string('name'));row_json.put('unit',raw.get_string('unit'));row_json.put('quantity',q);ELSE row_json.put('quantity',row_json.get_number('quantity')+q);END IF;merged.put(raw_id,row_json);END IF;
        IF NVL(part.get_string('stage'),'batch')<>'portion' THEN
          IF part.has('manualCost') AND NOT part.get('manualCost').is_null THEN batch:=batch+part.get_number('manualCost')/alliance_yield.factor(part);ELSE cost_value:=ing.get_number('purchasePrice');IF ing.get_boolean('recoverableTax') THEN cost_value:=cost_value/(1+ing.get_number('purchaseTaxRate')/100);END IF;IF alliance_seasoned.enabled(b,l) THEN IF slug_value IN('cafeteria','cocteleria') AND raw.get_string('stage')='seasoned' THEN row_json:=alliance_operations.raw_item(b,l,raw.get_string('sourceId'));ELSE row_json:=raw;END IF;cost_value:=row_json.get_number('unitCost')*alliance_operations.convert_quantity(ing.get_number('quantity'),ing.get_string('unit'),row_json.get_string('unit'));END IF;batch:=batch+alliance_operations.convert_quantity((CASE WHEN part.has('initialQuantity') THEN part.get_number('quantity') ELSE part.get_number('quantity')/alliance_yield.factor(part) END),part.get_string('unit'),ing.get_string('unit'))*cost_value/ing.get_number('quantity');END IF;
        END IF;
      END LOOP;
      keys_value:=merged.get_keys;FOR k IN(SELECT column_value key_value FROM TABLE(keys_value) ORDER BY NLSSORT(column_value,'NLS_SORT=BINARY')) LOOP parts.append(merged.get_object(k.key_value));END LOOP;IF parts.get_size=0 THEN alliance_security.fail(400,'INVALID_INPUT','La receta necesita cantidades mayores que cero.');END IF;
      IF r.has('sheet') THEN s:=r.get_object('sheet');man:=s.get_array('management');FOR i IN 0..man.get_size-1 LOOP row_json:=TREAT(man.get(i) AS JSON_OBJECT_T);percent_value:=percent_value+row_json.get_number('percent');END LOOP;overhead:=batch*(s.get_number('unforeseenPercent')+percent_value)/100/r.get_number('output')*portions;ELSE overhead:=0;man:=m.get_array('expenses');FOR j IN 0..man.get_size-1 LOOP row_json:=TREAT(man.get(j) AS JSON_OBJECT_T);IF NOT row_json.get_boolean('includedElsewhere') AND (row_json.get_string('recipeId') IS NULL OR row_json.get_string('recipeId')=r.get_string('id')) THEN IF row_json.get_string('kind')='unit' THEN overhead:=overhead+row_json.get_number('amount')*portions;ELSIF row_json.get_string('kind')='batch' THEN overhead:=overhead+row_json.get_number('amount')/r.get_number('output')*portions;END IF;END IF;END LOOP;END IF;
      result_json.put('productId',id_value);result_json.put('name',v.get_string('name'));result_json.put('recipeId',r.get_string('id'));result_json.put('managed',TRUE);result_json.put('salePortions',portions);result_json.put('mappings',maps);result_json.put('overheadCost',overhead);result_json.put('lines',parts);alliance_operations.put_row(u,b,l,'recipes',id_value,result_json);
      IF p.has('supplyRecipe') THEN n:=alliance_security.flag(p,'supplyRecipe');IF n=1 THEN supply_recipe(u,b,l,r,parts,portions);IF slug_value IN('cafeteria','cocteleria') THEN capacity_entry(u,b,l,id_value,job,capacity_before,result_json);END IF;END IF;END IF;
      IF p.has('available') THEN
        n:=alliance_security.flag(p,'available');v.put('is_available',n=1);alliance_pos_store.put_document(b,l,'menu_items',id_value,v);
        IF slug_value IN('cafeteria','cocteleria') THEN
          UPDATE products SET active=n,version=version+1,updated_at=SYSTIMESTAMP WHERE business_id=b AND id=id_value AND active<>n;
        END IF;
      END IF;
    ELSIF command_value='materials_save' THEN
      alliance_security.keys_only(p,'id,revision,name,unit,minStock,alertPercent,quantity,totalCost');id_value:=alliance_security.text_value(p,'id',80,'^[a-zA-Z0-9_-]+$');name_value:=alliance_security.text_value(p,'name',160);unit_value:=alliance_security.text_value(p,'unit',12);q:=alliance_operations.convert_quantity(1,unit_value,unit_value);rev:=alliance_operations.numeric_value(p,'revision');IF p.has('alertPercent') THEN q:=alliance_operations.numeric_value(p,'alertPercent',0,100);ELSE q:=alliance_operations.numeric_value(p,'minStock');END IF;
      SELECT COUNT(*) INTO n FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND id=id_value;
      IF n=0 THEN IF rev<>0 THEN alliance_security.fail(409,'VERSION_CONFLICT','El insumo cambio.');END IF;ELSE old:=alliance_operations.raw_item(b,l,id_value);IF old.get_string('stage')='seasoned' THEN alliance_security.fail(400,'SEASONED_TRANSFER_ONLY','Las cantidades y costos aliñados se actualizan mediante traslados.');END IF;IF old.get_number('revision')<>rev THEN alliance_security.fail(409,'VERSION_CONFLICT','El insumo cambio. Actualiza antes de guardar.');END IF;IF old.get_string('unit')<>unit_value THEN IF slug_value<>'gcobarf' OR alliance_seasoned.enabled(b,l) THEN alliance_security.fail(409,'VERSION_CONFLICT','Conserva la unidad del insumo.');END IF;change_unit(b,l,id_value,old.get_string('unit'),unit_value);old:=alliance_operations.raw_item(b,l,id_value);END IF;END IF;
      IF old IS NOT NULL AND old.get_boolean('archived') THEN alliance_security.fail(409,'MATERIALS_MISSING','El insumo esta retirado de la macro.');END IF;
      target_quantity:=CASE WHEN old IS NULL THEN 0 ELSE old.get_number('quantity') END;
      IF p.has('quantity') THEN delta_quantity:=ROUND(alliance_operations.numeric_value(p,'quantity'),8)-target_quantity;ELSE delta_quantity:=0;END IF;
      SELECT COUNT(*) INTO n FROM alliance_raw_stock x WHERE x.business_id=b AND x.location_id=l AND x.id<>id_value AND x.stock_stage='raw' AND LOWER(TRIM(x.name))=LOWER(TRIM(name_value)) AND x.unit_id=unit_value AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents a WHERE a.business_id=b AND a.location_id=l AND a.entity='op_archivedingredients' AND a.id=x.id);IF n>0 THEN alliance_security.fail(409,'DUPLICATE_MATERIAL','Ya existe este insumo en la macro.');END IF;
      MERGE INTO alliance_raw_stock x USING(SELECT id_value id FROM dual)y ON(x.business_id=b AND x.location_id=l AND x.id=y.id) WHEN MATCHED THEN UPDATE SET name=name_value,min_stock=q,version=version+1 WHEN NOT MATCHED THEN INSERT(business_id,location_id,id,name,unit_id,min_stock)VALUES(b,l,id_value,name_value,unit_value,q);
      IF p.has('alertPercent') THEN UPDATE alliance_raw_stock SET alert_percent=q WHERE business_id=b AND location_id=l AND id=id_value;END IF;
      IF slug_value IN('gcobarf','cafeteria','cocteleria') AND p.has('totalCost') THEN cost_value:=alliance_operations.numeric_value(p,'totalCost');q:=target_quantity+delta_quantity;IF q=0 AND cost_value<>0 THEN alliance_security.fail(400,'INVALID_INPUT','Sin existencias, el costo total debe ser cero.');END IF;UPDATE alliance_raw_stock SET unit_cost=CASE WHEN q>0 THEN cost_value/q ELSE 0 END WHERE business_id=b AND location_id=l AND id=id_value;END IF;
      IF delta_quantity<>0 THEN alliance_operations.raw_move(u,b,l,job,id_value,delta_quantity,'adjustment',CASE WHEN old IS NULL THEN 'Existencia inicial' ELSE 'Correccion de existencia al editar' END);END IF;IF delta_quantity<>0 AND p.has('quantity') THEN UPDATE alliance_raw_stock SET alert_base_quantity=GREATEST(quantity,0),alert_percent=alert_percent WHERE business_id=b AND location_id=l AND id=id_value;END IF;IF alliance_seasoned.enabled(b,l) THEN raw_id:=alliance_seasoned.ensure_pair(b,l,id_value);raw_id:=NULL;END IF;guard_open(b,l);
    ELSIF command_value='materials_adjust' THEN
      alliance_security.keys_only(p,'ingredientId,quantity,unit,kind,totalCost,reason,expectedRevision');raw_id:=alliance_security.text_value(p,'ingredientId',80);raw:=alliance_operations.raw_item(b,l,raw_id);IF raw.get_string('stage')='seasoned' THEN alliance_security.fail(400,'SEASONED_TRANSFER_ONLY','Usa traer o devolver para mover los insumos aliñados.');END IF;IF p.has('expectedRevision') AND alliance_operations.numeric_value(p,'expectedRevision')<>raw.get_number('revision') THEN alliance_security.fail(409,'VERSION_CONFLICT','Las existencias o su costo cambiaron. Actualiza antes de guardar esta entrada.');END IF;IF slug_value='gcobarf' AND CASE WHEN p.get_string('unit')='unit' THEN 'u' ELSE p.get_string('unit') END<>raw.get_string('unit') THEN alliance_security.fail(400,'INVALID_INPUT','Conserva la unidad guardada del insumo.');END IF;q:=alliance_operations.convert_quantity(alliance_operations.numeric_value(p,'quantity',0.00000001),p.get_string('unit'),raw.get_string('unit'));IF p.has('totalCost') OR slug_value NOT IN('cafeteria','cocteleria') THEN cost_value:=alliance_operations.numeric_value(p,'totalCost');ELSE cost_value:=q*raw.get_number('unitCost');END IF;
      IF p.has('reason') AND NOT p.get('reason').is_null THEN IF NOT p.get('reason').is_string OR LENGTH(p.get_string('reason'))>300 THEN alliance_security.fail(400,'INVALID_INPUT','Revisa el motivo del movimiento.');END IF;END IF;name_value:=NVL(TRIM(p.get_string('reason')),CASE WHEN p.get_string('kind')='in' THEN 'Entrada de insumos' ELSE 'Retiro de insumos' END);
      IF raw.get_boolean('archived') THEN alliance_security.fail(409,'MATERIALS_MISSING','El insumo esta retirado de la macro.');END IF;
      IF p.get_string('kind')='in' THEN IF slug_value IN('cafeteria','cocteleria') THEN UPDATE alliance_raw_stock SET unit_cost=(GREATEST(quantity,0)*unit_cost+cost_value)/(GREATEST(quantity,0)+q) WHERE business_id=b AND location_id=l AND id=raw_id;ELSE UPDATE alliance_raw_stock SET unit_cost=(quantity*unit_cost+cost_value)/(quantity+q) WHERE business_id=b AND location_id=l AND id=raw_id;END IF;ELSIF p.get_string('kind')='out' THEN q:=-q;ELSE alliance_security.fail(400,'INVALID_INPUT','Elige entrada o salida.');END IF;
      alliance_operations.raw_move(u,b,l,job,raw_id,q,p.get_string('kind'),name_value);guard_open(b,l);
    ELSE alliance_security.fail(400,'INVALID_INPUT','Operacion de insumos no disponible.');END IF;
    IF slug_value='gcobarf' AND command_value IN('materials_save','materials_adjust','materials_delete') THEN
      history_after:=alliance_operations.raw_item(b,l,NVL(raw_id,id_value));history_row:=JSON_OBJECT_T();history_row.put('ingredientId',history_after.get_string('id'));history_row.put('name',history_after.get_string('name'));history_row.put('unit',history_after.get_string('unit'));history_row.put('action',CASE WHEN command_value='materials_save' THEN CASE WHEN history_before IS NULL THEN 'create' ELSE 'edit' END WHEN command_value='materials_delete' THEN 'delete' ELSE p.get_string('kind') END);history_row.put('before',history_before);history_row.put('after',history_after);IF p.has('totalCost') THEN history_row.put('totalCost',p.get_number('totalCost'));END IF;history_row.put('reference',p.get_string('reason'));alliance_operations.put_row(u,b,l,'materialHistory',job,history_row);
    END IF;
    IF slug_value IN('cafeteria','cocteleria') AND command_value IN('materials_save','materials_adjust','materials_delete') THEN alliance_material_ledger.annotate(u,b,l,job,command_value,p,history_before);END IF;
    alliance_pos_store.audit(u,b,'MATERIALS_'||UPPER(command_value),NVL(raw_id,id_value),NULL,p.to_clob);IF sync_mode THEN RETURN JSON_OBJECT_T('{"ok":true}');END IF;RETURN alliance_operations.snapshot(u,b,l);
  END;
  FUNCTION signature(r JSON_OBJECT_T) RETURN CLOB IS lines JSON_ARRAY_T:=r.get_array('lines');arr JSON_ARRAY_T:=JSON_ARRAY_T();row_json JSON_OBJECT_T;v JSON_OBJECT_T;BEGIN
    FOR j IN 0..lines.get_size-1 LOOP row_json:=TREAT(lines.get(j) AS JSON_OBJECT_T);v:=JSON_OBJECT_T();v.put('ingredientId',row_json.get_string('ingredientId'));IF row_json.has('processing') THEN v.put('processing',row_json.get_object('processing'));END IF;IF row_json.has('initialQuantity') THEN v.put('initialQuantity',row_json.get_number('initialQuantity'));v.put('quantity',row_json.get_number('quantity'));v.put('unit',row_json.get_string('unit'));END IF;IF row_json.has('processing') OR row_json.has('initialQuantity') THEN arr.append(v);END IF;END LOOP;RETURN arr.to_clob;
  END;
  FUNCTION recipe_mappings(b VARCHAR2,l VARCHAR2,recipe JSON_OBJECT_T,model JSON_OBJECT_T,previous JSON_ARRAY_T) RETURN JSON_ARRAY_T IS
    gco NUMBER;parts JSON_ARRAY_T;ingredients JSON_ARRAY_T;maps JSON_ARRAY_T:=JSON_ARRAY_T();part JSON_OBJECT_T;ing JSON_OBJECT_T;mapping JSON_OBJECT_T;stock_id VARCHAR2(80);seen VARCHAR2(32767):='|';ingredient_id VARCHAR2(80);
  BEGIN
    SELECT COUNT(*) INTO gco FROM locations WHERE business_id=b AND id=l AND slug='gcobarf';
    parts:=recipe.get_array('lines');ingredients:=model.get_array('ingredients');
    FOR i IN 0..parts.get_size-1 LOOP
      part:=TREAT(parts.get(i) AS JSON_OBJECT_T);ingredient_id:=part.get_string('ingredientId');
      IF INSTR(seen,'|'||ingredient_id||'|')=0 THEN
        seen:=seen||ingredient_id||'|';stock_id:=NULL;
        FOR j IN 0..ingredients.get_size-1 LOOP ing:=TREAT(ingredients.get(j) AS JSON_OBJECT_T);IF ing.get_string('id')=ingredient_id THEN stock_id:=ing.get_string('stockId');EXIT;END IF;END LOOP;
        IF stock_id IS NULL THEN FOR j IN 0..previous.get_size-1 LOOP mapping:=TREAT(previous.get(j) AS JSON_OBJECT_T);IF mapping.get_string('ingredientId')=ingredient_id THEN stock_id:=mapping.get_string('stockId');EXIT;END IF;END LOOP;END IF;
        IF stock_id IS NULL THEN RETURN previous;END IF;mapping:=JSON_OBJECT_T();mapping.put('ingredientId',ingredient_id);mapping.put('stockId',stock_id);maps.append(mapping);
      END IF;
    END LOOP;RETURN maps;
  END;
  PROCEDURE sync_processing(u VARCHAR2,b VARCHAR2,l VARCHAR2,old_model JSON_OBJECT_T,new_model JSON_OBJECT_T,revision_value NUMBER) IS
    before_rows JSON_ARRAY_T;after_rows JSON_ARRAY_T;old_recipe JSON_OBJECT_T;new_recipe JSON_OBJECT_T;row_json JSON_OBJECT_T;linked JSON_OBJECT_T;p JSON_OBJECT_T;result_json JSON_OBJECT_T;maps JSON_ARRAY_T;
  BEGIN
    IF old_model IS NULL THEN RETURN;END IF;before_rows:=old_model.get_array('recipes');after_rows:=new_model.get_array('recipes');
    FOR x IN(SELECT d.data_json FROM alliance_pos_documents d WHERE d.business_id=b AND d.location_id=l AND d.entity='op_recipes' AND JSON_VALUE(d.data_json,'$.managed')='true' AND EXISTS(SELECT 1 FROM alliance_pos_documents product WHERE product.business_id=d.business_id AND product.location_id=d.location_id AND product.entity='menu_items' AND product.id=JSON_VALUE(d.data_json,'$.productId'))) LOOP
      linked:=JSON_OBJECT_T(x.data_json);old_recipe:=NULL;new_recipe:=NULL;
      FOR j IN 0..before_rows.get_size-1 LOOP row_json:=TREAT(before_rows.get(j) AS JSON_OBJECT_T);IF row_json.get_string('id')=linked.get_string('recipeId') THEN old_recipe:=row_json;EXIT;END IF;END LOOP;
      FOR j IN 0..after_rows.get_size-1 LOOP row_json:=TREAT(after_rows.get(j) AS JSON_OBJECT_T);IF row_json.get_string('id')=linked.get_string('recipeId') THEN new_recipe:=row_json;EXIT;END IF;END LOOP;
      IF old_recipe IS NOT NULL AND new_recipe IS NOT NULL AND alliance_operations.get_row(b,l,'productions',linked.get_string('recipeId')) IS NULL THEN
        maps:=recipe_mappings(b,l,new_recipe,new_model,linked.get_array('mappings'));
        IF DBMS_LOB.COMPARE(signature(old_recipe),signature(new_recipe))<>0 OR DBMS_LOB.COMPARE(maps.to_clob,linked.get_array('mappings').to_clob)<>0 THEN
        p:=JSON_OBJECT_T();p.put('productId',linked.get_string('productId'));p.put('recipeId',linked.get_string('recipeId'));p.put('revision',revision_value);p.put('salePortions',linked.get_number('salePortions'));p.put('mappings',maps);
        result_json:=run_action(u,b,l,'materials_link',p,alliance_security.new_id,TRUE);
        END IF;
      END IF;
    END LOOP;
  END;
  PROCEDURE processing_prices(b VARCHAR2,l VARCHAR2,old_model JSON_OBJECT_T,new_model IN OUT JSON_OBJECT_T) IS
    before_rows JSON_ARRAY_T;after_rows JSON_ARRAY_T;ingredients JSON_ARRAY_T;maps JSON_ARRAY_T;old_recipe JSON_OBJECT_T;new_recipe JSON_OBJECT_T;linked JSON_OBJECT_T;row_json JSON_OBJECT_T;mapping JSON_OBJECT_T;ing JSON_OBJECT_T;raw JSON_OBJECT_T;price_value NUMBER;gco NUMBER;raw_cost NUMBER;stock_id VARCHAR2(80);ingredient_name VARCHAR2(160);ingredient_unit VARCHAR2(12);target_unit VARCHAR2(12);recipe_lines JSON_ARRAY_T;part JSON_OBJECT_T;loss_stages JSON_ARRAY_T;loss_stage JSON_OBJECT_T;
  BEGIN
    SELECT COUNT(*),NVL(MAX(CASE WHEN slug IN('cafeteria','cocteleria','gcobarf') THEN 1 ELSE 0 END),0) INTO gco,raw_cost FROM locations WHERE business_id=b AND id=l AND slug IN('cafeteria','cocteleria','gcobarf');
    IF gco=1 THEN
      ingredients:=new_model.get_array('ingredients');
      FOR i IN 0..ingredients.get_size-1 LOOP
        ing:=TREAT(ingredients.get(i) AS JSON_OBJECT_T);stock_id:=ing.get_string('stockId');ingredient_name:=ing.get_string('name');ingredient_unit:=ing.get_string('unit');
        IF raw_cost=1 AND stock_id IS NOT NULL THEN SELECT NVL(MAX(source_id),stock_id) INTO stock_id FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND id=stock_id AND stock_stage='seasoned';ELSIF alliance_seasoned.enabled(b,l) AND stock_id IS NOT NULL THEN SELECT NVL(MAX(id),stock_id) INTO stock_id FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND stock_stage='seasoned' AND (id=stock_id OR source_id=stock_id);END IF;IF NOT ing.has('stockId') THEN FOR v IN(SELECT id FROM alliance_raw_stock x WHERE business_id=b AND location_id=l AND stock_stage=CASE WHEN raw_cost=1 THEN 'raw' ELSE 'seasoned' END AND LOWER(TRIM(name))=LOWER(TRIM(ingredient_name)) AND ((unit_id IN('g','kg','lb','oz') AND ingredient_unit IN('g','kg','lb')) OR (unit_id IN('ml','l') AND ingredient_unit IN('ml','l')) OR (unit_id='u' AND ingredient_unit='unit')) AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents d WHERE d.business_id=b AND d.location_id=l AND d.entity='op_archivedingredients' AND d.id=x.id)) LOOP stock_id:=v.id;END LOOP;END IF;
        IF stock_id IS NOT NULL THEN FOR v IN(SELECT id FROM alliance_raw_stock x WHERE business_id=b AND location_id=l AND id=stock_id AND stock_stage=CASE WHEN raw_cost=1 THEN 'raw' ELSE 'seasoned' END AND NOT EXISTS(SELECT 1 FROM alliance_pos_documents d WHERE d.business_id=b AND d.location_id=l AND d.entity='op_archivedingredients' AND d.id=x.id)) LOOP raw:=alliance_operations.raw_item(b,l,v.id);price_value:=raw.get_number('unitCost')*alliance_operations.convert_quantity(ing.get_number('quantity'),ingredient_unit,raw.get_string('unit'));IF ing.get_boolean('recoverableTax') THEN price_value:=price_value*(1+ing.get_number('purchaseTaxRate')/100);END IF;ing.put('stockId',v.id);ing.put('purchasePrice',price_value);target_unit:=CASE WHEN raw.get_string('unit')='u' THEN 'unit' ELSE raw.get_string('unit') END;
          ing.put('quantity',alliance_operations.convert_quantity(ing.get_number('quantity'),ingredient_unit,target_unit));ing.put('unit',target_unit);ingredients.put(i,ing,TRUE);
          after_rows:=new_model.get_array('recipes');FOR ri IN 0..after_rows.get_size-1 LOOP new_recipe:=TREAT(after_rows.get(ri) AS JSON_OBJECT_T);recipe_lines:=new_recipe.get_array('lines');
            FOR pi IN 0..recipe_lines.get_size-1 LOOP part:=TREAT(recipe_lines.get(pi) AS JSON_OBJECT_T);IF part.get_string('ingredientId')=ing.get_string('id') THEN
              part.put('quantity',alliance_operations.convert_quantity(part.get_number('quantity'),part.get_string('unit'),target_unit));IF part.has('initialQuantity') THEN part.put('initialQuantity',alliance_operations.convert_quantity(part.get_number('initialQuantity'),part.get_string('unit'),target_unit));END IF;IF part.has('lossStages') THEN loss_stages:=part.get_array('lossStages');FOR si IN 0..loss_stages.get_size-1 LOOP loss_stage:=TREAT(loss_stages.get(si) AS JSON_OBJECT_T);loss_stage.put('quantity',alliance_operations.convert_quantity(loss_stage.get_number('quantity'),part.get_string('unit'),target_unit));loss_stages.put(si,loss_stage,TRUE);END LOOP;part.put('lossStages',loss_stages);END IF;part.put('unit',target_unit);recipe_lines.put(pi,part,TRUE);
            END IF;END LOOP;new_recipe.put('lines',recipe_lines);after_rows.put(ri,new_recipe,TRUE);
          END LOOP;new_model.put('recipes',after_rows);END LOOP;END IF;
      END LOOP;new_model.put('ingredients',ingredients);
    END IF;
    IF old_model IS NULL THEN RETURN;END IF;before_rows:=old_model.get_array('recipes');after_rows:=new_model.get_array('recipes');ingredients:=new_model.get_array('ingredients');
    FOR x IN(SELECT d.data_json FROM alliance_pos_documents d WHERE d.business_id=b AND d.location_id=l AND d.entity='op_recipes' AND JSON_VALUE(d.data_json,'$.managed')='true' AND EXISTS(SELECT 1 FROM alliance_pos_documents product WHERE product.business_id=d.business_id AND product.location_id=d.location_id AND product.entity='menu_items' AND product.id=JSON_VALUE(d.data_json,'$.productId'))) LOOP
      linked:=JSON_OBJECT_T(x.data_json);old_recipe:=NULL;new_recipe:=NULL;
      FOR j IN 0..before_rows.get_size-1 LOOP row_json:=TREAT(before_rows.get(j) AS JSON_OBJECT_T);IF row_json.get_string('id')=linked.get_string('recipeId') THEN old_recipe:=row_json;EXIT;END IF;END LOOP;
      FOR j IN 0..after_rows.get_size-1 LOOP row_json:=TREAT(after_rows.get(j) AS JSON_OBJECT_T);IF row_json.get_string('id')=linked.get_string('recipeId') THEN new_recipe:=row_json;EXIT;END IF;END LOOP;
      IF old_recipe IS NOT NULL AND new_recipe IS NOT NULL AND DBMS_LOB.COMPARE(signature(old_recipe),signature(new_recipe))<>0 THEN
        maps:=recipe_mappings(b,l,new_recipe,new_model,linked.get_array('mappings'));FOR j IN 0..maps.get_size-1 LOOP mapping:=TREAT(maps.get(j) AS JSON_OBJECT_T);raw:=alliance_operations.raw_item(b,l,mapping.get_string('stockId'));IF raw_cost=1 AND raw.get_string('stage')='seasoned' THEN raw:=alliance_operations.raw_item(b,l,raw.get_string('sourceId'));END IF;
          FOR k IN 0..ingredients.get_size-1 LOOP ing:=TREAT(ingredients.get(k) AS JSON_OBJECT_T);IF ing.get_string('id')=mapping.get_string('ingredientId') THEN
            price_value:=raw.get_number('unitCost')*alliance_operations.convert_quantity(ing.get_number('quantity'),ing.get_string('unit'),raw.get_string('unit'));IF ing.get_boolean('recoverableTax') THEN price_value:=price_value*(1+ing.get_number('purchaseTaxRate')/100);END IF;
            ing.put('purchasePrice',price_value);ingredients.put(k,ing,TRUE);EXIT;
          END IF;END LOOP;
        END LOOP;
      END IF;
    END LOOP;new_model.put('ingredients',ingredients);
  END;
END;
/
