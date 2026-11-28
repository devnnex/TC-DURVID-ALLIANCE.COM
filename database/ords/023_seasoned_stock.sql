-- Separate physical balances; existing inventory remains in the macro until transferred.
DECLARE
  n NUMBER;
BEGIN
  SELECT COUNT(*) INTO n FROM user_tab_columns WHERE table_name='ALLIANCE_RAW_STOCK' AND column_name='STOCK_STAGE';
  IF n=0 THEN EXECUTE IMMEDIATE q'~ALTER TABLE alliance_raw_stock ADD(stock_stage VARCHAR2(12) DEFAULT 'raw' NOT NULL CHECK(stock_stage IN('raw','seasoned')),source_id VARCHAR2(80))~';END IF;
END;
/
CREATE OR REPLACE PACKAGE alliance_seasoned AUTHID DEFINER AS
  FUNCTION enabled(b VARCHAR2,l VARCHAR2) RETURN BOOLEAN;
  FUNCTION prepared_id(raw_id VARCHAR2) RETURN VARCHAR2 DETERMINISTIC;
  FUNCTION ensure_pair(b VARCHAR2,l VARCHAR2,raw_id VARCHAR2) RETURN VARCHAR2;
  PROCEDURE transfer_stock(u VARCHAR2,b VARCHAR2,l VARCHAR2,p JSON_OBJECT_T,job VARCHAR2);
  PROCEDURE upgrade_scope(b VARCHAR2,l VARCHAR2);
END;
/
