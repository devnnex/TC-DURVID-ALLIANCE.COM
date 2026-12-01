CREATE OR REPLACE PACKAGE BODY alliance_sales_gate AS
 FUNCTION enabled(b VARCHAR2,l VARCHAR2) RETURN BOOLEAN IS n NUMBER;BEGIN SELECT COUNT(*) INTO n FROM locations WHERE business_id=b AND id=l AND slug IN('cafeteria','cocteleria');RETURN n=1;END;
 FUNCTION row_for(u VARCHAR2,b VARCHAR2,l VARCHAR2) RETURN JSON_OBJECT_T IS r JSON_OBJECT_T;BEGIN r:=alliance_pos_store.document(b,l,'op_salesgates',u);IF r IS NULL THEN r:=JSON_OBJECT_T('{"closed":false,"pending":false,"revision":0}');END IF;r.put('userId',u);RETURN r;END;
 PROCEDURE notice(u VARCHAR2,b VARCHAR2,l VARCHAR2,k VARCHAR2,r JSON_OBJECT_T,body_value VARCHAR2) IS e JSON_OBJECT_T:=JSON_OBJECT_T();id_value VARCHAR2(64):=alliance_security.new_id;name_value VARCHAR2(160);value_clob CLOB;
 BEGIN SELECT full_name INTO name_value FROM users WHERE id=u AND business_id=b;e.put('id',id_value);e.put('kind',k);e.put('name',name_value);e.put('userId',u);e.put('revision',r.get_number('revision'));e.put('status',CASE WHEN k='sales-reopen-request' THEN 'pending' ELSE 'recorded' END);e.put('at',alliance_pos_store.stamp);e.put('body',name_value||': '||body_value);value_clob:=e.to_clob;INSERT INTO alliance_notice_events(id,business_id,location_id,actor_user_id,kind,payload)VALUES(id_value,b,l,u,k,value_clob);alliance_notices.changed(b,l);END;
 PROCEDURE finish_requests(u VARCHAR2,b VARCHAR2,l VARCHAR2) IS e JSON_OBJECT_T;value_clob CLOB;BEGIN FOR x IN(SELECT id,payload FROM alliance_notice_events WHERE business_id=b AND location_id=l AND actor_user_id=u AND kind='sales-reopen-request' AND JSON_VALUE(payload,'$.status')='pending')LOOP e:=JSON_OBJECT_T(x.payload);e.put('status','resolved');value_clob:=e.to_clob;UPDATE alliance_notice_events SET payload=value_clob WHERE id=x.id;END LOOP;END;
 PROCEDURE close_row(u VARCHAR2,b VARCHAR2,l VARCHAR2,r IN OUT JSON_OBJECT_T,expired BOOLEAN) IS BEGIN
   r.put('closed',TRUE);r.put('pending',FALSE);r.put('revision',NVL(r.get_number('revision'),0)+1);r.put('closedAt',alliance_pos_store.stamp);r.put('reason',CASE WHEN expired THEN 'expired' ELSE 'manual' END);r.remove('expiresAt');alliance_pos_store.put_document(b,l,'op_salesgates',u,r);finish_requests(u,b,l);notice(u,b,l,CASE WHEN expired THEN 'sales-access-expired' ELSE 'sales-closed' END,r,CASE WHEN expired THEN 'se cerraron las ventas al terminar el tiempo autorizado.' ELSE 'cerro su caja de ventas para entregar cuentas al jefe.' END);
 END;
 FUNCTION due(r JSON_OBJECT_T) RETURN BOOLEAN IS t VARCHAR2(40):=r.get_string('expiresAt');BEGIN RETURN NOT NVL(r.get_boolean('closed'),FALSE) AND t IS NOT NULL AND t<=alliance_pos_store.stamp;END;
 PROCEDURE expire_one(u VARCHAR2,b VARCHAR2,l VARCHAR2) IS r JSON_OBJECT_T;BEGIN r:=row_for(u,b,l);IF due(r) THEN alliance_pos_store.lock_scope(b,l);r:=row_for(u,b,l);IF due(r) THEN close_row(u,b,l,r,TRUE);END IF;END IF;END;
 PROCEDURE expire_due IS r JSON_OBJECT_T;BEGIN FOR x IN(SELECT d.business_id,d.location_id,d.id FROM alliance_pos_documents d JOIN locations l ON l.business_id=d.business_id AND l.id=d.location_id AND l.active=1 WHERE d.entity='op_salesgates' AND l.slug IN('cafeteria','cocteleria') AND JSON_VALUE(d.data_json,'$.closed')='false' AND JSON_VALUE(d.data_json,'$.expiresAt')<=alliance_pos_store.stamp)LOOP expire_one(x.id,x.business_id,x.location_id);END LOOP;END;
 FUNCTION view_state(u VARCHAR2,b VARCHAR2,l VARCHAR2) RETURN JSON_OBJECT_T IS r JSON_OBJECT_T:=JSON_OBJECT_T();own JSON_OBJECT_T;rows_value JSON_ARRAY_T:=JSON_ARRAY_T();entry JSON_OBJECT_T;n NUMBER;version_value NUMBER;
 BEGIN
   r.put('enabled',enabled(b,l));r.put('chief',alliance_security.location_owner(u,b,l));
   IF enabled(b,l) THEN expire_one(u,b,l);own:=row_for(u,b,l);r.put('own',own);
    IF alliance_security.location_owner(u,b,l) THEN
     FOR x IN(SELECT d.id,u.full_name FROM alliance_pos_documents d JOIN users u ON u.business_id=d.business_id AND u.id=d.id AND u.active=1 AND u.deleted_at IS NULL WHERE d.business_id=b AND d.location_id=l AND d.entity='op_salesgates' AND EXISTS(SELECT 1 FROM user_location_roles g WHERE g.business_id=b AND g.user_id=u.id AND (g.role_code='OWNER' OR g.location_id=l)))LOOP expire_one(x.id,b,l);entry:=row_for(x.id,b,l);entry.put('name',x.full_name);rows_value.append(entry);END LOOP;
    END IF;
   END IF;r.put('team',rows_value);SELECT NVL(MAX(version),0) INTO version_value FROM alliance_notice_scopes WHERE business_id=b AND location_id=l;r.put('noticeVersion',version_value);r.put('at',alliance_pos_store.stamp);RETURN r;
 END;
 FUNCTION run_action(u VARCHAR2,b VARCHAR2,l VARCHAR2,a VARCHAR2,p JSON_OBJECT_T) RETURN JSON_OBJECT_T IS r JSON_OBJECT_T;target VARCHAR2(36);minutes_value NUMBER;end_value VARCHAR2(40);n NUMBER;
 BEGIN
   IF a='sales_gate_status' THEN alliance_security.keys_only(p,'');RETURN view_state(u,b,l);END IF;
   IF NOT enabled(b,l) THEN alliance_security.fail(403,'FORBIDDEN','Este control pertenece a cafeteria y cocteleria.');END IF;
   alliance_pos_store.lock_scope(b,l);target:=u;
   IF a='sales_gate_approve' THEN
    IF NOT alliance_security.location_owner(u,b,l) THEN alliance_security.fail(403,'CHIEF_ONLY','Solo el jefe puede volver a autorizar las ventas.');END IF;
    alliance_security.keys_only(p,'userId,revision,minutes');target:=alliance_security.text_value(p,'userId',36);
    SELECT COUNT(*) INTO n FROM users x WHERE x.business_id=b AND x.id=target AND x.active=1 AND x.deleted_at IS NULL AND EXISTS(SELECT 1 FROM user_location_roles g WHERE g.business_id=b AND g.user_id=x.id AND (g.role_code='OWNER' OR g.location_id=l));IF n=0 THEN alliance_security.fail(403,'FORBIDDEN','El usuario ya no pertenece a este negocio.');END IF;
   ELSE alliance_security.keys_only(p,'revision');END IF;
   expire_one(target,b,l);r:=row_for(target,b,l);IF alliance_operations.numeric_value(p,'revision')<>r.get_number('revision') THEN alliance_security.fail(409,'VERSION_CONFLICT','El estado de la caja cambio. Actualiza antes de continuar.');END IF;
   IF a='sales_gate_close' THEN IF NOT r.get_boolean('closed') THEN close_row(target,b,l,r,FALSE);END IF;
   ELSIF a='sales_gate_request' THEN
    IF NOT r.get_boolean('closed') THEN alliance_security.fail(409,'GATE_OPEN','La caja ya esta habilitada.');END IF;
    IF NOT r.get_boolean('pending') THEN r.put('pending',TRUE);r.put('revision',r.get_number('revision')+1);alliance_pos_store.put_document(b,l,'op_salesgates',target,r);notice(target,b,l,'sales-reopen-request',r,'solicito permiso para volver a vender.');END IF;
   ELSIF a='sales_gate_approve' THEN
    IF NOT r.get_boolean('closed') THEN alliance_security.fail(409,'GATE_OPEN','La caja ya esta habilitada.');END IF;
    IF p.has('minutes') AND NOT p.get('minutes').is_null THEN minutes_value:=alliance_operations.numeric_value(p,'minutes',0.01,10080);end_value:=TO_CHAR((SYSTIMESTAMP+NUMTODSINTERVAL(minutes_value,'MINUTE')) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.FF3"Z"');END IF;
    r.put('closed',FALSE);r.put('pending',FALSE);r.put('revision',r.get_number('revision')+1);r.put('approvedBy',u);r.put('openedAt',alliance_pos_store.stamp);IF end_value IS NULL THEN r.remove('expiresAt');ELSE r.put('expiresAt',end_value);END IF;alliance_pos_store.put_document(b,l,'op_salesgates',target,r);finish_requests(target,b,l);notice(target,b,l,'sales-reopened',r,CASE WHEN end_value IS NULL THEN 'el jefe autorizo nuevamente sus ventas, sin limite de tiempo.' ELSE 'el jefe autorizo sus ventas durante '||TO_CHAR(minutes_value)||' minutos.' END);
   ELSE alliance_security.fail(404,'NOT_FOUND','Control de caja no disponible.');END IF;
   RETURN view_state(u,b,l);
 END;
 PROCEDURE guard_sale(u VARCHAR2,b VARCHAR2,l VARCHAR2,a VARCHAR2,p JSON_OBJECT_T) IS r JSON_OBJECT_T;c VARCHAR2(80);body JSON_OBJECT_T;blocked BOOLEAN:=FALSE;
 BEGIN
   IF NOT enabled(b,l) THEN RETURN;END IF;
   blocked:=a IN('record_sale','edit_sale','customer_payment','order_submit','order_accept');
   IF a='query' AND p.get_string('op')<>'select' AND p.get_string('table') IN('session_items','table_sessions') THEN blocked:=TRUE;END IF;
   IF a='operations_apply' THEN c:=p.get_string('command');body:=p.get_object('payload');IF c IN('debt_pay','ticket_send') OR (c='cash_move' AND body.get_string('kind')='in') THEN blocked:=TRUE;END IF;END IF;
   IF NOT blocked THEN RETURN;END IF;r:=row_for(u,b,l);IF r.get_boolean('closed') OR due(r) THEN alliance_security.fail(423,'SALES_CLOSED','Tu caja de ventas esta cerrada. Solicita permiso al jefe para volver a vender.');END IF;
 END;
END;
/
