-- Private settings: never publish with ORDS auto-REST or include in catalog responses.
BEGIN
 EXECUTE IMMEDIATE 'CREATE TABLE alliance_ai_settings (id NUMBER PRIMARY KEY CHECK(id=1),api_key VARCHAR2(256),model VARCHAR2(120) DEFAULT ''openai/gpt-4.1'' NOT NULL,knowledge CLOB CHECK(knowledge IS JSON),enabled NUMBER DEFAULT 0 CHECK(enabled IN(0,1)))';
EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-955 THEN RAISE;END IF;END;
/
BEGIN
 MERGE INTO alliance_ai_settings t USING(SELECT 1 id FROM dual)s ON(t.id=s.id) WHEN NOT MATCHED THEN INSERT(id,enabled)VALUES(1,0);
END;
/
BEGIN
 EXECUTE IMMEDIATE 'CREATE TABLE alliance_ai_usage (day_value DATE PRIMARY KEY,requests NUMBER DEFAULT 0 NOT NULL)';
EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-955 THEN RAISE;END IF;END;
/
CREATE OR REPLACE PACKAGE alliance_assistant AUTHID DEFINER AS
 FUNCTION chat(p JSON_OBJECT_T,access_value VARCHAR2,location_value VARCHAR2) RETURN JSON_OBJECT_T;
