import {randomUUID} from 'node:crypto';
import {executeSql} from './ords-sql.js';
const business=randomUUID(),user=randomUUID(),category=randomUUID(),locations=['cafeteria','cocteleria','gcobarf'].map(slug=>({slug,id:randomUUID(),product:randomUUID()}));
const sql=`DECLARE
 b VARCHAR2(36):='${business}';u VARCHAR2(36):='${user}';l VARCHAR2(36);product_id VARCHAR2(36);raw JSON_OBJECT_T;ali JSON_OBJECT_T;p JSON_OBJECT_T;result_json JSON_OBJECT_T;r JSON_OBJECT_T;parts JSON_ARRAY_T;items JSON_ARRAY_T;cost_value NUMBER;before_value NUMBER;after_value NUMBER;n NUMBER;checks NUMBER:=0;
 PROCEDURE verify(condition_value BOOLEAN,label VARCHAR2) IS BEGIN IF condition_value IS NULL OR NOT condition_value THEN RAISE_APPLICATION_ERROR(-20001,label);END IF;checks:=checks+1;END;
 PROCEDURE transfer(q NUMBER,d VARCHAR2 DEFAULT 'prepare') IS BEGIN
  raw:=alliance_operations.raw_item(b,l,'raw');ali:=alliance_operations.raw_item(b,l,alliance_seasoned.prepared_id('raw'));p:=JSON_OBJECT_T();p.put('ingredientId','raw');p.put('direction',d);p.put('quantity',q);p.put('unit','g');p.put('expectedRawRevision',raw.get_number('revision'));p.put('expectedPreparedRevision',ali.get_number('revision'));result_json:=alliance_materials.run_action(u,b,l,'materials_season',p,alliance_security.new_id);
 END;
BEGIN
 INSERT INTO businesses(id,slug,name)VALUES(b,'seasoned-live-${business.slice(0,8)}','Prueba aislada de aliñados');
 INSERT INTO users(id,business_id,username,full_name,password_hash)VALUES(u,b,'owner','Responsable de prueba','disabled-test-account');
 INSERT INTO product_categories(id,business_id,name)VALUES('${category}',b,'Pruebas');
 ${locations.map(x=>`INSERT INTO locations(id,business_id,slug,name,color)VALUES('${x.id}',b,'${x.slug}','Prueba ${x.slug}','#a47a47');INSERT INTO user_location_roles VALUES(b,u,'${x.id}','OWNER');
 INSERT INTO products(id,business_id,sku,name,category_id,price_minor,kind,unit_id)VALUES('${x.product}',b,'${x.slug}','Producto prueba','${category}',1000000,'PREPARED','u');INSERT INTO alliance_pos_stock(business_id,location_id,product_id,code,unit_name,stock,cost_minor,min_stock)VALUES(b,'${x.id}','${x.product}','P','unidad',10,9999900,0);`).join('\n')}
 ${locations.map(x=>`l:='${x.id}';product_id:='${x.product}';
 p:=JSON_OBJECT_T('{"id":"raw","revision":0,"name":"Pollo","unit":"g","minStock":0,"quantity":1000,"totalCost":10000}');result_json:=alliance_materials.run_action(u,b,l,'materials_save',p,alliance_security.new_id);
 ali:=alliance_operations.raw_item(b,l,alliance_seasoned.prepared_id('raw'));verify(ali.get_number('quantity')=0,'No inventa existencias aliñadas');verify(ali.get_string('sourceId')='raw','Conserva vínculo de origen');
 transfer(400);raw:=alliance_operations.raw_item(b,l,'raw');ali:=alliance_operations.raw_item(b,l,alliance_seasoned.prepared_id('raw'));verify(raw.get_number('quantity')=600 AND ali.get_number('quantity')=400,'Traslado parcial');verify(ali.get_number('unitCost')=10,'Costo trasladado');
 BEGIN result_json:=alliance_materials.run_action(u,b,l,'materials_season',p,alliance_security.new_id);RAISE_APPLICATION_ERROR(-20999,'Debía rechazar una revisión anterior');EXCEPTION WHEN OTHERS THEN IF SQLCODE=-20999 THEN RAISE;END IF;END;
 BEGIN transfer(601);RAISE_APPLICATION_ERROR(-20999,'Debía rechazar un saldo insuficiente');EXCEPTION WHEN OTHERS THEN IF SQLCODE=-20999 THEN RAISE;END IF;END;
 p:=JSON_OBJECT_T('{"ingredientId":"raw","kind":"in","quantity":400,"unit":"g","totalCost":8000}');result_json:=alliance_materials.run_action(u,b,l,'materials_adjust',p,alliance_security.new_id);ali:=alliance_operations.raw_item(b,l,alliance_seasoned.prepared_id('raw'));verify(ali.get_number('unitCost')=10,'Compra cruda no cambia costo aliñado');
 transfer(200);SELECT SUM(quantity*unit_cost) INTO before_value FROM alliance_raw_stock WHERE business_id=b AND location_id=l;verify(ABS(before_value-18000)<0.001,'Conserva valor total después de mezclar costos');transfer(100,'return');SELECT SUM(quantity*unit_cost) INTO after_value FROM alliance_raw_stock WHERE business_id=b AND location_id=l;verify(ABS(after_value-before_value)<0.001,'Devolución conserva valor total');
 ali:=alliance_operations.raw_item(b,l,alliance_seasoned.prepared_id('raw'));p:=JSON_OBJECT_T();p.put('id',product_id);p.put('name','Producto prueba');p.put('price',10000);p.put('category_id','${category}');p.put('is_available',TRUE);alliance_pos_store.put_document(b,l,'menu_items',product_id,p);
 r:=JSON_OBJECT_T();r.put('id',product_id);r.put('productId',product_id);r.put('recipeId','recipe');r.put('managed',TRUE);r.put('overheadCost',0);p:=JSON_OBJECT_T();p.put('ingredientId',ali.get_string('id'));p.put('unit','g');p.put('quantity',100);parts:=JSON_ARRAY_T();parts.append(p);r.put('lines',parts);alliance_pos_store.put_document(b,l,'op_recipes',product_id,r);
 items:=alliance_pos_store.inventory(b,l);p:=TREAT(items.get(0) AS JSON_OBJECT_T);verify(ABS(p.get_number('costPrice')-ali.get_number('unitCost')*100)<0.0001,'Menú usa el costo aliñado actual');
 BEGIN p:=JSON_OBJECT_T();p.put('ingredientId',ali.get_string('id'));p.put('quantity',10);p.put('unit','g');p.put('kind','in');p.put('totalCost',100);result_json:=alliance_materials.run_action(u,b,l,'materials_adjust',p,alliance_security.new_id);RAISE_APPLICATION_ERROR(-20999,'Debía bloquear una entrada aliñada directa');EXCEPTION WHEN OTHERS THEN IF SQLCODE=-20999 THEN RAISE;END IF;END;
 transfer(500,'return');ali:=alliance_operations.raw_item(b,l,alliance_seasoned.prepared_id('raw'));verify(ali.get_number('quantity')=0,'Devuelve todo el saldo aliñado');
 `).join('\n')}
 ROLLBACK;
 DBMS_OUTPUT.PUT_LINE('Verificaciones Oracle de aliñados: '||checks||'. Datos de prueba revertidos.');
EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;END;`;
const result=await executeSql(sql);console.log(JSON.stringify(result.map(i=>({response:i.response}))));
