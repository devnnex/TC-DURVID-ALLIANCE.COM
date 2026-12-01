-- Additive, reentrant settings. Quantity triggers cover purchases, production,
-- manual entries and sales without a second stock ledger or periodic writes.
DECLARE n NUMBER;
BEGIN
 FOR t IN(SELECT 'ALLIANCE_RAW_STOCK' name FROM dual UNION ALL SELECT 'ALLIANCE_POS_STOCK' FROM dual) LOOP
  SELECT COUNT(*) INTO n FROM user_tab_columns WHERE table_name=t.name AND column_name='ALERT_PERCENT';
  IF n=0 THEN EXECUTE IMMEDIATE 'ALTER TABLE '||t.name||' ADD (alert_percent NUMBER CHECK(alert_percent BETWEEN 0 AND 100),alert_base_quantity NUMBER DEFAULT 0 NOT NULL CHECK(alert_base_quantity>=0))';END IF;
 END LOOP;
END;
/
CREATE OR REPLACE TRIGGER alliance_raw_alert_level
BEFORE INSERT OR UPDATE OF quantity,alert_percent,unit_id,min_stock ON alliance_raw_stock FOR EACH ROW
BEGIN
 IF :NEW.alert_percent IS NULL AND :NEW.quantity>0 AND (INSERTING OR :NEW.quantity>:OLD.quantity) THEN
  :NEW.alert_percent:=LEAST(100,:NEW.min_stock*100/CASE WHEN NVL(:OLD.alert_base_quantity,0)>0 THEN :OLD.alert_base_quantity WHEN NVL(:OLD.quantity,0)>0 THEN :OLD.quantity ELSE :NEW.quantity END);
 END IF;
 IF INSERTING OR :NEW.quantity>:OLD.quantity THEN :NEW.alert_base_quantity:=GREATEST(0,:NEW.quantity);END IF;
 IF :NEW.alert_percent IS NOT NULL THEN
  IF INSERTING OR :NEW.quantity>:OLD.quantity OR (:NEW.quantity<>:OLD.quantity AND UPDATING('unit_id')) THEN :NEW.alert_base_quantity:=GREATEST(0,:NEW.quantity);END IF;
  IF :NEW.alert_base_quantity=0 AND :NEW.quantity>0 THEN :NEW.alert_base_quantity:=:NEW.quantity;END IF;
  :NEW.min_stock:=ROUND(:NEW.alert_base_quantity*:NEW.alert_percent/100,8);
 END IF;
END;
/
CREATE OR REPLACE TRIGGER alliance_pos_alert_level
BEFORE INSERT OR UPDATE OF stock,alert_percent,min_stock ON alliance_pos_stock FOR EACH ROW
BEGIN
 IF :NEW.alert_percent IS NULL AND :NEW.stock>0 AND (INSERTING OR :NEW.stock>:OLD.stock) THEN
  :NEW.alert_percent:=LEAST(100,:NEW.min_stock*100/CASE WHEN NVL(:OLD.alert_base_quantity,0)>0 THEN :OLD.alert_base_quantity WHEN NVL(:OLD.stock,0)>0 THEN :OLD.stock ELSE :NEW.stock END);
 END IF;
 IF INSERTING OR :NEW.stock>:OLD.stock THEN :NEW.alert_base_quantity:=GREATEST(0,:NEW.stock);END IF;
 IF :NEW.alert_percent IS NOT NULL THEN
  IF INSERTING OR :NEW.stock>:OLD.stock THEN :NEW.alert_base_quantity:=GREATEST(0,:NEW.stock);END IF;
  IF :NEW.alert_base_quantity=0 AND :NEW.stock>0 THEN :NEW.alert_base_quantity:=:NEW.stock;END IF;
  :NEW.min_stock:=ROUND(:NEW.alert_base_quantity*:NEW.alert_percent/100,6);
 END IF;
END;
/
-- Seed only known physical balances, without inventing a low-stock percentage.
UPDATE alliance_raw_stock SET alert_base_quantity=quantity WHERE alert_base_quantity=0 AND quantity>0
/
UPDATE alliance_pos_stock SET alert_base_quantity=stock WHERE alert_base_quantity=0 AND stock>0
/
UPDATE alliance_raw_stock SET alert_percent=LEAST(100,min_stock*100/alert_base_quantity),version=version+1 WHERE alert_percent IS NULL AND alert_base_quantity>0
/
UPDATE alliance_pos_stock SET alert_percent=LEAST(100,min_stock*100/alert_base_quantity),version=version+1,updated_at=SYSTIMESTAMP WHERE alert_percent IS NULL AND alert_base_quantity>0
/
