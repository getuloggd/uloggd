-- A claimed job authorizes precisely one notification's delivery data.
CREATE FUNCTION private.push_delivery_payload(job_id uuid,token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
  SELECT jsonb_build_object(
    'notification',jsonb_build_object('id',n.id,'recipient_id',n.recipient_id,'actor_id',n.actor_id,'kind',n.kind,'target_id',n.target_id,'target_title',n.target_title),
    'recipient',jsonb_build_object('locale',recipient.locale),
    'actor',CASE WHEN actor.id IS NULL THEN NULL ELSE jsonb_build_object('username',actor.username,'display_name',actor.display_name,'avatar_url',actor.avatar_url) END,
    'subscriptions',coalesce((SELECT jsonb_agg(device) FROM (
      SELECT s.id,s.endpoint,s.p256dh,s.auth FROM public.push_subscriptions s WHERE s.profile_id=n.recipient_id ORDER BY s.created_at DESC LIMIT 32
    ) device),'[]'::jsonb)
  )
  FROM private.push_outbox job JOIN public.notifications n ON n.id=job.notification_id
  JOIN public.profiles recipient ON recipient.id=n.recipient_id LEFT JOIN public.profiles actor ON actor.id=n.actor_id
  WHERE job.notification_id=job_id AND job.lease_token=token AND job.state='processing' AND job.locked_until>now();
$function$;
CREATE FUNCTION private.remove_expired_push_devices(job_id uuid,token uuid,ids uuid[])
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=''
AS $function$
  DELETE FROM public.push_subscriptions s USING private.push_outbox job,public.notifications n
  WHERE job.notification_id=job_id AND job.lease_token=token AND job.state='processing'
    AND n.id=job.notification_id AND s.profile_id=n.recipient_id AND s.id=ANY(ids);
$function$;
REVOKE ALL ON FUNCTION private.push_delivery_payload(uuid,uuid),private.remove_expired_push_devices(uuid,uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.push_delivery_payload(uuid,uuid),private.remove_expired_push_devices(uuid,uuid,uuid[]) TO uloggd_backend;
