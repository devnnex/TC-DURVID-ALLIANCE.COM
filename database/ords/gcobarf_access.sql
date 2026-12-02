CREATE OR REPLACE PACKAGE BODY alliance_gcobarf_access AS
  FUNCTION restricted(u VARCHAR2,b VARCHAR2,l VARCHAR2) RETURN BOOLEAN IS n NUMBER;
  BEGIN SELECT COUNT(*) INTO n FROM locations WHERE business_id=b AND id=l AND slug='gcobarf';RETURN n=1 AND NOT alliance_security.location_owner(u,b,l);END;
  PROCEDURE guard_action(u VARCHAR2,b VARCHAR2,l VARCHAR2,a VARCHAR2,p JSON_OBJECT_T) IS c VARCHAR2(80);t VARCHAR2(80);slug_value VARCHAR2(80);n NUMBER;item JSON_OBJECT_T;items JSON_ARRAY_T;
  BEGIN
    SELECT slug INTO slug_value FROM locations WHERE business_id=b AND id=l;
    IF slug_value IN('cafeteria','cocteleria') AND NOT alliance_security.location_owner(u,b,l) THEN
      IF a='query' AND p.get_string('op') IN('update','delete','upsert') AND p.get_string('table') IN('menu_items','menu_categories') THEN alliance_security.fail(403,'CHIEF_ONLY','Solo el jefe puede editar o eliminar productos.');END IF;
      IF a IN('adjust_inventory','set_inventory_stock','delete_inventory','clear_inventory','clear_inventory_movements','update_inventory_movement_cost') THEN alliance_security.fail(403,'CHIEF_ONLY','Solo el jefe puede editar o eliminar existencias.');END IF;
      IF a IN('upsert_inventory','sync_inventory') THEN IF a='upsert_inventory' THEN items:=JSON_ARRAY_T();items.append(p.get_object('item'));ELSE items:=p.get_array('items');END IF;FOR i IN 0..items.get_size-1 LOOP item:=TREAT(items.get(i) AS JSON_OBJECT_T);t:=item.get_string('productId');SELECT COUNT(*) INTO n FROM alliance_pos_stock WHERE business_id=b AND location_id=l AND product_id=t;IF n>0 THEN alliance_security.fail(403,'CHIEF_ONLY','Solo el jefe puede editar un producto existente.');END IF;END LOOP;END IF;
      IF a='operations_apply' THEN c:=p.get_string('command');IF c IN('purchase_update','purchase_delete','ingredient_save','ingredient_adjust','materials_save','materials_adjust','materials_delete','materials_season','materials_capacity','materials_empty','materials_unit_save','recipe_link') THEN alliance_security.fail(403,'CHIEF_ONLY','Solo el jefe puede editar compras e insumos.');END IF;IF c='materials_link' THEN item:=p.get_object('payload');t:=item.get_string('productId');SELECT COUNT(*) INTO n FROM alliance_pos_stock WHERE business_id=b AND location_id=l AND product_id=t;IF n>0 THEN alliance_security.fail(403,'CHIEF_ONLY','Solo el jefe puede modificar un producto vinculado.');END IF;END IF;END IF;
      RETURN;
    END IF;
    IF NOT restricted(u,b,l) THEN RETURN;END IF;
    IF a='operations_apply' THEN c:=p.get_string('command');END IF;
    IF a='query' THEN t:=p.get_string('table');END IF;
    IF a IN('costing_recipe_delete','costing_load','costing_product_load','costing_save','costing_approve','costing_product_delete','get_income_report','get_inventory_movements','materials_ledger')
      OR a IN('upsert_inventory','sync_inventory','adjust_inventory','set_inventory_stock','delete_inventory','clear_inventory','clear_inventory_movements','update_inventory_movement_cost')
      OR (a='query' AND p.get_string('op')<>'select' AND t IN('menu_items','menu_categories'))
      OR (a='operations_apply' AND (c LIKE 'materials_%' OR c LIKE 'ingredient_%' OR c IN('recipe_link','purchase_update','purchase_delete','policy_save'))) THEN
      alliance_security.fail(403,'CHIEF_ONLY','Esta informacion o accion esta reservada al jefe de GCOBARF.');
    END IF;
  END;
  FUNCTION clean(e JSON_ELEMENT_T) RETURN JSON_ELEMENT_T IS o JSON_OBJECT_T;arr JSON_ARRAY_T;keys_value JSON_KEY_LIST;k VARCHAR2(32767);child JSON_OBJECT_T;
  BEGIN
    IF e IS NULL THEN RETURN e;END IF;
    IF e.is_object THEN o:=TREAT(e AS JSON_OBJECT_T);keys_value:=o.get_keys;
      FOR i IN 1..keys_value.COUNT LOOP k:=keys_value(i);
        IF LOWER(k) IN('unitcost','unit_cost','costprice') THEN o.put(k,0);
        ELSIF LOWER(k) IN('cost_minor','cost','costtotal','totalcost','finalproductioncost','finalunitcost','monthlyunitcost','purchaseprice','profit','margin','markup','overheadcost','allocated','fullcost','minimum','recommended','unitprice') THEN o.remove(k);
        ELSE o.put(k,clean(o.get(k)));END IF;
      END LOOP;IF o.get_string('kind')='simple' OR o.has('supplierId') AND o.has('lines') THEN o.remove('total');o.remove('paid');o.remove('stockReceipt');END IF;RETURN o;
    ELSIF e.is_array THEN arr:=TREAT(e AS JSON_ARRAY_T);FOR i IN 0..arr.get_size-1 LOOP arr.put(i,clean(arr.get(i)),TRUE);END LOOP;RETURN arr;
    END IF;RETURN e;
  END;
  FUNCTION redact(v JSON_OBJECT_T) RETURN JSON_OBJECT_T IS o JSON_OBJECT_T;model JSON_OBJECT_T;arr JSON_ARRAY_T;row_value JSON_OBJECT_T;keys_value JSON_KEY_LIST;k VARCHAR2(80);
  BEGIN
    o:=TREAT(clean(JSON_OBJECT_T(v.to_clob)) AS JSON_OBJECT_T);model:=o.get_object('model');
    IF model IS NOT NULL THEN
      arr:=model.get_array('purchases');IF arr IS NOT NULL THEN FOR i IN 0..arr.get_size-1 LOOP row_value:=TREAT(arr.get(i) AS JSON_OBJECT_T);row_value.remove('total');row_value.remove('paid');row_value.remove('stockReceipt');IF row_value.has('lines') THEN DECLARE lines JSON_ARRAY_T:=row_value.get_array('lines');line JSON_OBJECT_T;BEGIN FOR j IN 0..lines.get_size-1 LOOP line:=TREAT(lines.get(j) AS JSON_OBJECT_T);line.remove('total');lines.put(j,line,TRUE);END LOOP;row_value.put('lines',lines);END;END IF;arr.put(i,row_value,TRUE);END LOOP;model.put('purchases',arr);END IF;
      model.put('recipes',JSON_ARRAY_T());model.put('recipeSupplies',JSON_ARRAY_T());model.put('materialMovements',JSON_ARRAY_T());model.put('materialHistory',JSON_ARRAY_T());o.put('model',model);
    END IF;RETURN o;
  END;
  FUNCTION work(u VARCHAR2,b VARCHAR2,l VARCHAR2,a VARCHAR2,p JSON_OBJECT_T) RETURN JSON_OBJECT_T IS
    saved JSON_OBJECT_T;m JSON_OBJECT_T;recipes JSON_ARRAY_T;ingredients JSON_ARRAY_T;r JSON_OBJECT_T;item JSON_OBJECT_T;ingredient JSON_OBJECT_T;line JSON_OBJECT_T;lines JSON_ARRAY_T;out_lines JSON_ARRAY_T;plans JSON_ARRAY_T:=JSON_ARRAY_T();stocks JSON_ARRAY_T:=JSON_ARRAY_T();result_value JSON_OBJECT_T:=JSON_OBJECT_T();report JSON_OBJECT_T;payload JSON_OBJECT_T;reply JSON_OBJECT_T;batch JSON_OBJECT_T;settings JSON_OBJECT_T;channels JSON_ARRAY_T;channel JSON_OBJECT_T;
    recipe_id VARCHAR2(80);stock_id VARCHAR2(80);product_id VARCHAR2(36);category_id_value VARCHAR2(36);category_name VARCHAR2(80);new_ingredient VARCHAR2(80);actor VARCHAR2(160);product_name VARCHAR2(160);note_value VARCHAR2(1200);target NUMBER;actual NUMBER;revision_value NUMBER;report_revision NUMBER;initial_value NUMBER;final_value NUMBER;publish_value BOOLEAN:=FALSE;price_value NUMBER;cost_value NUMBER;rate NUMBER:=0;flat_fee NUMBER:=0;denominator NUMBER;tax NUMBER;monthly_total NUMBER:=0;month_value VARCHAR2(7);n NUMBER;recipe_index NUMBER;loss_stages JSON_ARRAY_T;loss_stage JSON_OBJECT_T;
    FUNCTION target_for(recipe JSON_OBJECT_T,previous_report JSON_OBJECT_T) RETURN NUMBER IS BEGIN IF previous_report IS NOT NULL AND previous_report.get_number('planOutput')=recipe.get_number('output') THEN RETURN previous_report.get_number('targetOutput');END IF;RETURN recipe.get_number('output');END;
  BEGIN
    alliance_security.require_location(u,b,l,'inventory.read');SELECT COUNT(*) INTO n FROM locations WHERE business_id=b AND id=l AND slug='gcobarf';IF n<>1 THEN alliance_security.fail(403,'FORBIDDEN','Esta vista pertenece a GCOBARF.');END IF;
    IF a='gcobarf_work_save' THEN alliance_pos_store.lock_scope(b,l);END IF;
    saved:=alliance_pos_store.document(b,l,'costing','primary');IF saved IS NULL THEN IF a='gcobarf_work_save' THEN alliance_security.fail(404,'NOT_FOUND','El jefe debe crear una hoja de produccion.');END IF;result_value.put('revision',0);result_value.put('plans',plans);result_value.put('ingredients',stocks);RETURN result_value;END IF;
    m:=saved.get_object('model');revision_value:=saved.get_number('revision');recipes:=m.get_array('recipes');ingredients:=m.get_array('ingredients');
    IF a='gcobarf_work_load' THEN
      alliance_security.keys_only(p,'');
      FOR x IN(SELECT id FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND stock_stage='raw' ORDER BY name) LOOP ingredient:=alliance_operations.raw_item(b,l,x.id);IF NOT ingredient.get_boolean('archived') THEN item:=JSON_OBJECT_T();item.put('id',x.id);item.put('name',ingredient.get_string('name'));item.put('unit',ingredient.get_string('unit'));item.put('quantity',ingredient.get_number('quantity'));stocks.append(item);END IF;END LOOP;
      FOR i IN 0..recipes.get_size-1 LOOP r:=TREAT(recipes.get(i) AS JSON_OBJECT_T);recipe_id:=r.get_string('id');report:=alliance_operations.get_row(b,l,'productionReports',recipe_id);item:=JSON_OBJECT_T();item.put('id',recipe_id);item.put('name',r.get_string('name'));item.put('targetOutput',target_for(r,report));item.put('actualOutput',CASE WHEN report IS NULL THEN r.get_number('output') ELSE report.get_number('actualOutput') END);item.put('note',CASE WHEN report IS NULL THEN '' ELSE report.get_string('note') END);item.put('reportRevision',CASE WHEN report IS NULL THEN 0 ELSE report.get_number('revision') END);lines:=r.get_array('lines');out_lines:=JSON_ARRAY_T();
        FOR j IN 0..lines.get_size-1 LOOP line:=TREAT(lines.get(j) AS JSON_OBJECT_T);ingredient:=NULL;FOR z IN 0..ingredients.get_size-1 LOOP payload:=TREAT(ingredients.get(z) AS JSON_OBJECT_T);IF payload.get_string('id')=line.get_string('ingredientId') THEN ingredient:=payload;EXIT;END IF;END LOOP;
          payload:=JSON_OBJECT_T();stock_id:=ingredient.get_string('stockId');IF stock_id IS NOT NULL THEN SELECT NVL(MAX(id),stock_id) INTO stock_id FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND stock_stage='raw' AND (id=stock_id OR source_id=stock_id);END IF;
          payload.put('stockId',stock_id);payload.put('name',ingredient.get_string('name'));payload.put('unit',line.get_string('unit'));payload.put('initialQuantity',CASE WHEN line.has('initialQuantity') THEN line.get_number('initialQuantity') ELSE line.get_number('quantity')/alliance_yield.factor(line) END);payload.put('quantity',line.get_number('quantity'));IF line.has('lossStages') THEN payload.put('lossStages',line.get_array('lossStages'));END IF;out_lines.append(payload);
        END LOOP;item.put('lines',out_lines);plans.append(item);
      END LOOP;result_value.put('revision',revision_value);result_value.put('plans',plans);result_value.put('ingredients',stocks);RETURN result_value;
    END IF;
    alliance_security.require_location(u,b,l,'products.write');alliance_security.keys_only(p,'recipeId,revision,reportRevision,actualOutput,note,lines,publish');
    recipe_id:=alliance_security.text_value(p,'recipeId',80);actual:=alliance_operations.numeric_value(p,'actualOutput');publish_value:=alliance_security.flag(p,'publish')=1;
    alliance_pos_store.lock_scope(b,l);saved:=alliance_pos_store.document(b,l,'costing','primary');IF saved.get_number('revision')<>alliance_operations.numeric_value(p,'revision') THEN alliance_security.fail(409,'VERSION_CONFLICT','La hoja cambio en otro dispositivo. Recarga y revisa tus datos.');END IF;
    FOR i IN 0..recipes.get_size-1 LOOP item:=TREAT(recipes.get(i) AS JSON_OBJECT_T);IF item.get_string('id')=recipe_id THEN r:=item;recipe_index:=i;EXIT;END IF;END LOOP;IF r IS NULL THEN alliance_security.fail(404,'NOT_FOUND','La hoja ya no esta disponible.');END IF;
    report:=alliance_operations.get_row(b,l,'productionReports',recipe_id);report_revision:=CASE WHEN report IS NULL THEN 0 ELSE report.get_number('revision') END;IF report_revision<>alliance_operations.numeric_value(p,'reportRevision') THEN alliance_security.fail(409,'VERSION_CONFLICT','Otra persona actualizo esta produccion. Recarga antes de guardar.');END IF;
    target:=target_for(r,report);note_value:=TRIM(p.get_string('note'));IF LENGTH(note_value)>1200 OR (actual<target AND note_value IS NULL) THEN alliance_security.fail(400,'PRODUCTION_NOTE','Explica por que la produccion fue menor que la meta.');END IF;
    lines:=p.get_array('lines');IF lines IS NULL OR lines.get_size<1 OR lines.get_size>100 THEN alliance_security.fail(400,'INVALID_INPUT','Selecciona los ingredientes de la produccion.');END IF;out_lines:=JSON_ARRAY_T();
    FOR i IN 0..lines.get_size-1 LOOP line:=TREAT(lines.get(i) AS JSON_OBJECT_T);alliance_security.keys_only(line,'stockId,initialQuantity,quantity,unit,lossStages');stock_id:=alliance_security.text_value(line,'stockId',80);ingredient:=alliance_operations.raw_item(b,l,stock_id);IF ingredient.get_boolean('archived') OR ingredient.get_string('stage')='seasoned' THEN alliance_security.fail(400,'MATERIALS_MISSING','Selecciona un insumo alinado disponible.');END IF;
      initial_value:=alliance_operations.numeric_value(line,'initialQuantity',0.000001);final_value:=alliance_operations.numeric_value(line,'quantity',0.000001);IF final_value>initial_value AND line.get_string('unit') NOT IN('unit','u') THEN alliance_security.fail(400,'INVALID_INPUT','El peso final no puede superar el inicial.');END IF;
      stock_id:=ingredient.get_string('unit');initial_value:=alliance_operations.convert_quantity(initial_value,line.get_string('unit'),stock_id);final_value:=alliance_operations.convert_quantity(final_value,line.get_string('unit'),stock_id);
      new_ingredient:='work-'||alliance_security.new_id;item:=JSON_OBJECT_T();item.put('id',new_ingredient);item.put('stockId',ingredient.get_string('id'));item.put('name',ingredient.get_string('name'));item.put('unit',CASE WHEN stock_id='u' THEN 'unit' ELSE stock_id END);item.put('quantity',1);item.put('purchasePrice',ingredient.get_number('unitCost'));item.put('yieldPercent',100);item.put('purchaseTaxRate',0);item.put('recoverableTax',FALSE);ingredients.append(item);
      item:=JSON_OBJECT_T();item.put('ingredientId',new_ingredient);item.put('initialQuantity',initial_value);item.put('quantity',final_value);item.put('unit',CASE WHEN stock_id='u' THEN 'unit' ELSE stock_id END);IF line.has('lossStages') THEN IF NOT line.get('lossStages').is_array THEN alliance_security.fail(400,'INVALID_INPUT','Revisa las etapas de merma.');END IF;loss_stages:=line.get_array('lossStages');FOR si IN 0..loss_stages.get_size-1 LOOP loss_stage:=TREAT(loss_stages.get(si) AS JSON_OBJECT_T);loss_stage.put('quantity',alliance_operations.convert_quantity(loss_stage.get_number('quantity'),line.get_string('unit'),stock_id));loss_stages.put(si,loss_stage,TRUE);END LOOP;item.put('lossStages',loss_stages);END IF;out_lines.append(item);
    END LOOP;
    IF actual>0 THEN
      r.put('lines',out_lines);r.put('output',actual);IF r.has('productionRows') THEN out_lines:=JSON_ARRAY_T();item:=JSON_OBJECT_T();item.put('name',r.get_string('name'));item.put('quantity',actual);out_lines.append(item);r.put('productionRows',out_lines);END IF;
      recipes.put(recipe_index,r,TRUE);m.put('recipes',recipes);
      DECLARE used_ids JSON_OBJECT_T:=JSON_OBJECT_T();kept JSON_ARRAY_T:=JSON_ARRAY_T();recipe_value JSON_OBJECT_T;recipe_lines JSON_ARRAY_T;part JSON_OBJECT_T;
      BEGIN FOR i IN 0..recipes.get_size-1 LOOP recipe_value:=TREAT(recipes.get(i) AS JSON_OBJECT_T);recipe_lines:=recipe_value.get_array('lines');FOR j IN 0..recipe_lines.get_size-1 LOOP part:=TREAT(recipe_lines.get(j) AS JSON_OBJECT_T);used_ids.put(part.get_string('ingredientId'),TRUE);END LOOP;END LOOP;
        FOR i IN 0..ingredients.get_size-1 LOOP item:=TREAT(ingredients.get(i) AS JSON_OBJECT_T);IF SUBSTR(item.get_string('id'),1,5)<>'work-' OR used_ids.has(item.get_string('id')) THEN kept.append(item);END IF;END LOOP;ingredients:=kept;
      END;
      m.put('ingredients',ingredients);settings:=m.get_object('settings');month_value:=settings.get_string('productionMonth');IF month_value IS NOT NULL THEN FOR i IN 0..recipes.get_size-1 LOOP item:=TREAT(recipes.get(i) AS JSON_OBJECT_T);IF SUBSTR(item.get_string('productionDate'),1,7)=month_value THEN monthly_total:=monthly_total+item.get_number('output');END IF;END LOOP;settings.put('monthlyUnits',monthly_total);m.put('settings',settings);END IF;
      payload:=JSON_OBJECT_T();payload.put('model',m);payload.put('revision',revision_value);payload.put('recordProduction',recipe_id);reply:=alliance_costing.run_action(u,b,l,'costing_save',payload);revision_value:=reply.get_number('revision');
      IF publish_value THEN
        batch:=alliance_operations.get_row(b,l,'productions',recipe_id);product_id:=batch.get_string('productId');
        IF product_id IS NULL THEN
          product_id:=alliance_security.new_id;category_name:=NVL(r.get_string('category'),'Recetas');SELECT MIN(id) INTO category_id_value FROM product_categories WHERE business_id=b AND name=category_name;IF category_id_value IS NULL THEN category_id_value:=alliance_security.new_id;INSERT INTO product_categories(id,business_id,name) VALUES(category_id_value,b,category_name);END IF;
          item:=alliance_pos_store.document(b,l,'menu_categories',category_id_value);IF item IS NULL THEN item:=JSON_OBJECT_T();item.put('id',category_id_value);item.put('name',category_name);item.put('sort_order',0);alliance_pos_store.put_document(b,l,'menu_categories',category_id_value,item);END IF;
          cost_value:=batch.get_number('cost')/actual;channels:=m.get_array('channels');FOR i IN 0..channels.get_size-1 LOOP item:=TREAT(channels.get(i) AS JSON_OBJECT_T);IF item.get_string('id')=r.get_string('channelId') THEN channel:=item;EXIT;END IF;END LOOP;
          tax:=settings.get_number('taxRate')/100;IF channel IS NOT NULL THEN rate:=(channel.get_number('salesPercent')+channel.get_number('paymentPercent'))/100;flat_fee:=channel.get_number('flatFee');IF channel.get_string('feeBase')='gross' THEN rate:=rate*(1+tax);END IF;END IF;
          price_value:=r.get_number('currentPrice');IF price_value IS NULL OR price_value<=0 THEN price_value:=r.get_number('suggestedPrice');IF price_value IS NULL OR price_value<=0 THEN denominator:=1-rate;IF r.get_string('marginMode')='margin' THEN denominator:=denominator-r.get_number('targetPercent')/100;ELSE cost_value:=cost_value*(1+r.get_number('targetPercent')/100);END IF;IF denominator<=0 THEN alliance_security.fail(400,'PRICE_REQUIRED','El jefe debe revisar los porcentajes de venta de esta receta.');END IF;price_value:=(cost_value+flat_fee)/denominator;IF settings.get_string('taxMode')='included' THEN price_value:=price_value*(1+tax);END IF;price_value:=CEIL(price_value);END IF;END IF;
          IF settings.get_string('taxMode')='added' THEN price_value:=price_value*(1+tax);END IF;
          product_name:=SUBSTR(TRIM(r.get_string('name')||' '||r.get_string('size')),1,160);INSERT INTO products(id,business_id,sku,name,category_id,price_minor,kind,unit_id) VALUES(product_id,b,'GCO-'||SUBSTR(product_id,1,12),product_name,category_id_value,ROUND(price_value*100),'PREPARED','u');
          item:=JSON_OBJECT_T();item.put('id',product_id);item.put('name',product_name);item.put('category_id',category_id_value);item.put('price',price_value);item.put('is_available',TRUE);alliance_pos_store.put_document(b,l,'menu_items',product_id,item);
          cost_value:=ROUND(batch.get_number('cost')/actual*100);INSERT INTO alliance_pos_stock(business_id,location_id,product_id,code,unit_name,cost_minor,min_stock)VALUES(b,l,product_id,'GCO-'||SUBSTR(product_id,1,8),'unidad',cost_value,0);
        END IF;
        payload:=JSON_OBJECT_T();payload.put('recipeId',recipe_id);payload.put('productId',product_id);reply:=alliance_production.transfer_batch(u,b,l,payload);
      END IF;
    ELSIF publish_value THEN alliance_security.fail(400,'PRODUCTION_EMPTY','No hay unidades producidas para agregar al inventario.');END IF;
    report:=JSON_OBJECT_T();report.put('targetOutput',target);report.put('actualOutput',actual);report.put('planOutput',r.get_number('output'));report.put('note',note_value);report.put('revision',report_revision+1);report.put('productId',product_id);SELECT full_name INTO actor FROM users WHERE business_id=b AND id=u;report.put('actorName',actor);report.put('actorId',u);report.put('occurredAt',alliance_pos_store.stamp);alliance_operations.put_row(u,b,l,'productionReports',recipe_id,report);
    alliance_activity.record_event(u,b,l,'costing','PRODUCTION_REPORT','Registro cantidades y observaciones de produccion',recipe_id);
    result_value.put('revision',revision_value);result_value.put('reportRevision',report_revision+1);result_value.put('saved',TRUE);result_value.put('published',publish_value);RETURN result_value;
  END;
END;
/
