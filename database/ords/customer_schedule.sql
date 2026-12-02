CREATE OR REPLACE PACKAGE alliance_customer_schedule AUTHID DEFINER AS
  PROCEDURE update_customer(u VARCHAR2,b VARCHAR2,l VARCHAR2,id_value VARCHAR2,body JSON_OBJECT_T,old JSON_OBJECT_T,o IN OUT JSON_OBJECT_T);
  FUNCTION run_action(u VARCHAR2,b VARCHAR2,l VARCHAR2,a VARCHAR2,p JSON_OBJECT_T) RETURN JSON_OBJECT_T;
END;
/
CREATE OR REPLACE PACKAGE BODY alliance_customer_schedule AS
  FUNCTION run_action(u VARCHAR2,b VARCHAR2,l VARCHAR2,a VARCHAR2,p JSON_OBJECT_T) RETURN JSON_OBJECT_T IS
    result_value JSON_OBJECT_T:=JSON_OBJECT_T('{"ok":true}');account JSON_OBJECT_T;invoice JSON_OBJECT_T;hold_value JSON_OBJECT_T;lines JSON_ARRAY_T;line JSON_OBJECT_T;payments JSON_ARRAY_T;payment JSON_OBJECT_T;
    session_id VARCHAR2(80);name_value VARCHAR2(160);slug_value VARCHAR2(80);before_value CLOB;pending NUMBER;credit_value NUMBER;has_sale NUMBER;debt_count NUMBER;n NUMBER;hidden_count NUMBER:=0;version_value NUMBER;
  BEGIN
    alliance_security.require_location(u,b,l,'service.write');SELECT slug INTO slug_value FROM locations WHERE business_id=b AND id=l;IF slug_value<>'gcobarf' THEN alliance_security.fail(403,'FORBIDDEN','Esta acción pertenece al calendario de GCoBarF.');END IF;alliance_pos_store.lock_scope(b,l);
    IF a='gcobarf_delivery_deliver' THEN
      alliance_security.keys_only(p,'sessionId,expectedRevision');session_id:=alliance_security.text_value(p,'sessionId',80);account:=alliance_pos_store.document(b,l,'table_sessions',session_id);
      IF account IS NULL OR account.get_string('delivery_date') IS NULL OR account.get_string('status')='cancelled' THEN alliance_security.fail(404,'NOT_FOUND','La entrega no está disponible.');END IF;
      result_value.put('sessionId',session_id);IF account.get_string('delivery_status')='delivered' THEN result_value.put('duplicate',TRUE);RETURN result_value;END IF;
      SELECT version INTO version_value FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='table_sessions' AND id=session_id;
      IF p.has('expectedRevision') AND alliance_operations.numeric_value(p,'expectedRevision')<>version_value THEN alliance_security.fail(409,'VERSION_CONFLICT','La entrega cambió. Actualiza antes de confirmarla.');END IF;
      SELECT COUNT(*) INTO n FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='session_items' AND JSON_VALUE(data_json,'$.session_id')=session_id AND NVL(JSON_VALUE(data_json,'$.status'),'confirmed')<>'cancelled' AND JSON_VALUE(data_json,'$.quantity' RETURNING NUMBER)>0;
      IF n=0 THEN alliance_security.fail(400,'INVALID_INPUT','Agrega los productos antes de marcar la entrega.');END IF;
      alliance_production.reconcile(u,b,l);before_value:=account.to_clob;SELECT full_name INTO name_value FROM users WHERE business_id=b AND id=u;
      account.put('delivery_status','delivered');account.put('delivered_at',alliance_pos_store.stamp);account.put('delivered_by',u);account.put('delivered_by_name',name_value);
      alliance_pos_store.put_document(b,l,'table_sessions',session_id,account);alliance_pos_store.audit(u,b,'DELIVERY_DELIVERED',session_id,before_value,account.to_clob);
    ELSIF a='gcobarf_calendar_clear' THEN
      alliance_security.keys_only(p,'');IF NOT alliance_security.location_owner(u,b,l) THEN alliance_security.fail(403,'FORBIDDEN','Solo el jefe puede limpiar el calendario.');END IF;
      FOR x IN(SELECT id,data_json FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='table_sessions' AND JSON_VALUE(data_json,'$.delivery_date') IS NOT NULL AND NVL(JSON_VALUE(data_json,'$.calendar_hidden'),'false')<>'true' AND JSON_VALUE(data_json,'$.status')<>'cancelled') LOOP
        has_sale:=0;pending:=0;FOR sale IN(SELECT id,invoice_json FROM alliance_pos_sales WHERE business_id=b AND location_id=l AND session_id=x.id AND voided=0) LOOP
          has_sale:=has_sale+1;SELECT COUNT(*),NVL(SUM(GREATEST(0,JSON_VALUE(data_json,'$.total' RETURNING NUMBER)-JSON_VALUE(data_json,'$.paid' RETURNING NUMBER))),0) INTO debt_count,credit_value FROM alliance_pos_documents WHERE business_id=b AND location_id=l AND entity='op_debts' AND NVL(JSON_VALUE(data_json,'$.voided'),'false')<>'true' AND (id=sale.id OR JSON_VALUE(data_json,'$.saleId')=sale.id);pending:=pending+credit_value;
          IF debt_count=0 THEN invoice:=JSON_OBJECT_T(sale.invoice_json);payments:=invoice.get_array('payments');IF payments IS NOT NULL THEN FOR j IN 0..payments.get_size-1 LOOP payment:=TREAT(payments.get(j) AS JSON_OBJECT_T);IF payment.get_string('method')='credit' THEN pending:=pending+payment.get_number('amount');END IF;END LOOP;END IF;END IF;
        END LOOP;
        IF has_sale>0 AND pending=0 THEN account:=JSON_OBJECT_T(x.data_json);account.put('calendar_hidden',TRUE);account.put('calendar_hidden_at',alliance_pos_store.stamp);alliance_pos_store.put_document(b,l,'table_sessions',x.id,account);hidden_count:=hidden_count+1;END IF;
      END LOOP;result_value.put('hiddenCount',hidden_count);alliance_pos_store.audit(u,b,'DELIVERY_CALENDAR_CLEARED',l,NULL,result_value.to_clob);
    ELSE alliance_security.fail(400,'INVALID_INPUT','Acción de calendario no disponible.');END IF;
    RETURN result_value;
  END;
  PROCEDURE update_customer(u VARCHAR2,b VARCHAR2,l VARCHAR2,id_value VARCHAR2,body JSON_OBJECT_T,old JSON_OBJECT_T,o IN OUT JSON_OBJECT_T) IS at_value VARCHAR2(30):=alliance_activity.occurred_at;
  BEGIN
    alliance_security.require_location(u,b,l,'customers.write');
    DECLARE shift_date DATE;frequency VARCHAR2(20);due_date VARCHAR2(10);reschedule JSON_ARRAY_T;expected_debt JSON_OBJECT_T;debt JSON_OBJECT_T;changes JSON_ARRAY_T;change_row JSON_OBJECT_T;actor_name VARCHAR2(160);seen JSON_OBJECT_T:=JSON_OBJECT_T();debt_id VARCHAR2(80);
          BEGIN
            IF body.has('paymentFrequency') THEN frequency:=alliance_security.text_value(body,'paymentFrequency',20);ELSIF old IS NOT NULL THEN frequency:=old.get_string('paymentFrequency');END IF;frequency:=NVL(frequency,'once');
            IF body.has('paymentDate') THEN IF NOT body.get('paymentDate').is_string AND NOT body.get('paymentDate').is_null THEN alliance_security.fail(400,'INVALID_INPUT','Revisa la fecha acordada de pago.');END IF;IF body.get_string('paymentDate') IS NOT NULL THEN due_date:=alliance_security.text_value(body,'paymentDate',10,'^[0-9]{4}-[0-9]{2}-[0-9]{2}$');END IF;ELSIF old IS NOT NULL THEN due_date:=old.get_string('paymentDate');END IF;
            IF frequency NOT IN('once','weekly','fortnightly','monthly') OR (frequency<>'once' AND due_date IS NULL) THEN alliance_security.fail(400,'INVALID_INPUT','Revisa la frecuencia y la fecha de pago.');END IF;
            IF due_date IS NOT NULL THEN BEGIN shift_date:=TO_DATE(due_date,'FXYYYY-MM-DD');IF shift_date<DATE '1900-01-01' THEN RAISE VALUE_ERROR;END IF;EXCEPTION WHEN OTHERS THEN alliance_security.fail(400,'INVALID_INPUT','Revisa la fecha acordada de pago.');END;END IF;
            o.remove('rescheduleDebts');o.put('paymentFrequency',frequency);o.put('paymentDate',NVL(due_date,''));
            IF body.has('rescheduleDebts') THEN IF NOT body.get('rescheduleDebts').is_array THEN alliance_security.fail(400,'INVALID_INPUT','Revisa las cuentas que deseas actualizar.');END IF;reschedule:=body.get_array('rescheduleDebts');IF reschedule IS NULL OR reschedule.get_size>1000 THEN alliance_security.fail(400,'INVALID_INPUT','Revisa las cuentas que deseas actualizar.');END IF;ELSE reschedule:=JSON_ARRAY_T();END IF;
            IF reschedule.get_size>0 AND due_date IS NULL THEN alliance_security.fail(400,'INVALID_INPUT','Selecciona la nueva fecha de pago.');END IF;
            SELECT full_name INTO actor_name FROM users WHERE id=u AND business_id=b;
            FOR j IN 0..reschedule.get_size-1 LOOP
              IF NOT reschedule.get(j).is_object THEN alliance_security.fail(400,'INVALID_INPUT','Revisa la cuenta que deseas actualizar.');END IF;expected_debt:=TREAT(reschedule.get(j) AS JSON_OBJECT_T);alliance_security.keys_only(expected_debt,'id,dueDate,total,paid');debt_id:=alliance_security.text_value(expected_debt,'id',80);debt:=alliance_operations.checked(b,l,'debts',debt_id);
              IF seen.has(debt_id) OR debt.get_string('customerId')<>id_value OR debt.get_boolean('voided') OR debt.get_number('paid')>=debt.get_number('total') OR NVL(debt.get_string('dueDate'),'-')<>NVL(expected_debt.get_string('dueDate'),'-') OR debt.get_number('total')<>alliance_operations.numeric_value(expected_debt,'total') OR debt.get_number('paid')<>alliance_operations.numeric_value(expected_debt,'paid') THEN alliance_security.fail(409,'VERSION_CONFLICT','El saldo o su fecha cambio. Actualiza antes de guardar.');END IF;seen.put(debt_id,TRUE);
              IF debt.has('dueDateChanges') THEN changes:=debt.get_array('dueDateChanges');ELSE changes:=JSON_ARRAY_T();END IF;change_row:=JSON_OBJECT_T();change_row.put('previousDate',debt.get_string('dueDate'));change_row.put('newDate',due_date);change_row.put('actorId',u);change_row.put('actorName',actor_name);change_row.put('occurredAt',at_value);changes.append(change_row);debt.put('dueDateChanges',changes);debt.put('dueDate',due_date);alliance_operations.put_row(u,b,l,'debts',debt_id,debt);
            END LOOP;
          END;
  END;
END;
/
