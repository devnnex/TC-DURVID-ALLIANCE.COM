-- Transactional change journal. No passwords or business records are exposed by ORDS.
BEGIN
 EXECUTE IMMEDIATE 'CREATE TABLE alliance_backup_events(event_id VARCHAR2(32) PRIMARY KEY,event_order NUMBER GENERATED ALWAYS AS IDENTITY,transaction_id VARCHAR2(128) NOT NULL,table_name VARCHAR2(128) NOT NULL,operation VARCHAR2(10) NOT NULL,before_json CLOB CHECK(before_json IS JSON),after_json CLOB CHECK(after_json IS JSON),changed_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,archived_at TIMESTAMP WITH TIME ZONE,archive_object VARCHAR2(400))';
EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-955 THEN RAISE;END IF;END;
/
BEGIN
 EXECUTE IMMEDIATE 'CREATE INDEX alliance_backup_pending ON alliance_backup_events(archived_at,event_order)';
EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-955 THEN RAISE;END IF;END;
/
BEGIN
 EXECUTE IMMEDIATE 'CREATE TABLE alliance_backup_control(id NUMBER PRIMARY KEY CHECK(id=1),dispatch_url VARCHAR2(400),dispatch_token VARCHAR2(1000),enabled NUMBER(1) DEFAULT 0 NOT NULL,next_dispatch TIMESTAMP WITH TIME ZONE,last_status NUMBER,last_backup_at TIMESTAMP WITH TIME ZONE,last_object VARCHAR2(400),last_checksum VARCHAR2(64))';
EXCEPTION WHEN OTHERS THEN IF SQLCODE<>-955 THEN RAISE;END IF;END;
/
BEGIN
 MERGE INTO alliance_backup_control t USING(SELECT 1 id FROM dual)s ON(t.id=s.id) WHEN NOT MATCHED THEN INSERT(id)VALUES(1);
END;
/
CREATE OR REPLACE PACKAGE alliance_backup AUTHID DEFINER AS
 PROCEDURE capture_change(p_table VARCHAR2,p_operation VARCHAR2,p_before CLOB,p_after CLOB);
 PROCEDURE dispatch_pending;
 FUNCTION blob_hex(p_value BLOB) RETURN CLOB;
 FUNCTION hex_blob(p_value CLOB) RETURN BLOB;
 FUNCTION plain_text(p_value CLOB) RETURN CLOB;
END;
/
CREATE OR REPLACE PACKAGE BODY alliance_backup AS
 FUNCTION plain_text(p_value CLOB) RETURN CLOB IS BEGIN RETURN p_value;END;
 PROCEDURE capture_change(p_table VARCHAR2,p_operation VARCHAR2,p_before CLOB,p_after CLOB) IS
 BEGIN
  INSERT INTO alliance_backup_events(event_id,transaction_id,table_name,operation,before_json,after_json)
  VALUES(LOWER(RAWTOHEX(SYS_GUID())),DBMS_TRANSACTION.LOCAL_TRANSACTION_ID(TRUE),p_table,p_operation,p_before,p_after);
  -- Deliberately no autonomous transaction, COMMIT or swallowed exception.
 END;
 FUNCTION blob_hex(p_value BLOB) RETURN CLOB IS result_value CLOB;offset_value NUMBER:=1;part RAW(8000);text_value VARCHAR2(16000);
 BEGIN
  IF p_value IS NULL THEN RETURN NULL;END IF;DBMS_LOB.CREATETEMPORARY(result_value,TRUE);
  WHILE offset_value<=DBMS_LOB.GETLENGTH(p_value) LOOP part:=DBMS_LOB.SUBSTR(p_value,8000,offset_value);text_value:=RAWTOHEX(part);DBMS_LOB.WRITEAPPEND(result_value,LENGTH(text_value),text_value);offset_value:=offset_value+UTL_RAW.LENGTH(part);END LOOP;
  RETURN result_value;
 END;
 FUNCTION hex_blob(p_value CLOB) RETURN BLOB IS result_value BLOB;offset_value NUMBER:=1;part RAW(8000);
 BEGIN
  IF p_value IS NULL THEN RETURN NULL;END IF;DBMS_LOB.CREATETEMPORARY(result_value,TRUE);
  WHILE offset_value<=DBMS_LOB.GETLENGTH(p_value) LOOP part:=HEXTORAW(DBMS_LOB.SUBSTR(p_value,16000,offset_value));DBMS_LOB.WRITEAPPEND(result_value,UTL_RAW.LENGTH(part),part);offset_value:=offset_value+16000;END LOOP;
  RETURN result_value;
 END;
 PROCEDURE dispatch_pending IS cfg alliance_backup_control%ROWTYPE;n NUMBER;request_value UTL_HTTP.req;response_value UTL_HTTP.resp;status_value NUMBER;body_value VARCHAR2(40):='{"ref":"main"}';
 BEGIN
  BEGIN SELECT * INTO cfg FROM alliance_backup_control WHERE id=1 FOR UPDATE SKIP LOCKED;EXCEPTION WHEN NO_DATA_FOUND THEN RETURN;END;
  IF cfg.enabled<>1 OR cfg.dispatch_token IS NULL OR cfg.next_dispatch>SYSTIMESTAMP THEN ROLLBACK;RETURN;END IF;
  SELECT COUNT(*) INTO n FROM alliance_backup_events WHERE archived_at IS NULL AND ROWNUM=1;
  IF n=0 THEN ROLLBACK;RETURN;END IF;
  UTL_HTTP.SET_TRANSFER_TIMEOUT(8);request_value:=UTL_HTTP.BEGIN_REQUEST(cfg.dispatch_url,'POST','HTTP/1.1');
  UTL_HTTP.SET_HEADER(request_value,'Authorization','Bearer '||cfg.dispatch_token);
  UTL_HTTP.SET_HEADER(request_value,'Accept','application/vnd.github+json');UTL_HTTP.SET_HEADER(request_value,'X-GitHub-Api-Version','2022-11-28');
  UTL_HTTP.SET_HEADER(request_value,'User-Agent','Alliance-Backups');UTL_HTTP.SET_HEADER(request_value,'Content-Type','application/json');UTL_HTTP.SET_HEADER(request_value,'Content-Length',LENGTHB(body_value));
  UTL_HTTP.WRITE_TEXT(request_value,body_value);response_value:=UTL_HTTP.GET_RESPONSE(request_value);status_value:=response_value.status_code;UTL_HTTP.END_RESPONSE(response_value);
  UPDATE alliance_backup_control SET next_dispatch=SYSTIMESTAMP+INTERVAL '2' MINUTE,last_status=status_value WHERE id=1;COMMIT;
 EXCEPTION WHEN OTHERS THEN ROLLBACK;UPDATE alliance_backup_control SET next_dispatch=SYSTIMESTAMP+INTERVAL '1' MINUTE,last_status=-1 WHERE id=1;COMMIT;
 END;
END;
/
