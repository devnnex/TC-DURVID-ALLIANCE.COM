import {executeSql} from './ords-sql.js';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const ctx:any={structuredClone};for(const file of ['jespresso-engine.js','costing-engine.js'])runInNewContext(readFileSync('operational/'+file,'utf8'),ctx);
const model=ctx.AllianceCosting.empty();model.channels=[{id:'direct',name:'Directo',salesPercent:0,paymentPercent:0,flatFee:0,feeBase:'net'}];
model.ingredients=[{id:'verify-ingredient',name:'Publicacion de prueba',unit:'g',quantity:1000,purchasePrice:10000,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}];
model.recipes=['current','retired'].map(id=>({id,name:'Publicacion '+id,size:'',output:4,wastePercent:0,minutes:null,monthlyUnits:null,currentPrice:5000,targetPercent:0,marginMode:'margin',pricingBasis:'production',channelId:'direct',sheet:ctx.AllianceJespresso.upgrade(ctx.AllianceJespresso.defaults()),lines:[{ingredientId:'verify-ingredient',quantity:400,unit:'g',stage:'batch'}]}));

// Includes the actual stored costing that previously raised "Producto no disponible".
// All fixture data and publication attempts stay in a rolled-back transaction.
await executeSql(`DECLARE
 u VARCHAR2(36);p JSON_OBJECT_T;r JSON_OBJECT_T;m JSON_OBJECT_T;wrapper JSON_OBJECT_T;part JSON_OBJECT_T;linked JSON_OBJECT_T;maps JSON_ARRAY_T;ingredients JSON_ARRAY_T;
 raw_id VARCHAR2(80);prepared_id VARCHAR2(80);product_id_value VARCHAR2(36);category_value VARCHAR2(36);orphan_id VARCHAR2(36);q NUMBER;rev NUMBER;
BEGIN
 FOR loc IN(SELECT id,business_id,slug FROM locations WHERE slug IN('cafeteria','cocteleria') AND active=1) LOOP
  SAVEPOINT publication_test;
  SELECT MIN(r.user_id) INTO u FROM user_location_roles r JOIN users v ON v.business_id=r.business_id AND v.id=r.user_id AND v.active=1 WHERE r.business_id=loc.business_id AND (r.role_code='OWNER' OR r.role_code='BOSS' AND r.location_id=loc.id);
  r:=alliance_costing.run_action(u,loc.business_id,loc.id,'costing_load',JSON_OBJECT_T('{}'));m:=r.get_object('model');
  IF m IS NOT NULL THEN p:=JSON_OBJECT_T();p.put('model',m);p.put('revision',r.get_number('revision'));r:=alliance_costing.run_action(u,loc.business_id,loc.id,'costing_save',p);END IF;
  raw_id:='verify-'||alliance_security.new_id;INSERT INTO alliance_raw_stock(business_id,location_id,id,name,unit_id,quantity,unit_cost,stock_stage) VALUES(loc.business_id,loc.id,raw_id,'Publicacion de prueba','g',1000,10,'raw');prepared_id:=alliance_seasoned.ensure_pair(loc.business_id,loc.id,raw_id);
  m:=JSON_OBJECT_T(q'~${JSON.stringify(model)}~');ingredients:=m.get_array('ingredients');part:=TREAT(ingredients.get(0) AS JSON_OBJECT_T);part.put('stockId',raw_id);ingredients.put(0,part,TRUE);m.put('ingredients',ingredients);
  wrapper:=JSON_OBJECT_T();wrapper.put('model',m);wrapper.put('revision',1);alliance_pos_store.put_document(loc.business_id,loc.id,'costing','primary',wrapper);
  part:=JSON_OBJECT_T();part.put('ingredientId','verify-ingredient');part.put('stockId',prepared_id);maps:=JSON_ARRAY_T();maps.append(part);
  orphan_id:=alliance_security.new_id;linked:=JSON_OBJECT_T();linked.put('productId',orphan_id);linked.put('recipeId','retired');linked.put('managed',TRUE);linked.put('salePortions',1);linked.put('mappings',maps);linked.put('lines',JSON_ARRAY_T());alliance_operations.put_row(u,loc.business_id,loc.id,'recipes',orphan_id,linked);
  p:=JSON_OBJECT_T();p.put('model',m);p.put('revision',1);r:=alliance_costing.run_action(u,loc.business_id,loc.id,'costing_save',p);rev:=r.get_number('revision');
  category_value:=alliance_security.new_id;product_id_value:=alliance_security.new_id;
  INSERT INTO product_categories(id,business_id,name)VALUES(category_value,loc.business_id,'Prueba '||category_value);
  INSERT INTO products(id,business_id,sku,name,category_id,price_minor,kind,unit_id)VALUES(product_id_value,loc.business_id,product_id_value,'Publicacion de prueba',category_value,500000,'PREPARED','u');
  wrapper:=JSON_OBJECT_T();wrapper.put('id',product_id_value);wrapper.put('name','Publicacion de prueba');wrapper.put('price',5000);wrapper.put('is_available',FALSE);alliance_pos_store.put_document(loc.business_id,loc.id,'menu_items',product_id_value,wrapper);
  p:=JSON_OBJECT_T();p.put('productId',product_id_value);p.put('recipeId','current');p.put('revision',rev);p.put('salePortions',1);p.put('supplyRecipe',TRUE);p.put('available',TRUE);part:=JSON_OBJECT_T();part.put('ingredientId','verify-ingredient');part.put('stockId',raw_id);maps:=JSON_ARRAY_T();maps.append(part);p.put('mappings',maps);
  FOR attempt IN 1..2 LOOP r:=alliance_materials.run_action(u,loc.business_id,loc.id,'materials_link',p,alliance_security.new_id);END LOOP;
  SELECT quantity INTO q FROM alliance_raw_stock WHERE business_id=loc.business_id AND location_id=loc.id AND id=raw_id;IF q<>600 THEN RAISE_APPLICATION_ERROR(-20002,'La publicacion repitio o perdio el traslado de crudos.');END IF;
  SELECT quantity INTO q FROM alliance_raw_stock WHERE business_id=loc.business_id AND location_id=loc.id AND id=prepared_id;IF q<>400 THEN RAISE_APPLICATION_ERROR(-20003,'La disponibilidad preparada es incorrecta.');END IF;
  wrapper:=alliance_pos_store.document(loc.business_id,loc.id,'menu_items',product_id_value);IF NOT wrapper.get_boolean('is_available') THEN RAISE_APPLICATION_ERROR(-20004,'El producto no quedo disponible.');END IF;
  wrapper:=alliance_operations.get_row(loc.business_id,loc.id,'recipes',orphan_id);IF wrapper IS NULL OR alliance_pos_store.document(loc.business_id,loc.id,'menu_items',orphan_id) IS NOT NULL THEN RAISE_APPLICATION_ERROR(-20005,'Se altero o recupero el producto retirado.');END IF;
  ROLLBACK TO publication_test;
 END LOOP;
 ROLLBACK;
EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE_APPLICATION_ERROR(-20999,alliance_security.error_message||' '||SQLERRM||' '||DBMS_UTILITY.FORMAT_ERROR_BACKTRACE);
END;`);
console.log('Oracle: costeo real, vinculos retirados, publicacion y republicacion disponibles en cafeteria/cocteleria; traslado unico verificado. Todas las pruebas revertidas.');
