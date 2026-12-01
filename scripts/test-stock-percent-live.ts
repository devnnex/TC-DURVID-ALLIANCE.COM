import {randomUUID} from 'node:crypto';
import {executeSql} from './ords-sql.js';
const business=randomUUID(),chief=randomUUID();
await executeSql(`DECLARE
 b VARCHAR2(36):='${business}';u VARCHAR2(36):='${chief}';l VARCHAR2(36);category_id VARCHAR2(36);test_product VARCHAR2(36);p JSON_OBJECT_T;command_json JSON_OBJECT_T;r JSON_OBJECT_T;raw JSON_OBJECT_T;items JSON_ARRAY_T;n NUMBER;
 PROCEDURE check_value(ok BOOLEAN,label_value VARCHAR2) IS BEGIN IF ok IS NULL OR NOT ok THEN RAISE_APPLICATION_ERROR(-20998,label_value);END IF;END;
 PROCEDURE material(q NUMBER) IS BEGIN p:=JSON_OBJECT_T();p.put('id','bones');p.put('revision',0);p.put('name','Huesos Secos de prueba');p.put('unit','g');p.put('quantity',q);p.put('totalCost',q*2);p.put('minStock',0);p.put('alertPercent',20);r:=alliance_materials.run_action(u,b,l,'materials_save',p,alliance_security.new_id);END;
BEGIN
 INSERT INTO businesses(id,slug,name)VALUES(b,'percent-test-'||SUBSTR(b,1,8),'Prueba porcentajes');
 INSERT INTO users(id,business_id,username,full_name,password_hash)VALUES(u,b,'chief','Jefe de prueba','disabled-test');
 FOR scope IN(SELECT 'gcobarf' slug FROM dual UNION ALL SELECT 'cafeteria' FROM dual UNION ALL SELECT 'cocteleria' FROM dual UNION ALL SELECT 'sucursal' FROM dual) LOOP
  l:=alliance_security.new_id;INSERT INTO locations(id,business_id,slug,name,color)VALUES(l,b,scope.slug,'Prueba porcentajes','#a47a47');INSERT INTO user_location_roles VALUES(b,u,l,'OWNER');
  material(1000);raw:=alliance_operations.raw_item(b,l,'bones');check_value(raw.get_number('alertBaseQuantity')=1000 AND raw.get_number('minStock')=200 AND raw.get_number('alertPercent')=20,'Porcentaje inicial incorrecto');
  alliance_operations.raw_move(u,b,l,alliance_security.new_id,'bones',-850,'production','Prueba');raw:=alliance_operations.raw_item(b,l,'bones');check_value(raw.get_number('alertBaseQuantity')=1000 AND raw.get_number('quantity')=150 AND raw.get_number('minStock')=200,'Consumir cambio la base');
  p:=JSON_OBJECT_T('{"id":"purchase","name":"Huesos Secos de prueba","quantity":500,"unit":"g","total":1000,"invoiceNumber":"TEST-1"}');command_json:=JSON_OBJECT_T();command_json.put('id',alliance_security.new_id);command_json.put('command','purchase_record');command_json.put('payload',p);r:=alliance_operations_commands.run_action(u,b,l,'operations_apply',command_json);
  IF scope.slug IN('gcobarf','cafeteria','cocteleria') THEN raw:=alliance_operations.raw_item(b,l,'bones');check_value(raw.get_number('quantity')=650 AND raw.get_number('alertBaseQuantity')=650 AND raw.get_number('minStock')=130,'Compra no reajusto la base');END IF;
  IF scope.slug='gcobarf' THEN check_value(NOT alliance_seasoned.enabled(b,l),'GCoBarF mantiene alinado habilitado');SELECT COUNT(*) INTO n FROM alliance_raw_stock WHERE business_id=b AND location_id=l AND stock_stage='seasoned';check_value(n=0,'GCoBarF creo sombra');p:=JSON_OBJECT_T('{"revision":1,"model":{"ingredients":[],"recipes":[]}}');alliance_pos_store.put_document(b,l,'costing','primary',p);r:=alliance_gcobarf_access.work(u,b,l,'gcobarf_work_load',JSON_OBJECT_T('{}'));items:=r.get_array('ingredients');check_value(items.get_size=1,'Personal no recibe insumo normal');END IF;
  category_id:=alliance_security.new_id;test_product:=alliance_security.new_id;INSERT INTO product_categories(id,business_id,name)VALUES(category_id,b,category_id);INSERT INTO products(id,business_id,sku,name,category_id,price_minor,kind,unit_id)VALUES(test_product,b,test_product,'Producto de prueba',category_id,10000,'PREPARED','u');
  p:=JSON_OBJECT_T();p.put('id',test_product);p.put('name','Producto de prueba');p.put('price',100);p.put('is_available',TRUE);alliance_pos_store.put_document(b,l,'menu_items',test_product,p);
  p:=JSON_OBJECT_T();raw:=JSON_OBJECT_T();raw.put('productId',test_product);raw.put('costPrice',20);raw.put('salePrice',100);raw.put('minStock',0);raw.put('alertPercent',25);raw.put('stock',100);raw.put('unit','unidad');raw.put('code','TEST');p.put('item',raw);r:=alliance_pos_store.stock_action(u,b,l,'upsert_inventory',p);
  SELECT min_stock INTO n FROM alliance_pos_stock WHERE business_id=b AND location_id=l AND product_id=test_product;check_value(n=25,'Producto no recibe porcentaje');
  UPDATE alliance_pos_stock SET stock=20 WHERE business_id=b AND location_id=l AND product_id=test_product;SELECT alert_base_quantity INTO n FROM alliance_pos_stock WHERE business_id=b AND location_id=l AND product_id=test_product;check_value(n=100,'Venta cambio la base');
  UPDATE alliance_pos_stock SET stock=120 WHERE business_id=b AND location_id=l AND product_id=test_product;SELECT min_stock INTO n FROM alliance_pos_stock WHERE business_id=b AND location_id=l AND product_id=test_product;check_value(n=30,'Abastecimiento no reajusto porcentaje');
  p:=JSON_OBJECT_T();p.put('productId',test_product);p.put('recipeId','recipe');p.put('managed',TRUE);items:=JSON_ARRAY_T('[{"ingredientId":"bones","quantity":100,"unit":"g"}]');p.put('lines',items);alliance_pos_store.put_document(b,l,'op_recipes',test_product,p);
  UPDATE alliance_pos_stock SET stock=0,alert_base_quantity=0,alert_percent=20 WHERE business_id=b AND location_id=l AND product_id=test_product;
  p:=JSON_OBJECT_T();raw:=JSON_OBJECT_T();raw.put('productId',test_product);raw.put('costPrice',20);raw.put('salePrice',100);raw.put('minStock',0);raw.put('alertPercent',20);raw.put('stock',0);raw.put('unit','unidad');raw.put('code','TEST');p.put('item',raw);r:=alliance_pos_store.stock_action(u,b,l,'upsert_inventory',p);
  raw:=alliance_operations.raw_item(b,l,'bones');check_value(raw.get_number('quantity')>=150,'Base fisica inesperada');
  SELECT alert_base_quantity INTO n FROM alliance_pos_stock WHERE business_id=b AND location_id=l AND product_id=test_product;check_value(n=FLOOR(raw.get_number('quantity')/100),'Porcentaje de producto no usa capacidad real');
  alliance_operations.raw_move(u,b,l,alliance_security.new_id,'bones',200,'in','Prueba abastecimiento de receta');
  raw:=alliance_operations.raw_item(b,l,'bones');SELECT alert_base_quantity INTO n FROM alliance_pos_stock WHERE business_id=b AND location_id=l AND product_id=test_product;check_value(n=FLOOR(raw.get_number('quantity')/100),'Abastecimiento de receta no actualizo base');
 END LOOP;
 ROLLBACK;
EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;END;`);
console.log('Oracle: porcentajes, compra acumulada, base estable al consumir y reajustada al abastecer, macro de GCoBarF verificados en cuatro negocios. Datos de prueba revertidos.');
