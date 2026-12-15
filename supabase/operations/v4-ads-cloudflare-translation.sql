begin;
-- Same reservation lock and exact-source claim as the existing translation subsystem.
-- Separate provider attribution and a conservative daily job limit; never refund uncertain attempts.
create or replace function public.v4_translation_claim_cloudflare()
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare j jsonb;
begin
 perform pg_advisory_xact_lock(481027);
 if (select count(*) from v4_ops_private.translation_usage u join v4_ops_private.translation_jobs t on t.id=u.job_id where t.provider='cloudflare_free' and u.reserved_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')>=64 then return null;end if;
 j:=public.v4_translation_claim();
 if j is null then return null;end if;
 update v4_ops_private.translation_jobs set provider='cloudflare_free' where id=(j->>'id')::uuid and lease=(j->>'lease')::uuid and state='uncertain';
 if not found then raise exception 'TRANSLATION_CLAIM_CHANGED';end if;
 return j;
end $fn$;
revoke all on function public.v4_translation_claim_cloudflare() from public,anon,authenticated,service_role;
grant execute on function public.v4_translation_claim_cloudflare() to service_role;
commit;