END;
/
CREATE OR REPLACE PACKAGE BODY alliance_assistant AS
 FUNCTION decode_response(response_value DBMS_CLOUD_TYPES.resp) RETURN JSON_OBJECT_T IS
  envelope JSON_OBJECT_T;choice_value JSON_OBJECT_T;result_value JSON_OBJECT_T;raw_value VARCHAR2(32767);checked_value VARCHAR2(32767);
 BEGIN
  IF DBMS_CLOUD.GET_RESPONSE_STATUS_CODE(response_value)<>200 THEN alliance_security.fail(503,'ASSISTANT_UNAVAILABLE','El servicio de IA no está disponible en este momento.');END IF;
  envelope:=JSON_OBJECT_T(DBMS_CLOUD.GET_RESPONSE_TEXT(response_value));choice_value:=TREAT(envelope.get_array('choices').get(0) AS JSON_OBJECT_T);
  raw_value:=TRIM(choice_value.get_object('message').get_string('content'));
  raw_value:=REGEXP_REPLACE(raw_value,'^```(json)?[[:space:]]*|[[:space:]]*```$','',1,0,'i');
  result_value:=JSON_OBJECT_T(raw_value);checked_value:=alliance_security.text_value(result_value,'answer',6000);RETURN result_value;
 END;
 FUNCTION has_permission(values_array JSON_ARRAY_T,code_value VARCHAR2) RETURN BOOLEAN IS
 BEGIN
  IF code_value IS NULL THEN RETURN TRUE;END IF;
  IF values_array IS NOT NULL AND values_array.get_size>0 THEN FOR i IN 0..values_array.get_size-1 LOOP IF values_array.get_string(i)=code_value THEN RETURN TRUE;END IF;END LOOP;END IF;
  RETURN FALSE;
 END;
 PROCEDURE reserve_daily IS
  PRAGMA AUTONOMOUS_TRANSACTION;v NUMBER;today_value DATE:=TRUNC(CAST(SYSTIMESTAMP AT TIME ZONE 'America/Bogota' AS DATE));
 BEGIN
  BEGIN INSERT INTO alliance_ai_usage(day_value,requests)VALUES(today_value,0);EXCEPTION WHEN DUP_VAL_ON_INDEX THEN NULL;END;
  SELECT requests INTO v FROM alliance_ai_usage WHERE day_value=today_value FOR UPDATE;
  IF v>=400 THEN ROLLBACK;alliance_security.fail(429,'AI_DAILY_LIMIT','El asistente alcanzó su límite diario. Puedes continuar usando todas las secciones del sistema.');END IF;
  UPDATE alliance_ai_usage SET requests=requests+1 WHERE day_value=today_value;
  DELETE FROM alliance_ai_usage WHERE day_value<today_value-7;COMMIT;
 EXCEPTION WHEN OTHERS THEN ROLLBACK;RAISE;
 END;
 FUNCTION chat(p JSON_OBJECT_T,access_value VARCHAR2,location_value VARCHAR2) RETURN JSON_OBJECT_T IS
  branch VARCHAR2(20);b VARCHAR2(36);l VARCHAR2(36);s alliance_api_sessions%ROWTYPE;
  key_value VARCHAR2(256);model_value VARCHAR2(120);knowledge_value CLOB;enabled_value NUMBER;
  k JSON_OBJECT_T;ctx JSON_OBJECT_T:=JSON_OBJECT_T();guide JSON_OBJECT_T;profile JSON_OBJECT_T;permissions_value JSON_ARRAY_T;scope_value JSON_OBJECT_T:=JSON_OBJECT_T();allowed JSON_OBJECT_T:=JSON_OBJECT_T();sections JSON_ARRAY_T;section_names JSON_KEY_LIST;section_enum JSON_ARRAY_T:=JSON_ARRAY_T();
  history JSON_ARRAY_T;messages JSON_ARRAY_T:=JSON_ARRAY_T();item JSON_OBJECT_T;clean JSON_OBJECT_T;catalog JSON_ARRAY_T:=JSON_ARRAY_T();doc JSON_OBJECT_T;
  prompt CLOB;payload JSON_OBJECT_T:=JSON_OBJECT_T();headers_value JSON_OBJECT_T:=JSON_OBJECT_T();http_response DBMS_CLOUD_TYPES.resp;
  answer JSON_OBJECT_T;result_value JSON_OBJECT_T:=JSON_OBJECT_T();links JSON_ARRAY_T:=JSON_ARRAY_T();chosen JSON_ARRAY_T;
  text_value VARCHAR2(12000);role_value VARCHAR2(20);total_length NUMBER:=0;section_value VARCHAR2(60);schema_value JSON_OBJECT_T;
  documents JSON_ARRAY_T;references_value JSON_ARRAY_T:=JSON_ARRAY_T();reference_value JSON_OBJECT_T;keywords JSON_ARRAY_T;query_value VARCHAR2(20000):='';score_value NUMBER;
  best_score NUMBER;best_index NUMBER;used_indexes VARCHAR2(200):=',';role_values JSON_ARRAY_T;focus_section VARCHAR2(60);current_section VARCHAR2(60);guide_names JSON_KEY_LIST;business_name VARCHAR2(1200);
 BEGIN
  alliance_security.keys_only(p,'branch,messages,section,sections');
  s:=alliance_security.authenticate(access_value);
  branch:=alliance_security.text_value(p,'branch',20,'^(cafeteria|cocteleria|gcobarf)$');
  SELECT v.business_id,v.id INTO b,l FROM locations v JOIN businesses x ON x.id=v.business_id WHERE x.slug='tc-alliance' AND v.slug=branch AND v.active=1;
   IF s.business_id<>b OR location_value<>l OR location_value IS NULL THEN alliance_security.fail(403,'FORBIDDEN','Abre el asistente desde tu negocio autorizado.');END IF;
   ctx:=alliance_security.context_for(s.user_id);
   IF NOT ctx.get_object('permissions').has(l) THEN alliance_security.fail(403,'FORBIDDEN','No tienes acceso a este negocio.');END IF;
   permissions_value:=ctx.get_object('permissions').get_array(l);
   role_values:=ctx.get_object('roles').get_array(l);
   IF role_values IS NOT NULL AND role_values.get_size>0 THEN FOR i IN 0..role_values.get_size-1 LOOP
    IF role_values.get_string(i)='WAITER' THEN alliance_security.fail(403,'ADMIN_REQUIRED','El asistente es exclusivo del panel administrativo.');END IF;
   END LOOP;END IF;
  SELECT api_key,model,knowledge,enabled INTO key_value,model_value,knowledge_value,enabled_value FROM alliance_ai_settings WHERE id=1;
  IF enabled_value<>1 OR key_value IS NULL OR knowledge_value IS NULL THEN alliance_security.fail(503,'ASSISTANT_UNAVAILABLE','El asistente se está preparando. Intenta de nuevo en un momento.');END IF;
  history:=p.get_array('messages');
  IF history IS NULL OR history.get_size<1 OR history.get_size>11 OR MOD(history.get_size,2)=0 THEN alliance_security.fail(400,'INVALID_INPUT','Envía hasta 11 mensajes alternos, empezando y terminando con tu pregunta.');END IF;
  FOR i IN 0..history.get_size-1 LOOP
   item:=TREAT(history.get(i) AS JSON_OBJECT_T);alliance_security.keys_only(item,'role,content');
   role_value:=alliance_security.text_value(item,'role',20,'^(user|assistant)$');text_value:=alliance_security.text_value(item,'content',3000);
   IF (MOD(i,2)=MOD(history.get_size-1,2) AND role_value<>'user') OR (MOD(i,2)<>MOD(history.get_size-1,2) AND role_value<>'assistant') THEN alliance_security.fail(400,'INVALID_INPUT','El historial no tiene el orden esperado.');END IF;
   total_length:=total_length+LENGTH(text_value);
   IF role_value='user' THEN query_value:=text_value;END IF;
   IF total_length>16000 THEN alliance_security.fail(400,'INVALID_INPUT','La conversación es demasiado larga. Inicia una nueva.');END IF;
  END LOOP;
  -- Fixed size buckets, no conversation or personal data persisted. Throttle commits independently.
  alliance_security.throttle('ai:user:'||s.user_id||':'||l,35);
  alliance_security.throttle('ai:global',120);
  reserve_daily;
  k:=JSON_OBJECT_T(knowledge_value);profile:=k.get_object('businesses').get_object(branch);
  IF profile.has('sections') THEN guide:=profile.get_object('sections');ELSE guide:=k.get_object('staff');END IF;
  ctx:=JSON_OBJECT_T();doc:=alliance_pos_store.document(b,l,'business_settings','primary');
  IF doc IS NOT NULL THEN business_name:=SUBSTR(doc.get_string('business_name'),1,300);END IF;
  business_name:=NVL(business_name,profile.get_string('name'));doc:=JSON_OBJECT_T();doc.put('name',business_name);doc.put('type',profile.get_string('type'));doc.put('about',profile.get_string('about'));doc.put('rules',profile.get_string('rules'));ctx.put('business',doc);
  ctx.put('audience','equipo autenticado del panel administrativo');
  current_section:=SUBSTR(p.get_string('section'),1,60);IF current_section IS NULL OR NOT guide.has(current_section) THEN current_section:=NULL;END IF;
  ctx.put('currentSection',current_section);scope_value.put('branch',branch);scope_value.put('locationId',l);scope_value.put('name',business_name);ctx.put('scope',scope_value);
  sections:=p.get_array('sections');
  IF sections IS NULL OR sections.get_size>20 THEN alliance_security.fail(400,'INVALID_INPUT','Revisa las secciones disponibles.');END IF;
  IF sections.get_size>0 THEN FOR i IN 0..sections.get_size-1 LOOP
   section_value:=sections.get_string(i);
   IF guide.has(section_value) AND NOT(branch='gcobarf' AND section_value IN('accounts','menu','materials','bill')) THEN
    doc:=guide.get_object(section_value);IF has_permission(permissions_value,doc.get_string('permission')) THEN allowed.put(section_value,doc);END IF;
   END IF;
  END LOOP;END IF;
  -- Only fields already public in the branch catalog. Never send customers, sales, costs or stock counts.
  FOR x IN(SELECT d.data_json FROM alliance_pos_documents d JOIN products pr ON pr.id=d.id AND pr.business_id=d.business_id AND pr.active=1
    WHERE d.business_id=b AND d.location_id=l AND d.entity='menu_items' ORDER BY pr.name FETCH FIRST 100 ROWS ONLY) LOOP
   doc:=JSON_OBJECT_T(x.data_json);clean:=JSON_OBJECT_T();clean.put('name',SUBSTR(doc.get_string('name'),1,160));clean.put('priceCOP',doc.get_number('price'));clean.put('description',SUBSTR(doc.get_string('description'),1,400));clean.put('available',NVL(doc.get_boolean('is_available'),TRUE));catalog.append(clean);
  END LOOP;
  ctx.put('catalog',catalog);ctx.put('catalogNote','Hasta 100 productos publicados; disponibilidad final se confirma en la interfaz. Si no aparece, no asegures que no existe.');
  -- Retrieve the most relevant manuals, filtered to the authenticated branch.
  documents:=k.get_array('documents');query_value:=TRANSLATE(LOWER(query_value),'áéíóúñ','aeioun');
  -- Prefer the latest question's subject. Older turns never outweigh a new topic.
  guide_names:=guide.get_keys;best_score:=0;focus_section:=current_section;
  FOR i IN 1..guide_names.COUNT LOOP
   doc:=guide.get_object(guide_names(i));keywords:=doc.get_array('keywords');score_value:=0;
   IF keywords IS NOT NULL AND keywords.get_size>0 THEN FOR j IN 0..keywords.get_size-1 LOOP
    IF INSTR(query_value,keywords.get_string(j))>0 THEN score_value:=score_value+CASE WHEN INSTR(keywords.get_string(j),' ')>0 THEN 4 ELSE 1 END;END IF;
   END LOOP;END IF;
   IF score_value>best_score THEN best_score:=score_value;focus_section:=guide_names(i);END IF;
  END LOOP;
  ctx.put('questionTopic',focus_section);
  IF documents IS NOT NULL AND documents.get_size>0 THEN FOR round_value IN 1..3 LOOP
   best_score:=0;best_index:=-1;
   FOR i IN 0..documents.get_size-1 LOOP
    reference_value:=TREAT(documents.get(i) AS JSON_OBJECT_T);
    IF INSTR(used_indexes,','||i||',')=0 AND INSTR(reference_value.get_string('branches'),branch)>0 THEN
     keywords:=reference_value.get_array('keywords');score_value:=0;
     FOR j IN 0..keywords.get_size-1 LOOP IF INSTR(query_value,keywords.get_string(j))>0 THEN score_value:=score_value+3;END IF;END LOOP;
     IF focus_section IS NOT NULL AND INSTR(','||reference_value.get_string('sections')||',',','||focus_section||',')>0 THEN score_value:=score_value+4;END IF;
     IF score_value>best_score THEN best_score:=score_value;best_index:=i;END IF;
    END IF;
   END LOOP;
   EXIT WHEN best_index<0;used_indexes:=used_indexes||best_index||',';references_value.append(documents.get(best_index));
  END LOOP;END IF;
  ctx.put('manuals',references_value);
  prompt:=k.get_string('identity')||CHR(10)||k.get_string('rules')||CHR(10)||k.get_string('offline')||CHR(10)||'GUÍA DEL NEGOCIO ACTIVO: '||guide.to_clob||CHR(10)||'CONTEXTO VERIFICADO: '||ctx.to_clob||CHR(10)||'SECCIONES PERMITIDAS PARA NAVEGAR: '||allowed.to_clob;
  clean:=JSON_OBJECT_T();clean.put('role','system');clean.put('content',prompt);messages.append(clean);
  FOR i IN 0..history.get_size-1 LOOP messages.append(history.get(i));END LOOP;
  payload.put('model',model_value);payload.put('messages',messages);payload.put('temperature',0.35);payload.put('max_tokens',1100);
  schema_value:=JSON_OBJECT_T('{"type":"json_schema","json_schema":{"name":"olivia_reply","strict":true,"schema":{"type":"object","properties":{"answer":{"type":"string"},"sections":{"type":"array","items":{"type":"string"},"maxItems":3}},"required":["answer","sections"],"additionalProperties":false}}}');
  section_names:=allowed.get_keys;FOR i IN 1..section_names.COUNT LOOP section_enum.append(section_names(i));END LOOP;IF section_enum.get_size=0 THEN section_enum.append('');END IF;
  doc:=schema_value.get_object('json_schema').get_object('schema').get_object('properties').get_object('sections').get_object('items');doc.put('enum',section_enum);
  clean:=schema_value.get_object('json_schema').get_object('schema').get_object('properties').get_object('sections');clean.put('items',doc);
  item:=schema_value.get_object('json_schema').get_object('schema').get_object('properties');item.put('sections',clean);
  clean:=schema_value.get_object('json_schema').get_object('schema');clean.put('properties',item);item:=schema_value.get_object('json_schema');item.put('schema',clean);schema_value.put('json_schema',item);payload.put('response_format',schema_value);
  headers_value.put('Content-Type','application/json');headers_value.put('Authorization','Bearer '||key_value);headers_value.put('X-Title','TC-DURVID Alliance Olivia');
  BEGIN
   BEGIN
    http_response:=DBMS_CLOUD.SEND_REQUEST(credential_name=>NULL,uri=>'https://openrouter.ai/api/v1/chat/completions',method=>'POST',headers=>headers_value.to_clob,body=>payload.to_blob,cache=>FALSE);
    answer:=decode_response(http_response);
   EXCEPTION WHEN OTHERS THEN
    IF SQLCODE<>-20402 THEN RAISE;END IF;
    -- Use a known capable free model rather than randomly mixing models of different sizes.
    payload.put('model',NVL(k.get_string('fallbackModel'),'nvidia/nemotron-3.5-super-vl:free'));payload.put('max_tokens',1800);payload.put('provider',JSON_OBJECT_T('{"require_parameters":true}'));payload.put('reasoning',JSON_OBJECT_T('{"enabled":false,"exclude":true}'));
    FOR attempt_value IN 1..2 LOOP
     BEGIN
      http_response:=DBMS_CLOUD.SEND_REQUEST(credential_name=>NULL,uri=>'https://openrouter.ai/api/v1/chat/completions',method=>'POST',headers=>headers_value.to_clob,body=>payload.to_blob,cache=>FALSE);
      answer:=decode_response(http_response);EXIT;
     EXCEPTION WHEN OTHERS THEN
      IF attempt_value=2 OR (SQLCODE NOT IN(-20500,-20502,-20503,-20504,-20408,-40441,-40566,-40834,-30625,-6502) AND NOT(SQLCODE=-20001 AND alliance_security.error_code IN('INVALID_INPUT','ASSISTANT_UNAVAILABLE'))) THEN RAISE;END IF;
     END;
    END LOOP;
   END;
   text_value:=alliance_security.text_value(answer,'answer',6000);chosen:=answer.get_array('sections');
   IF chosen IS NOT NULL AND chosen.get_size>0 THEN FOR i IN 0..LEAST(chosen.get_size,3)-1 LOOP section_value:=chosen.get_string(i);IF allowed.has(section_value) THEN links.append(section_value);END IF;END LOOP;END IF;
  EXCEPTION WHEN OTHERS THEN
   IF SQLCODE=-20001 AND alliance_security.error_code='ASSISTANT_UNAVAILABLE' THEN RAISE;END IF;
   IF SQLCODE IN(-20402,-20429) THEN alliance_security.fail(429,'AI_QUOTA','El servicio de IA alcanzó su cuota disponible. Intenta más tarde o pide al administrador revisar el saldo de OpenRouter.');END IF;
   alliance_security.fail(503,'ASSISTANT_UNAVAILABLE','La respuesta está tardando más de lo esperado. Inténtalo otra vez en un momento.');
  END;
  result_value.put('answer',text_value);result_value.put('sections',links);result_value.put('scope',scope_value);RETURN result_value;
 EXCEPTION WHEN NO_DATA_FOUND THEN alliance_security.fail(404,'ASSISTANT_UNAVAILABLE','No encontré este negocio disponible.');RETURN NULL;
 END;
END;
/
