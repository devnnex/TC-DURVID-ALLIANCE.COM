BEGIN
  FOR x IN(SELECT business_id,id FROM locations WHERE slug IN('cafeteria','cocteleria','gcobarf')) LOOP alliance_seasoned.upgrade_scope(x.business_id,x.id);END LOOP;
END;
/
