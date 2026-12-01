import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {executeSql} from './ords-sql.js';

const sandbox:any={structuredClone};for(const file of ['jespresso-engine.js','costing-engine.js','jespresso-templates.js'])runInNewContext(readFileSync(new URL('../operational/'+file,import.meta.url),'utf8'),sandbox);
const template=structuredClone(sandbox.JespressoTemplates[0]);sandbox.AllianceJespresso.upgrade(template.recipe.sheet);template.recipe.sheet.factorPercent=50;
const model={ingredients:template.ingredients},expected=sandbox.AllianceJespresso.calculate(model,template.recipe);
const publication=sandbox.AllianceCosting.empty();publication.ingredients=[{id:'verify-ingredient',name:'Verificación transaccional',unit:'g',quantity:1000,purchasePrice:10000,yieldPercent:100,purchaseTaxRate:0,recoverableTax:false}];publication.channels=[{id:'direct',name:'Directo',salesPercent:0,paymentPercent:0,flatFee:0,feeBase:'net'}];const sheet=sandbox.AllianceJespresso.upgrade(sandbox.AllianceJespresso.defaults());publication.recipes=[{id:'verify-recipe',name:'Verificación transaccional',size:'',output:4,wastePercent:0,minutes:null,monthlyUnits:null,currentPrice:5000,targetPercent:0,marginMode:'margin',pricingBasis:'production',channelId:'direct',sheet,lines:[{ingredientId:'verify-ingredient',quantity:400,unit:'g',stage:'batch'}]}];
await executeSql(`DECLARE m JSON_OBJECT_T:=JSON_OBJECT_T(q'~${JSON.stringify(model)}~');r JSON_OBJECT_T:=JSON_OBJECT_T(q'~${JSON.stringify(template.recipe)}~');v JSON_OBJECT_T;w JSON_OBJECT_T;s JSON_OBJECT_T;rejected BOOLEAN:=FALSE;
BEGIN
 v:=alliance_jespresso.approved_product(m,r);w:=v.get_object('worksheet');
 IF ABS(w.get_number('saleBase')-${expected.worksheet.saleBase})>0.000001 OR ABS(w.get_number('final')-${expected.recommended})>0.000001 THEN RAISE_APPLICATION_ERROR(-20001,'Diferencia entre Oracle y el navegador.');END IF;
 s:=r.get_object('sheet');s.put('factorPercent',101);BEGIN alliance_jespresso.validate_sheet(s);EXCEPTION WHEN OTHERS THEN rejected:=TRUE;END;
 IF NOT rejected THEN RAISE_APPLICATION_ERROR(-20002,'Oracle acepto un factor mayor a 100.');END IF;
END;`);
console.log('Oracle y navegador coinciden: costo / 50 %, recuperación, consumo e IVA; 101 % rechazado.');

