CREATE OR REPLACE PACKAGE alliance_yield AUTHID DEFINER AS
  FUNCTION factor(line JSON_OBJECT_T) RETURN NUMBER;
  FUNCTION stock_quantity(line JSON_OBJECT_T) RETURN NUMBER;
  FUNCTION cost_quantity(line JSON_OBJECT_T) RETURN NUMBER;
END;
/
CREATE OR REPLACE PACKAGE BODY alliance_yield AS
  FUNCTION positive_value(o JSON_OBJECT_T,k VARCHAR2) RETURN NUMBER IS n NUMBER;BEGIN IF NOT o.has(k) OR NOT o.get(k).is_number THEN alliance_security.fail(400,'COSTING_INPUT','Revisa la cantidad de la etapa.');END IF;n:=o.get_number(k);IF n<0.000001 OR n>1e12 THEN alliance_security.fail(400,'COSTING_INPUT','Revisa la cantidad de la etapa.');END IF;RETURN n;END;
  FUNCTION measured_ratio(line JSON_OBJECT_T) RETURN NUMBER IS initial_value NUMBER;final_value NUMBER;previous NUMBER;next_value NUMBER;stages JSON_ARRAY_T;stage JSON_OBJECT_T;extra BOOLEAN;label_value VARCHAR2(60);
  BEGIN
    IF NOT line.has('initialQuantity') THEN IF line.has('lossStages') THEN alliance_security.fail(400,'COSTING_INPUT','Las etapas requieren un peso inicial.');END IF;RETURN NULL;END IF;
    initial_value:=positive_value(line,'initialQuantity');final_value:=positive_value(line,'quantity');extra:=line.get_string('unit')='unit' AND final_value>initial_value;
    IF final_value>initial_value AND NOT extra THEN alliance_security.fail(400,'COSTING_INPUT','El peso final no puede superar el inicial.');END IF;
    IF line.has('lossStages') THEN
      IF NOT line.get('lossStages').is_array THEN alliance_security.fail(400,'COSTING_INPUT','Revisa las etapas de merma.');END IF;stages:=line.get_array('lossStages');IF stages.get_size<1 OR stages.get_size>12 THEN alliance_security.fail(400,'COSTING_INPUT','Revisa las etapas de merma.');END IF;previous:=initial_value;
      FOR i IN 0..stages.get_size-1 LOOP IF NOT stages.get(i).is_object THEN alliance_security.fail(400,'COSTING_INPUT','Revisa la etapa de merma.');END IF;stage:=TREAT(stages.get(i) AS JSON_OBJECT_T);alliance_security.keys_only(stage,'label,quantity');label_value:=alliance_security.text_value(stage,'label',60);next_value:=positive_value(stage,'quantity');IF (extra AND next_value<previous) OR (NOT extra AND next_value>previous) THEN alliance_security.fail(400,'COSTING_INPUT','Las cantidades de las etapas no son coherentes.');END IF;previous:=next_value;END LOOP;
      IF ABS(previous-final_value)>0.00000001*GREATEST(1,previous) THEN alliance_security.fail(400,'COSTING_INPUT','La ultima etapa debe coincidir con el peso final.');END IF;
    END IF;
    RETURN CASE WHEN extra THEN initial_value/final_value ELSE final_value/initial_value END;
  END;
  FUNCTION mask(state_value VARCHAR2) RETURN NUMBER IS
  BEGIN
    RETURN CASE state_value WHEN 'stored' THEN 0 WHEN 'thawed' THEN 1 WHEN 'cleaned' THEN 3 WHEN 'cooked' THEN 7 WHEN 'frozen-cleaned' THEN 2 WHEN 'frozen-cooked' THEN 6 ELSE -1 END;
  END;
  FUNCTION factor(line JSON_OBJECT_T) RETURN NUMBER IS
    p JSON_OBJECT_T;from_value NUMBER;to_value NUMBER;value NUMBER;result_value NUMBER:=1;key_value VARCHAR2(12);bit_value NUMBER;measured NUMBER;
  BEGIN
    measured:=measured_ratio(line);IF NOT line.has('processing') THEN RETURN NVL(measured,1);END IF;p:=line.get_object('processing');IF p IS NULL THEN alliance_security.fail(400,'COSTING_INPUT','Configuracion de merma invalida.');END IF;
    alliance_security.keys_only(p,'version,stockState,recipeState,thaw,clean,cook');IF NOT p.has('version') OR NOT p.get('version').is_number OR p.get_number('version')<>1 THEN alliance_security.fail(400,'COSTING_INPUT','Configuracion de merma invalida.');END IF;
    from_value:=mask(p.get_string('stockState'));to_value:=CASE WHEN p.get_string('recipeState') IN('same','auto') THEN from_value ELSE mask(p.get_string('recipeState')) END;
    IF from_value<0 OR to_value<0 OR BITAND(from_value,to_value)<>from_value THEN alliance_security.fail(400,'COSTING_INPUT','El estado de la receta no puede deshacer la preparacion del inventario.');END IF;
    FOR i IN 1..3 LOOP key_value:=CASE i WHEN 1 THEN 'thaw' WHEN 2 THEN 'clean' ELSE 'cook' END;bit_value:=POWER(2,i-1);
      IF NOT p.has(key_value) OR NOT p.get(key_value).is_number THEN alliance_security.fail(400,'COSTING_INPUT','Revisa el porcentaje de merma.');END IF;
      value:=p.get_number(key_value);IF value<0 OR value>CASE WHEN line.has('initialQuantity') THEN 100 ELSE 99.999999 END THEN alliance_security.fail(400,'COSTING_INPUT','El porcentaje de merma debe ser menor que 100.');END IF;
      IF p.get_string('recipeState')='auto' AND value>0 THEN to_value:=to_value+POWER(2,i)-1-BITAND(to_value,POWER(2,i)-1);END IF;
    END LOOP;
    FOR i IN 1..3 LOOP key_value:=CASE i WHEN 1 THEN 'thaw' WHEN 2 THEN 'clean' ELSE 'cook' END;bit_value:=POWER(2,i-1);IF BITAND(from_value,bit_value)=0 AND BITAND(to_value,bit_value)<>0 THEN result_value:=result_value*(1-p.get_number(key_value)/100);END IF;END LOOP;RETURN NVL(measured,result_value);
  END;
  FUNCTION stock_quantity(line JSON_OBJECT_T) RETURN NUMBER IS rate NUMBER:=factor(line);BEGIN
    IF line.has('initialQuantity') THEN RETURN CASE WHEN line.get_string('unit')='unit' THEN GREATEST(line.get_number('initialQuantity'),line.get_number('quantity')) ELSE line.get_number('initialQuantity') END;END IF;RETURN line.get_number('quantity')/NULLIF(rate,0);
  END;
  FUNCTION cost_quantity(line JSON_OBJECT_T) RETURN NUMBER IS rate NUMBER:=factor(line);BEGIN
    IF line.has('initialQuantity') THEN RETURN line.get_number('initialQuantity')/NULLIF(rate,0);END IF;RETURN line.get_number('quantity')/NULLIF(rate,0);
  END;
END;
/
