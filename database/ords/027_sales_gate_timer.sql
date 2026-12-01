BEGIN
 DECLARE n NUMBER;BEGIN SELECT COUNT(*) INTO n FROM user_scheduler_jobs WHERE job_name='ALLIANCE_SALES_GATE_EXPIRE';IF n=0 THEN DBMS_SCHEDULER.CREATE_JOB(job_name=>'ALLIANCE_SALES_GATE_EXPIRE',job_type=>'PLSQL_BLOCK',job_action=>'BEGIN alliance_sales_gate.expire_due;COMMIT;END;',start_date=>SYSTIMESTAMP,repeat_interval=>'FREQ=SECONDLY;INTERVAL=2',enabled=>TRUE,auto_drop=>FALSE);END IF;END;
END;
/