// These changes are visible only inside this transaction and are ALWAYS rolled
// back, including on assertion failures. No sale, ingredient or stock is retained.
await executeSql(`DECLARE
 actor VARCHAR2(36);p JSON_OBJECT_T;result_value JSON_OBJECT_T;recipe JSON_OBJECT_T;production_row JSON_OBJECT_T;part JSON_OBJECT_T;raw JSON_OBJECT_T;lines JSON_ARRAY_T;source_value VARCHAR2(80);prepared_id VARCHAR2(80);recipe_id VARCHAR2(80);
 product_value VARCHAR2(36);category_value VARCHAR2(36);current_value NUMBER;per_unit NUMBER;before_total NUMBER;after_total NUMBER;finished NUMBER;n NUMBER;tested NUMBER:=0;publication_model JSON_OBJECT_T;wrapper JSON_OBJECT_T;ingredient_rows JSON_ARRAY_T;recipe_rows JSON_ARRAY_T;maps JSON_ARRAY_T;
BEGIN
 FOR loc IN(SELECT id,business_id,slug FROM locations WHERE slug IN('cocteleria','cafeteria','gcobarf') AND active=1) LOOP
  SAVEPOINT capacity_check;
  BEGIN
   SELECT MIN(r.user_id) INTO actor FROM user_location_roles r JOIN users u ON u.business_id=r.business_id AND u.id=r.user_id AND u.active=1 WHERE r.business_id=loc.business_id AND (r.role_code='OWNER' OR r.role_code='BOSS' AND r.location_id=loc.id);
   product_value:=NULL;recipe:=NULL;production_row:=NULL;
   source_value:='verify-'||alliance_security.new_id;
   INSERT INTO alliance_raw_stock(business_id,location_id,id,name,unit_id,quantity,unit_cost,stock_stage) VALUES(loc.business_id,loc.id,source_value,'Verificación transaccional','g',1000,10,'raw');
   prepared_id:=alliance_seasoned.ensure_pair(loc.business_id,loc.id,source_value);
   UPDATE alliance_raw_stock SET quantity=200 WHERE business_id=loc.business_id AND location_id=loc.id AND id=prepared_id;
   IF loc.slug='gcobarf' THEN
    FOR d IN(SELECT data_json FROM alliance_pos_documents WHERE business_id=loc.business_id AND location_id=loc.id AND entity='op_productions' AND JSON_VALUE(data_json,'$.productId') IS NOT NULL FETCH FIRST 1 ROW ONLY) LOOP production_row:=JSON_OBJECT_T(d.data_json);product_value:=production_row.get_string('productId');END LOOP;
    IF product_value IS NOT NULL THEN
      SELECT stock INTO current_value FROM alliance_pos_stock WHERE business_id=loc.business_id AND location_id=loc.id AND product_id=product_value;
      part:=JSON_OBJECT_T();part.put('ingredientId',prepared_id);part.put('quantity',1000);part.put('unit','g');lines:=JSON_ARRAY_T();lines.append(part);production_row.put('parts',lines);production_row.put('output',10);alliance_operations.put_row(actor,loc.business_id,loc.id,'productions',production_row.get_string('recipeId'),production_row);
    END IF;
   ELSE
    product_value:=alliance_security.new_id;recipe_id:=alliance_security.new_id;recipe:=JSON_OBJECT_T();recipe.put('productId',product_value);recipe.put('recipeId',recipe_id);recipe.put('name','Verificación transaccional');recipe.put('managed',TRUE);part:=JSON_OBJECT_T();part.put('ingredientId',prepared_id);part.put('quantity',100);part.put('unit','g');lines:=JSON_ARRAY_T();lines.append(part);recipe.put('lines',lines);alliance_operations.put_row(actor,loc.business_id,loc.id,'recipes',product_value,recipe);current_value:=2;
   END IF;
   IF product_value IS NOT NULL AND actor IS NOT NULL THEN
    SELECT SUM(quantity) INTO before_total FROM alliance_raw_stock WHERE business_id=loc.business_id AND location_id=loc.id;
    p:=JSON_OBJECT_T();p.put('productId',product_value);p.put('quantity',current_value+1);p.put('expectedCapacity',current_value);
    result_value:=alliance_materials.run_action(actor,loc.business_id,loc.id,'materials_capacity',p,alliance_security.new_id);
    SELECT SUM(quantity) INTO after_total FROM alliance_raw_stock WHERE business_id=loc.business_id AND location_id=loc.id;
    IF production_row IS NOT NULL THEN SELECT stock INTO finished FROM alliance_pos_stock WHERE business_id=loc.business_id AND location_id=loc.id AND product_id=product_value;IF finished<>current_value+1 OR ABS(after_total-before_total)>0.00001 THEN RAISE_APPLICATION_ERROR(-20003,'Produccion adicional inconsistente.');END IF;
    ELSIF after_total<=before_total THEN RAISE_APPLICATION_ERROR(-20004,'La capacidad no agrego ingredientes.');END IF;
    tested:=tested+1;
    IF loc.slug IN('cafeteria','cocteleria') THEN
      category_value:=alliance_security.new_id;
      INSERT INTO product_categories(id,business_id,name)VALUES(category_value,loc.business_id,'Verificación '||category_value);
      INSERT INTO products(id,business_id,sku,name,category_id,price_minor,kind,unit_id)VALUES(product_value,loc.business_id,product_value,'Verificación transaccional',category_value,500000,'PREPARED','u');
      INSERT INTO alliance_pos_stock(business_id,location_id,product_id,stock,cost_minor)VALUES(loc.business_id,loc.id,product_value,0,0);
      wrapper:=JSON_OBJECT_T();wrapper.put('id',product_value);wrapper.put('name','Verificación transaccional');wrapper.put('price',5000);wrapper.put('is_available',FALSE);alliance_pos_store.put_document(loc.business_id,loc.id,'menu_items',product_value,wrapper);
      UPDATE alliance_raw_stock SET quantity=0,unit_cost=99 WHERE business_id=loc.business_id AND location_id=loc.id AND id=prepared_id;
      publication_model:=JSON_OBJECT_T(q'~${JSON.stringify(publication)}~');ingredient_rows:=publication_model.get_array('ingredients');part:=TREAT(ingredient_rows.get(0) AS JSON_OBJECT_T);part.put('stockId',source_value);ingredient_rows.put(0,part,TRUE);publication_model.put('ingredients',ingredient_rows);
      alliance_materials.processing_prices(loc.business_id,loc.id,NULL,publication_model);ingredient_rows:=publication_model.get_array('ingredients');part:=TREAT(ingredient_rows.get(0) AS JSON_OBJECT_T);IF part.get_number('purchasePrice')<>10000 THEN RAISE_APPLICATION_ERROR(-20006,'El costeo no tomo el precio del crudo.');END IF;
      wrapper:=JSON_OBJECT_T();wrapper.put('model',publication_model);wrapper.put('revision',1);alliance_pos_store.put_document(loc.business_id,loc.id,'costing','primary',wrapper);
      p:=JSON_OBJECT_T();p.put('productId',product_value);p.put('recipeId','verify-recipe');p.put('revision',1);p.put('salePortions',1);p.put('supplyRecipe',TRUE);p.put('available',TRUE);part:=JSON_OBJECT_T();part.put('ingredientId','verify-ingredient');part.put('stockId',source_value);maps:=JSON_ARRAY_T();maps.append(part);p.put('mappings',maps);
      FOR attempt IN 1..2 LOOP result_value:=alliance_materials.run_action(actor,loc.business_id,loc.id,'materials_link',p,alliance_security.new_id);END LOOP;
      SELECT quantity INTO finished FROM alliance_raw_stock WHERE business_id=loc.business_id AND location_id=loc.id AND id=source_value;IF finished<>600 THEN RAISE_APPLICATION_ERROR(-20007,'Publicar no traslado exactamente 400 g una sola vez.');END IF;
      SELECT quantity INTO finished FROM alliance_raw_stock WHERE business_id=loc.business_id AND location_id=loc.id AND id=prepared_id;IF finished<>400 THEN RAISE_APPLICATION_ERROR(-20008,'Aliñados disponibles incorrectos.');END IF;
      UPDATE alliance_raw_stock SET quantity=0 WHERE business_id=loc.business_id AND location_id=loc.id AND id=prepared_id;result_value:=alliance_materials.run_action(actor,loc.business_id,loc.id,'materials_link',p,alliance_security.new_id);
      SELECT quantity INTO finished FROM alliance_raw_stock WHERE business_id=loc.business_id AND location_id=loc.id AND id=source_value;IF finished<>600 THEN RAISE_APPLICATION_ERROR(-20009,'Guardar otra vez repitio la preparacion consumida.');END IF;
    END IF;
   END IF;
   ROLLBACK TO capacity_check;
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO capacity_check;RAISE_APPLICATION_ERROR(-20010,loc.slug||': '||SQLERRM||CHR(10)||DBMS_UTILITY.FORMAT_ERROR_BACKTRACE);
  END;
 END LOOP;
 ROLLBACK;
 IF tested<3 THEN RAISE_APPLICATION_ERROR(-20005,'No se verificaron los tres negocios.');END IF;
EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;
END;`);
console.log('Oracle: aumentos y publicación de crudos a aliñados verificados sin duplicados; todas las modificaciones de prueba revertidas.');
