-- Durable push jobs are committed with notifications. No network operation runs in a trigger.
CREATE TABLE private.push_outbox (
  notification_id uuid PRIMARY KEY REFERENCES public.notifications(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','processing','delivered','dead')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 12),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  locked_until timestamptz,
  last_error_code varchar(32),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX push_outbox_available_idx ON private.push_outbox(available_at,created_at) WHERE state IN ('pending','processing');
CREATE INDEX push_outbox_completed_idx ON private.push_outbox(completed_at) WHERE state IN ('delivered','dead');
REVOKE ALL ON TABLE private.push_outbox FROM PUBLIC,uloggd_anon,uloggd_authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE private.push_outbox TO uloggd_backend;

CREATE OR REPLACE FUNCTION private.dispatch_push()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
  INSERT INTO private.push_outbox(notification_id) VALUES(new.id) ON CONFLICT(notification_id) DO NOTHING;
  RETURN NULL;
END
$function$;
REVOKE ALL ON FUNCTION private.dispatch_push() FROM PUBLIC;

CREATE FUNCTION private.claim_push_jobs(batch_size integer DEFAULT 8)
RETURNS TABLE(notification_id uuid,lease_token uuid,attempts smallint)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=''
AS $function$
  WITH selected AS (
    SELECT job.notification_id FROM private.push_outbox job
    WHERE job.attempts<12 AND job.available_at<=now()
      AND (job.state='pending' OR (job.state='processing' AND job.locked_until<now()))
    ORDER BY job.available_at,job.created_at LIMIT greatest(1,least(batch_size,16)) FOR UPDATE SKIP LOCKED
  )
  UPDATE private.push_outbox job SET state='processing',attempts=job.attempts+1,
    lease_token=pg_catalog.gen_random_uuid(),locked_until=now()+interval '120 seconds'
  FROM selected WHERE selected.notification_id=job.notification_id
  RETURNING job.notification_id,job.lease_token,job.attempts;
$function$;

CREATE FUNCTION private.complete_push_job(job_id uuid,token uuid)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=''
AS $function$
  WITH completed AS (
    UPDATE private.push_outbox SET state='delivered',completed_at=now(),locked_until=NULL,lease_token=NULL,last_error_code=NULL
    WHERE notification_id=job_id AND lease_token=token AND state='processing' RETURNING 1
  ) SELECT EXISTS(SELECT 1 FROM completed);
$function$;

CREATE FUNCTION private.fail_push_job(job_id uuid,token uuid,code text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=''
AS $function$
  WITH failed AS (
    UPDATE private.push_outbox SET state=CASE WHEN attempts>=12 THEN 'dead' ELSE 'pending' END,
      available_at=now()+least(3600,power(2,attempts)::integer*5)*interval '1 second',
      completed_at=CASE WHEN attempts>=12 THEN now() ELSE NULL END,
      last_error_code=CASE WHEN code IN ('delivery_failed','request_timeout','service_unavailable') THEN code ELSE 'delivery_failed' END,
      locked_until=NULL,lease_token=NULL
    WHERE notification_id=job_id AND lease_token=token AND state='processing' RETURNING 1
  ) SELECT EXISTS(SELECT 1 FROM failed);
$function$;

CREATE FUNCTION private.prune_push_jobs()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
  UPDATE private.push_outbox SET state='dead',completed_at=now(),lease_token=NULL,locked_until=NULL,last_error_code='request_timeout'
  WHERE notification_id IN (SELECT notification_id FROM private.push_outbox WHERE state='processing' AND attempts>=12 AND locked_until<now() LIMIT 128 FOR UPDATE SKIP LOCKED);
  DELETE FROM private.push_outbox WHERE notification_id IN (
    SELECT notification_id FROM private.push_outbox WHERE state IN ('delivered','dead') AND completed_at<now()-interval '7 days' ORDER BY completed_at LIMIT 128 FOR UPDATE SKIP LOCKED
  );
END
$function$;

REVOKE ALL ON FUNCTION private.claim_push_jobs(integer),private.complete_push_job(uuid,uuid),private.fail_push_job(uuid,uuid,text),private.prune_push_jobs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.claim_push_jobs(integer),private.complete_push_job(uuid,uuid),private.fail_push_job(uuid,uuid,text),private.prune_push_jobs() TO uloggd_backend;
