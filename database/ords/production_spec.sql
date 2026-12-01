CREATE OR REPLACE PACKAGE alliance_production AUTHID DEFINER AS
  -- metadata_only is used by costing after verifying unchanged physical inputs.
  PROCEDURE post_batch(u VARCHAR2,b VARCHAR2,l VARCHAR2,model JSON_OBJECT_T,recipe_id VARCHAR2,metadata_only BOOLEAN DEFAULT FALSE);
  PROCEDURE reconcile(u VARCHAR2,b VARCHAR2,l VARCHAR2);
  FUNCTION transfer_batch(u VARCHAR2,b VARCHAR2,l VARCHAR2,p JSON_OBJECT_T) RETURN JSON_OBJECT_T;
END;
/
